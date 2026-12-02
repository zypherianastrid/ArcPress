use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use crc32fast::Hasher as Crc32Hasher;
use globset::{Glob, GlobSet, GlobSetBuilder};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::BombGuard;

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
        if !src_path.exists() {
            return Err(ArchiveError::InvalidPath(format!(
                "Source path not found: {raw_src}"
            )));
        }

        let base_name = src_path
            .file_name()
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("archive"));

        if src_path.is_file() {
            let meta = fs::symlink_metadata(src_path)?;
            if meta.file_type().is_symlink() {
                continue;
            }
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
            total_bytes = total_bytes.saturating_add(meta.len());
            collected.push(CollectedSource {
                abs_path: src_path.to_path_buf(),
                rel_path: base_name,
                is_dir: false,
                size: meta.len(),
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

    pub fn commit(mut self) -> Result<PathBuf, ArchiveError> {
        if self.final_path.exists() {
            let _ = fs::remove_file(&self.final_path);
        }
        fs::rename(&self.temp_path, &self.final_path)?;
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
    if !target.exists() {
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
                if !candidate.exists() {
                    return Ok(Some(candidate));
                }
            }
            Err(ArchiveError::Internal(
                "Could not find unique renamed file path".into(),
            ))
        }
    }
}

/// Streams bytes from `reader` into optional `writer`, enforcing `JobContext` pause/cancel,
/// `BombGuard` limits, and computing CRC32.
pub fn stream_copy_guarded<R: Read, W: Write>(
    reader: &mut R,
    mut writer: Option<&mut W>,
    bomb_guard: Option<&mut BombGuard>,
    ctx: &JobContext,
    processed_acc: &mut u64,
    total_bytes: u64,
    current_label: &str,
) -> Result<(u64, u32), ArchiveError> {
    let mut buf = [0u8; 64 * 1024];
    let mut hasher = Crc32Hasher::new();
    let mut entry_written = 0u64;
    let mut guard = bomb_guard;

    loop {
        ctx.check_point()?;
        let n = reader.read(&mut buf)?;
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
        ctx.report_progress(*processed_acc, total_bytes, Some(current_label));
    }

    Ok((entry_written, hasher.finalize()))
}
