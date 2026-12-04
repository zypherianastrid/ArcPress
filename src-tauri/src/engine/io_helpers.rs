use std::cell::RefCell;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use crc32fast::Hasher as Crc32Hasher;
use globset::{Glob, GlobSet, GlobSetBuilder};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::engine::perf::{self, DirCache};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{AtomicBombGuard, BombGuard};

thread_local! {
    static STREAM_COPY_BUF: RefCell<Vec<u8>> = RefCell::new(vec![0u8; 512 * 1024]);
}

#[derive(Debug, Clone)]
pub struct CollectedSource {
    pub abs_path: PathBuf,
    pub rel_path: PathBuf,
    pub is_dir: bool,
    pub size: u64,
}

fn build_globset(patterns: &[String]) -> Result<Option<GlobSet>, ArchiveError> {
    if patterns.is_empty() {
        return Ok(None);
    }
    let mut builder = GlobSetBuilder::new();
    for pat in patterns {
        let trimmed = pat.trim();
        if trimmed.is_empty() {
            continue;
        }
        let glob = Glob::new(trimmed)
            .map_err(|e| ArchiveError::InvalidPath(format!("Invalid glob '{trimmed}': {e}")))?;
        builder.add(glob);
    }
    builder
        .build()
        .map(Some)
        .map_err(|e| ArchiveError::Internal(e.to_string()))
}

fn is_hidden_path(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.starts_with('.'))
        .unwrap_or(false)
}

/// Walks source files and folders, filtering hidden files and include/exclude globs,
/// and skipping symlinks for safety.
pub fn collect_source_files(
    sources: &[String],
    include_patterns: &[String],
    exclude_patterns: &[String],
    ignore_hidden: bool,
) -> Result<(Vec<CollectedSource>, u64), ArchiveError> {
    if sources.is_empty() {
        return Err(ArchiveError::InvalidPath("No source files provided".into()));
    }

    let include_set = build_globset(include_patterns)?;
    let exclude_set = build_globset(exclude_patterns)?;

    let mut collected = Vec::new();
    let mut total_bytes = 0u64;

    for raw_src in sources {
        let src_path = Path::new(raw_src);
        // [OPTIMASI-01] Use symlink_metadata instead of .exists()/.is_file() so broken/escaping symlinks are caught cleanly
        let Ok(root_meta) = fs::symlink_metadata(src_path) else {
            return Err(ArchiveError::InvalidPath(format!(
                "Source path not found: {raw_src}"
            )));
        };
        if root_meta.file_type().is_symlink() {
            continue;
        }

        let base_name = src_path
            .file_name()
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("archive"));

        if root_meta.is_file() {
            if ignore_hidden && is_hidden_path(src_path) {
                continue;
            }
            if let Some(ex) = &exclude_set {
                if ex.is_match(&base_name) {
                    continue;
                }
            }
            if let Some(inc) = &include_set {
                if !inc.is_match(&base_name) {
                    continue;
                }
            }
            total_bytes = total_bytes.saturating_add(root_meta.len());
            collected.push(CollectedSource {
                abs_path: src_path.to_path_buf(),
                rel_path: base_name,
                is_dir: false,
                size: root_meta.len(),
            });
            continue;
        }

        for entry_res in WalkDir::new(src_path).follow_links(false) {
            let entry = entry_res.map_err(|e| ArchiveError::Io(io::Error::other(e.to_string())))?;
            if entry.file_type().is_symlink() {
                continue;
            }
            if ignore_hidden && is_hidden_path(entry.path()) {
                continue;
            }
            let rel_inner = entry
                .path()
                .strip_prefix(src_path)
                .map_err(|e| ArchiveError::Internal(e.to_string()))?;

            let archive_rel = if rel_inner.as_os_str().is_empty() {
                base_name.clone()
            } else {
                base_name.join(rel_inner)
            };

            if let Some(ex) = &exclude_set {
                if ex.is_match(&archive_rel) || ex.is_match(rel_inner) {
                    continue;
                }
            }

            let is_dir = entry.file_type().is_dir();
            if !is_dir {
                if let Some(inc) = &include_set {
                    if !inc.is_match(&archive_rel) && !inc.is_match(rel_inner) {
                        continue;
                    }
                }
            }

            let size = if is_dir {
                0
            } else {
                entry
                    .metadata()
                    .map_err(|e| ArchiveError::Io(io::Error::other(e.to_string())))?
                    .len()
            };

            total_bytes = total_bytes.saturating_add(size);
            collected.push(CollectedSource {
                abs_path: entry.path().to_path_buf(),
                rel_path: archive_rel,
                is_dir,
                size,
            });
        }
    }

    Ok((collected, total_bytes))
}

/// Atomic file writer: writes to a sibling temporary path and renames on commit.
/// Automatically removes the partial temp file on Drop if not committed.
pub struct AtomicOutputFile {
    temp_path: PathBuf,
    final_path: PathBuf,
    committed: bool,
}

impl AtomicOutputFile {
    pub fn create(final_path: &Path) -> Result<(Self, File), ArchiveError> {
        if let Some(parent) = final_path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)?;
            }
        }

        let file_name = final_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("archive");
        let temp_name = format!(".{file_name}.ap-tmp-{}", Uuid::new_v4());
        let temp_path = final_path.with_file_name(temp_name);
        let file = File::create(&temp_path)?;

        Ok((
            Self {
                temp_path,
                final_path: final_path.to_path_buf(),
                committed: false,
            },
            file,
        ))
    }

    pub fn temp_path(&self) -> &Path {
        &self.temp_path
    }

    pub fn commit(mut self) -> Result<PathBuf, ArchiveError> {
        // [OPTIMASI-05] Move existing destination to a backup before swapping so a rename failure never loses data
        let backup_path = if fs::symlink_metadata(&self.final_path).is_ok() {
            let bak = self
                .final_path
                .with_file_name(format!(".ap-bak-{}", Uuid::new_v4()));
            fs::rename(&self.final_path, &bak)?;
            Some(bak)
        } else {
            None
        };

        if let Err(err) = fs::rename(&self.temp_path, &self.final_path) {
            if let Some(bak) = backup_path {
                let _ = fs::rename(&bak, &self.final_path);
            }
            return Err(ArchiveError::Io(err));
        }

        if let Some(bak) = backup_path {
            let _ = fs::remove_file(bak);
        }
        self.committed = true;
        Ok(self.final_path.clone())
    }
}

impl Drop for AtomicOutputFile {
    fn drop(&mut self) {
        if !self.committed {
            let _ = fs::remove_file(&self.temp_path);
        }
    }
}

enum FastExtractKind {
    Direct { path: PathBuf, preallocated: u64 },
    Atomic(AtomicOutputFile),
}

/// [OPTIMASI-PERF] High-throughput extraction file handle:
/// - New target (`create_new`): creates directly in verified `DirCache` with NTFS preallocation (zero rename overhead).
/// - Existing target (`Atomic`): writes temp file and swaps atomically via backup on commit.
pub struct FastExtractFile(Option<FastExtractKind>);

impl FastExtractFile {
    fn open_direct_or_atomic(final_path: &Path, expected_bytes: u64) -> Result<(Self, File), ArchiveError> {
        let mut opts = OpenOptions::new();
        opts.write(true).create_new(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            const FILE_FLAG_SEQUENTIAL_SCAN: u32 = 0x0800_0000;
            opts.custom_flags(FILE_FLAG_SEQUENTIAL_SCAN);
        }

        match opts.open(final_path) {
            Ok(file) => {
                let prealloc = if expected_bytes >= 64 * 1024 {
                    if file.set_len(expected_bytes).is_ok() {
                        expected_bytes
                    } else {
                        0
                    }
                } else {
                    0
                };
                Ok((
                    Self(Some(FastExtractKind::Direct {
                        path: final_path.to_path_buf(),
                        preallocated: prealloc,
                    })),
                    file,
                ))
            }
            Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {
                let (atomic, file) = AtomicOutputFile::create(final_path)?;
                Ok((Self(Some(FastExtractKind::Atomic(atomic))), file))
            }
            Err(err) => Err(ArchiveError::Io(err)),
        }
    }

    pub fn create(
        final_path: &Path,
        expected_bytes: u64,
        dir_cache: &mut DirCache,
    ) -> Result<(Self, File), ArchiveError> {
        dir_cache.ensure_parent(final_path)?;
        Self::open_direct_or_atomic(final_path, expected_bytes)
    }

    /// Creates an extraction handle when parent directories have already been pre-created.
    pub fn create_in_verified_dir(
        final_path: &Path,
        expected_bytes: u64,
    ) -> Result<(Self, File), ArchiveError> {
        Self::open_direct_or_atomic(final_path, expected_bytes)
    }

    pub fn ensure_final_len(&self, file: &File, written: u64) -> io::Result<()> {
        if let Some(FastExtractKind::Direct { preallocated, .. }) = &self.0 {
            if *preallocated > 0 && written != *preallocated {
                file.set_len(written)?;
            }
        }
        Ok(())
    }

    /// Sets file mtime on the open handle before dropping it, avoiding a second NTFS open+Defender scan.
    pub fn commit_with_mtime(
        self,
        file: File,
        written: u64,
        mtime: Option<i64>,
    ) -> Result<PathBuf, ArchiveError> {
        let mut file = file;
        file.flush()?;
        self.ensure_final_len(&file, written)?;
        crate::engine::apply_mtime_to_file(&file, mtime);
        drop(file);
        self.commit()
    }

    pub fn commit(mut self) -> Result<PathBuf, ArchiveError> {
        match self.0.take() {
            Some(FastExtractKind::Direct { path, .. }) => Ok(path),
            Some(FastExtractKind::Atomic(a)) => a.commit(),
            None => Err(ArchiveError::Internal("FastExtractFile already committed".into())),
        }
    }
}

impl Drop for FastExtractFile {
    fn drop(&mut self) {
        if let Some(FastExtractKind::Direct { path, .. }) = self.0.take() {
            let _ = fs::remove_file(path);
        }
    }
}

/// Resolves output path cleanly while returning whether target already existed.
pub fn resolve_conflict_path_with_cache(
    target: &Path,
    policy: ConflictPolicy,
) -> Result<Option<PathBuf>, ArchiveError> {
    resolve_conflict_path(target, policy)
}

#[allow(dead_code)]
fn _keep_perf_used() {
    let _ = perf::resolve_worker_threads(0);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum ConflictPolicy {
    Overwrite,
    Skip,
    Rename,
    Ask,
}

/// Resolves target output path according to ConflictPolicy.
/// Returns `Ok(None)` when `ConflictPolicy::Skip` applies.
pub fn resolve_conflict_path(
    target: &Path,
    policy: ConflictPolicy,
) -> Result<Option<PathBuf>, ArchiveError> {
    if fs::symlink_metadata(target).is_err() {
        return Ok(Some(target.to_path_buf()));
    }

    match policy {
        ConflictPolicy::Overwrite => Ok(Some(target.to_path_buf())),
        ConflictPolicy::Skip => Ok(None),
        ConflictPolicy::Ask => Err(ArchiveError::ConflictAborted(
            target.to_string_lossy().into_owned(),
        )),
        ConflictPolicy::Rename => {
            let stem = target
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("file");
            let ext = target.extension().and_then(|e| e.to_str());
            for i in 1..=9999 {
                let candidate_name = match ext {
                    Some(e) => format!("{stem} ({i}).{e}"),
                    None => format!("{stem} ({i})"),
                };
                let candidate = target.with_file_name(candidate_name);
                if fs::symlink_metadata(&candidate).is_err() {
                    return Ok(Some(candidate));
                }
            }
            Err(ArchiveError::Internal(
                "Could not find unique renamed file path".into(),
            ))
        }
    }
}

/// Bundles progress reporting parameters for streaming copy helpers.
#[derive(Clone, Copy)]
pub struct CopyProgress<'a> {
    pub ctx: &'a JobContext,
    pub total_bytes: u64,
    pub current_label: &'a str,
}

/// [OPTIMASI-PERF] Streams bytes from `reader` using a caller-provided reusable buffer.
pub fn stream_copy_guarded_with_buf<R: Read, W: Write>(
    reader: &mut R,
    mut writer: Option<&mut W>,
    bomb_guard: Option<&mut BombGuard>,
    progress: CopyProgress<'_>,
    processed_acc: &mut u64,
    buf: &mut [u8],
) -> Result<(u64, u32), ArchiveError> {
    let mut hasher = Crc32Hasher::new();
    let mut entry_written = 0u64;
    let mut guard = bomb_guard;

    loop {
        progress.ctx.check_point()?;
        let n = reader.read(buf)?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        if let Some(bg) = guard.as_deref_mut() {
            bg.record_bytes(n as u64)?;
        }
        hasher.update(chunk);
        if let Some(w) = writer.as_deref_mut() {
            w.write_all(chunk)?;
        }
        entry_written += n as u64;
        *processed_acc = processed_acc.saturating_add(n as u64);
        progress.ctx.report_progress(
            *processed_acc,
            progress.total_bytes,
            Some(progress.current_label),
        );
    }

    Ok((entry_written, hasher.finalize()))
}

/// [OPTIMASI-PERF] Parallel-safe stream copy skipping redundant CRC32 hashing when the caller
/// (e.g. `zip::ZipArchive`) already verifies entry CRC32 while decompressing.
pub fn stream_copy_no_crc_atomic<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    bomb_guard: &AtomicBombGuard,
    progress: CopyProgress<'_>,
    processed_atomic: &AtomicU64,
    buf: &mut [u8],
) -> Result<u64, ArchiveError> {
    let mut entry_written = 0u64;
    loop {
        progress.ctx.check_point()?;
        let n = reader.read(buf)?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        bomb_guard.record_bytes(n as u64)?;
        writer.write_all(chunk)?;
        entry_written += n as u64;
        let done = processed_atomic
            .fetch_add(n as u64, Ordering::Relaxed)
            .saturating_add(n as u64);
        progress
            .ctx
            .report_progress(done, progress.total_bytes, Some(progress.current_label));
    }
    Ok(entry_written)
}

/// Streams bytes from `reader` into optional `writer`, enforcing `JobContext` pause/cancel,
/// `BombGuard` limits, and computing CRC32 using a thread-local 512 KiB zero-allocation buffer.
pub fn stream_copy_guarded<R: Read, W: Write>(
    reader: &mut R,
    writer: Option<&mut W>,
    bomb_guard: Option<&mut BombGuard>,
    ctx: &JobContext,
    processed_acc: &mut u64,
    total_bytes: u64,
    current_label: &str,
) -> Result<(u64, u32), ArchiveError> {
    STREAM_COPY_BUF.with(|cell| {
        let mut buf = cell.borrow_mut();
        stream_copy_guarded_with_buf(
            reader,
            writer,
            bomb_guard,
            CopyProgress {
                ctx,
                total_bytes,
                current_label,
            },
            processed_acc,
            &mut buf,
        )
    })
}
