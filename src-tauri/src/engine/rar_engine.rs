use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crc32fast::Hasher as Crc32Hasher;
use tempfile::TempDir;
use unrar::error::{Code as UnrarCode, UnrarError};
use unrar::Archive as RarArchive;

use crate::engine::io_helpers::{collect_source_files, resolve_conflict_path, AtomicOutputFile};
use crate::engine::perf::{self, DirCache};
use crate::engine::split_volume::{is_numeric_split_path, split_file_into_volumes, MultiVolumeReader};
use crate::engine::{
    apply_mtime, apply_zone_identifier, build_entry_preview, dos_packed_datetime_to_unix,
    is_image_extension, matches_selected, path_to_forward_slash, read_archive_zone_id,
    remove_sources_if_requested, resolve_smart_extract_root, ArchiveEntryInfo, ArchiveFormat,
    ArchiveFormatKind, CreateArchiveOptions, CreateResult, EntryPreview, ExtractArchiveOptions,
    ExtractResult, PreviewKind, TestResult, PREVIEW_IMAGE_LIMIT, PREVIEW_TEXT_LIMIT,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{
    resolve_safe_destination, sanitize_entry_path, BombGuard, SecretString, SecurityLimits,
};

pub struct RarEngine;

fn map_rar_error(err: UnrarError) -> ArchiveError {
    match err.code {
        UnrarCode::BadPassword | UnrarCode::MissingPassword => ArchiveError::WrongPassword,
        UnrarCode::BadData | UnrarCode::BadArchive | UnrarCode::UnknownFormat => {
            ArchiveError::IntegrityFailed(err.to_string())
        }
        UnrarCode::EOpen | UnrarCode::ECreate | UnrarCode::ERead | UnrarCode::EWrite => {
            ArchiveError::Io(std::io::Error::other(err.to_string()))
        }
        _ => ArchiveError::IntegrityFailed(err.to_string()),
    }
}

/// Resolves multi-volume RAR parts (`.r00`, `.part2.rar`, `.part02.rar`) back to volume 1 when present.
pub(crate) fn resolve_rar_primary_volume(archive_path: &Path) -> PathBuf {
    let Some(name) = archive_path.file_name().and_then(|n| n.to_str()) else {
        return archive_path.to_path_buf();
    };
    let lower = name.to_ascii_lowercase();

    // Legacy `.r00` / `.r01` ... -> try sibling `.rar`
    if let Some(ext) = archive_path.extension().and_then(|e| e.to_str()) {
        let eb = ext.as_bytes();
        if eb.len() == 3
            && (eb[0] == b'r' || eb[0] == b'R')
            && eb[1].is_ascii_digit()
            && eb[2].is_ascii_digit()
        {
            let first = archive_path.with_extension("rar");
            if first.is_file() {
                return first;
            }
        }
    }

    // Modern `.partN.rar` -> if N > 1, try `.part1.rar`, `.part01.rar`, `.part001.rar` preserving original zero-padding width
    if lower.ends_with(".rar") {
        let stem = &name[..name.len() - 4];
        let stem_lower = &lower[..lower.len() - 4];
        if let Some(idx) = stem_lower.rfind(".part") {
            let digits = &stem_lower[idx + 5..];
            if !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) {
                if let Ok(num) = digits.parse::<u32>() {
                    if num > 1 {
                        let base = &stem[..idx];
                        let width = digits.len();
                        let padded = format!("{base}.part{:0>width$}.rar", 1, width = width);
                        let candidate = archive_path.with_file_name(padded);
                        if candidate.is_file() {
                            return candidate;
                        }
                        let plain = archive_path.with_file_name(format!("{base}.part1.rar"));
                        if plain.is_file() {
                            return plain;
                        }
                    }
                }
            }
        }
    }

    archive_path.to_path_buf()
}

const RAR5_SIGNATURE: [u8; 8] = [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07, 0x01, 0x00];

fn push_rar5_vint(buf: &mut Vec<u8>, mut value: u64) {
    loop {
        let mut byte = (value & 0x7F) as u8;
        value >>= 7;
        if value != 0 {
            byte |= 0x80;
        }
        buf.push(byte);
        if value == 0 {
            break;
        }
    }
}

fn write_rar5_block(
    out: &mut impl Write,
    header_type: u64,
    header_flags: u64,
    data_size: Option<u64>,
    specific: &[u8],
) -> Result<(), ArchiveError> {
    let mut body = Vec::with_capacity(16 + specific.len());
    push_rar5_vint(&mut body, header_type);
    push_rar5_vint(&mut body, header_flags);
    if let Some(ds) = data_size {
        push_rar5_vint(&mut body, ds);
    }
    body.extend_from_slice(specific);

    let mut framed = Vec::with_capacity(8 + body.len());
    push_rar5_vint(&mut framed, body.len() as u64);
    framed.extend_from_slice(&body);

    let mut crc = Crc32Hasher::new();
    crc.update(&framed);
    out.write_all(&crc.finalize().to_le_bytes())?;
    out.write_all(&framed)?;
    Ok(())
}

fn unix_mtime_secs(path: &Path) -> u32 {
    fs::symlink_metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs().min(u32::MAX as u64) as u32)
        .unwrap_or(0)
}

fn measure_file_crc_and_size(file: &mut File) -> Result<(u32, u64), ArchiveError> {
    let mut hasher = Crc32Hasher::new();
    let mut total = 0u64;
    let mut buf = [0u8; 256 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
    Ok((hasher.finalize(), total))
}

fn write_native_rar5_archive(
    opts: &CreateArchiveOptions,
    ctx: &JobContext,
) -> Result<CreateResult, ArchiveError> {
    if opts.password.as_deref().is_some_and(|p| !p.is_empty()) {
        return Err(ArchiveError::UnsupportedFormat(
            "Enkripsi password untuk membuat .rar membutuhkan WinRAR CLI (Rar.exe); gunakan format 7z atau ZIP untuk enkripsi AES-256 bawaan.".into(),
        ));
    }

    ctx.check_point()?;
    let (collected, total_input_bytes) = collect_source_files(
        &opts.sources,
        &opts.include_patterns,
        &opts.exclude_patterns,
        opts.ignore_hidden,
    )?;

    let out_path = Path::new(&opts.output_path);
    let (atomic, file) = AtomicOutputFile::create(out_path)?;
    let mut writer = BufWriter::with_capacity(256 * 1024, file);
    writer.write_all(&RAR5_SIGNATURE)?;

    // Main archive header (type 1): no archive flags.
    let mut main_spec = Vec::with_capacity(2);
    push_rar5_vint(&mut main_spec, 0);
    write_rar5_block(&mut writer, 1, 0, None, &main_spec)?;

    let progress_total = total_input_bytes.max(1);
    let mut processed_bytes = 0u64;
    let mut entries_written = 0usize;
    let mut copy_buf = vec![0u8; 256 * 1024];

    for item in &collected {
        ctx.check_point()?;
        let rel_name = path_to_forward_slash(&item.rel_path)
            .trim_start_matches('/')
            .to_string();
        if rel_name.is_empty() {
            continue;
        }
        let mtime = unix_mtime_secs(&item.abs_path);

        if item.is_dir {
            let mut spec = Vec::with_capacity(32 + rel_name.len());
            // file_flags: 0x0001 (dir) | 0x0002 (unix mtime)
            push_rar5_vint(&mut spec, 0x0001 | 0x0002);
            push_rar5_vint(&mut spec, 0); // unpacked_size
            push_rar5_vint(&mut spec, 0x10); // FILE_ATTRIBUTE_DIRECTORY
            spec.extend_from_slice(&mtime.to_le_bytes());
            push_rar5_vint(&mut spec, 0); // comp_info (Store v0)
            push_rar5_vint(&mut spec, 0); // host_os (Windows)
            push_rar5_vint(&mut spec, rel_name.len() as u64);
            spec.extend_from_slice(rel_name.as_bytes());
            write_rar5_block(&mut writer, 2, 0, None, &spec)?;
            entries_written += 1;
            continue;
        }

        let mut src_file = perf::open_sequential_read(&item.abs_path)?;
        let (data_crc, actual_size) = measure_file_crc_and_size(&mut src_file)?;
        src_file.seek(SeekFrom::Start(0))?;

        let mut spec = Vec::with_capacity(40 + rel_name.len());
        // file_flags: 0x0002 (unix mtime) | 0x0004 (CRC32 present)
        push_rar5_vint(&mut spec, 0x0002 | 0x0004);
        push_rar5_vint(&mut spec, actual_size);
        push_rar5_vint(&mut spec, 0x20); // FILE_ATTRIBUTE_ARCHIVE
        spec.extend_from_slice(&mtime.to_le_bytes());
        spec.extend_from_slice(&data_crc.to_le_bytes());
        push_rar5_vint(&mut spec, 0); // comp_info: Store (method 0, v0)
        push_rar5_vint(&mut spec, 0); // host_os: Windows
        push_rar5_vint(&mut spec, rel_name.len() as u64);
        spec.extend_from_slice(rel_name.as_bytes());

        // header_flags 0x0002 = Data area present.
        write_rar5_block(&mut writer, 2, 0x0002, Some(actual_size), &spec)?;

        let mut remaining = actual_size;
        while remaining > 0 {
            ctx.check_point()?;
            let to_read = (remaining as usize).min(copy_buf.len());
            let n = src_file.read(&mut copy_buf[..to_read])?;
            if n == 0 {
                return Err(ArchiveError::Internal(format!(
                    "File truncated while packing RAR5: {}",
                    item.abs_path.display()
                )));
            }
            writer.write_all(&copy_buf[..n])?;
            remaining -= n as u64;
            processed_bytes += n as u64;
            ctx.report_progress(processed_bytes.min(progress_total), progress_total, Some(&rel_name));
        }
        entries_written += 1;
    }

    // End of archive header (type 5): no extra flags.
    let mut end_spec = Vec::with_capacity(2);
    push_rar5_vint(&mut end_spec, 0);
    write_rar5_block(&mut writer, 5, 0, None, &end_spec)?;
    writer.flush()?;
    drop(writer);
    atomic.commit()?;

    let mut output_bytes = fs::metadata(out_path).map(|m| m.len()).unwrap_or(0);
    if opts.split_volume_bytes > 0 {
        let parts = split_file_into_volumes(out_path, opts.split_volume_bytes)?;
        output_bytes = parts
            .iter()
            .filter_map(|p| fs::metadata(p).ok().map(|m| m.len()))
            .sum();
    }

    remove_sources_if_requested(&opts.sources, opts.delete_source_after);
    ctx.report_progress(progress_total, progress_total, Some(&opts.output_path));

    Ok(CreateResult {
        output_path: opts.output_path.clone(),
        entries_written,
        input_bytes: total_input_bytes,
        output_bytes,
    })
}

fn find_winrar_cli() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        for candidate in [
            r"C:\Program Files\WinRAR\Rar.exe",
            r"C:\Program Files (x86)\WinRAR\Rar.exe",
        ] {
            let p = PathBuf::from(candidate);
            if p.is_file() {
                return Some(p);
            }
        }
        if let Some(path_var) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&path_var) {
                let candidate = dir.join("Rar.exe");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

struct RarSourceGuard {
    path: PathBuf,
    total_len: u64,
    _temp: Option<tempfile::NamedTempFile>,
}

impl RarSourceGuard {
    fn open(archive_path: &Path) -> Result<Self, ArchiveError> {
        if is_numeric_split_path(archive_path) {
            let mut mv = MultiVolumeReader::open(archive_path)?;
            let total_len = mv.total_len();
            let mut tmp = tempfile::Builder::new()
                .prefix("archivepeak-rar-")
                .suffix(".rar")
                .tempfile()?;
            std::io::copy(&mut mv, tmp.as_file_mut())?;
            tmp.as_file_mut().flush()?;
            let path = tmp.path().to_path_buf();
            return Ok(Self {
                path,
                total_len,
                _temp: Some(tmp),
            });
        }
        let resolved = resolve_rar_primary_volume(archive_path);
        let total_len = fs::metadata(&resolved)
            .or_else(|_| fs::metadata(archive_path))?
            .len();
        Ok(Self {
            path: resolved,
            total_len,
            _temp: None,
        })
    }

    fn path(&self) -> &Path {
        &self.path
    }

    fn len(&self) -> u64 {
        self.total_len
    }
}

fn open_rar_listing(
    resolved_path: &Path,
    password: Option<&SecretString>,
) -> Result<unrar::OpenArchive<unrar::List, unrar::CursorBeforeHeader>, ArchiveError> {
    match password {
        Some(pw) if !pw.is_empty() => RarArchive::with_password(resolved_path, pw.expose().as_bytes())
            .open_for_listing()
            .map_err(map_rar_error),
        _ => RarArchive::new(resolved_path)
            .open_for_listing()
            .map_err(map_rar_error),
    }
}

fn open_rar_processing(
    resolved_path: &Path,
    password: Option<&SecretString>,
) -> Result<unrar::OpenArchive<unrar::Process, unrar::CursorBeforeHeader>, ArchiveError> {
    match password {
        Some(pw) if !pw.is_empty() => RarArchive::with_password(resolved_path, pw.expose().as_bytes())
            .open_for_processing()
            .map_err(map_rar_error),
        _ => RarArchive::new(resolved_path)
            .open_for_processing()
            .map_err(map_rar_error),
    }
}

impl ArchiveFormat for RarEngine {
    fn kind(&self) -> ArchiveFormatKind {
        ArchiveFormatKind::Rar
    }

    fn list(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        password: Option<&SecretString>,
    ) -> Result<Vec<ArchiveEntryInfo>, ArchiveError> {
        let source = RarSourceGuard::open(archive_path)?;
        let mut guard = BombGuard::new(limits.clone(), source.len());
        let mut cursor = open_rar_listing(source.path(), password)?;
        let mut entries = Vec::new();

        while let Some(header_guard) = cursor.read_header().map_err(map_rar_error)? {
            guard.record_entry()?;
            let entry = header_guard.entry();
            guard.record_bytes(entry.unpacked_size)?;
            let raw_name = entry.filename.to_string_lossy().into_owned();
            let clean = sanitize_entry_path(&raw_name)?;
            let path_str = path_to_forward_slash(&clean);
            let name = clean
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| path_str.clone());

            entries.push(ArchiveEntryInfo {
                path: path_str,
                name,
                is_dir: entry.is_directory(),
                size: entry.unpacked_size,
                compressed_size: entry.unpacked_size,
                ratio_percent: 0.0,
                modified_timestamp: dos_packed_datetime_to_unix(entry.file_time),
                crc32: Some(entry.file_crc),
                encrypted: entry.is_encrypted(),
                method: format!("RAR ({})", entry.method),
            });
            cursor = header_guard.skip().map_err(map_rar_error)?;
        }

        Ok(entries)
    }

    fn create(
        &self,
        opts: &CreateArchiveOptions,
        ctx: &JobContext,
    ) -> Result<CreateResult, ArchiveError> {
        let Some(rar_cli) = find_winrar_cli() else {
            return write_native_rar5_archive(opts, ctx);
        };

        ctx.check_point()?;
        let out_path = Path::new(&opts.output_path);
        if let Some(parent) = out_path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)?;
            }
        }

        let input_bytes: u64 = opts
            .sources
            .iter()
            .filter_map(|s| fs::metadata(s).ok())
            .map(|m| m.len())
            .sum();

        #[cfg(target_os = "windows")]
        let output = {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let mut cmd = std::process::Command::new(&rar_cli);
            cmd.creation_flags(CREATE_NO_WINDOW);
            cmd.arg("a")
                .arg("-r")
                .arg("-ep1")
                .arg("-idq")
                .arg(format!("-m{}", opts.level.min(5)));
            if opts.solid_archive {
                cmd.arg("-s");
            }
            if let Some(pw) = opts.password.as_deref().filter(|p| !p.is_empty()) {
                if opts.encrypt_filenames {
                    cmd.arg(format!("-hp{pw}"));
                } else {
                    cmd.arg(format!("-p{pw}"));
                }
            }
            if opts.split_volume_bytes >= 1024 {
                cmd.arg(format!("-v{}k", opts.split_volume_bytes / 1024));
            }
            cmd.arg("--").arg(out_path);
            for src in &opts.sources {
                cmd.arg(src);
            }
            cmd.output().map_err(ArchiveError::Io)?
        };
        #[cfg(not(target_os = "windows"))]
        let output = std::process::Command::new(&rar_cli)
            .arg("a")
            .arg("-r")
            .arg(out_path)
            .args(&opts.sources)
            .output()
            .map_err(ArchiveError::Io)?;

        if !output.status.success() {
            let msg = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(ArchiveError::Internal(if msg.is_empty() {
                "Rar.exe failed to create archive".into()
            } else {
                msg
            }));
        }

        let output_bytes = fs::metadata(out_path).map(|m| m.len()).unwrap_or(0);
        remove_sources_if_requested(&opts.sources, opts.delete_source_after);
        ctx.report_progress(input_bytes.max(1), input_bytes.max(1), Some(&opts.output_path));

        Ok(CreateResult {
            output_path: opts.output_path.clone(),
            entries_written: opts.sources.len(),
            input_bytes,
            output_bytes,
        })
    }

    fn extract(
        &self,
        opts: &ExtractArchiveOptions,
        ctx: &JobContext,
    ) -> Result<ExtractResult, ArchiveError> {
        let archive_path = Path::new(&opts.archive_path);
        let base_dest = Path::new(&opts.output_dir);
        fs::create_dir_all(base_dest)?;

        let source = RarSourceGuard::open(archive_path)?;
        let mut guard = BombGuard::new(opts.limits.clone(), source.len());
        let zone_id = if opts.preserve_zone_id {
            read_archive_zone_id(archive_path)
        } else {
            None
        };
        let pw = opts
            .password
            .as_ref()
            .filter(|s| !s.is_empty())
            .map(|s| SecretString::new(s.clone()));

        // [OPTIMASI-NANAZIP] Resolve Smart Extraction / ElimDup prefix if enabled
        let (dest_root_owned, strip_root) = if opts.smart_extract || opts.eliminate_dup_root {
            let listing = open_rar_listing(source.path(), pw.as_ref())?;
            let raw_names: Vec<String> = listing
                .filter_map(Result::ok)
                .map(|e| e.filename.to_string_lossy().into_owned())
                .collect();
            resolve_smart_extract_root(
                archive_path,
                base_dest,
                &raw_names,
                opts.smart_extract,
                opts.eliminate_dup_root,
            )
        } else {
            (base_dest.to_path_buf(), None)
        };
        fs::create_dir_all(&dest_root_owned)?;
        let dest_root = dest_root_owned.as_path();
        let mut dir_cache = DirCache::default();
        let _ = dir_cache.ensure_dir(dest_root);

        let mut cursor = open_rar_processing(source.path(), pw.as_ref())?;
        let mut processed = 0u64;
        let mut extracted = 0usize;

        while let Some(header_guard) = cursor.read_header().map_err(map_rar_error)? {
            ctx.check_point()?;
            guard.record_entry()?;

            let raw_name = header_guard.entry().filename.to_string_lossy().into_owned();
            let clean_rel = sanitize_entry_path(&raw_name)?;
            let rel_str = path_to_forward_slash(&clean_rel);
            let is_dir = header_guard.entry().is_directory();
            let unpacked_size = header_guard.entry().unpacked_size;
            let file_time = header_guard.entry().file_time;

            if !matches_selected(&opts.selected_entries, &rel_str) {
                cursor = header_guard.skip().map_err(map_rar_error)?;
                continue;
            }

            let adjusted_rel = if let Some(ref prefix) = strip_root {
                if let Some(stripped) = rel_str.strip_prefix(prefix) {
                    if stripped.is_empty() {
                        cursor = header_guard.skip().map_err(map_rar_error)?;
                        continue;
                    }
                    sanitize_entry_path(stripped)?
                } else {
                    clean_rel.clone()
                }
            } else {
                clean_rel.clone()
            };

            let safe_target = resolve_safe_destination(dest_root, &adjusted_rel)?;
            if is_dir {
                dir_cache.ensure_dir(&safe_target)?;
                extracted += 1;
                cursor = header_guard.skip().map_err(map_rar_error)?;
                continue;
            }

            dir_cache.ensure_parent(&safe_target)?;

            let Some(final_target) = resolve_conflict_path(&safe_target, opts.conflict_policy)? else {
                cursor = header_guard.skip().map_err(map_rar_error)?;
                continue;
            };

            if unpacked_size > opts.limits.max_total_uncompressed_bytes {
                return Err(ArchiveError::ZipBombDetected(format!(
                    "Entry {} declared size {} exceeds limit",
                    rel_str, unpacked_size
                )));
            }

            // [OPTIMASI-10] Stream directly to sibling atomic temp path via C extract_to (avoids whole-file RAM Vec<u8>)
            let (atomic, tmp_file) = AtomicOutputFile::create(&final_target)?;
            drop(tmp_file);
            let next_cursor = header_guard
                .extract_to(atomic.temp_path())
                .map_err(map_rar_error)?;

            let temp_meta = fs::symlink_metadata(atomic.temp_path())?;
            if temp_meta.file_type().is_symlink() {
                return Err(ArchiveError::SymlinkBlocked(rel_str));
            }
            let actual_len = temp_meta.len();
            guard.record_bytes(actual_len)?;
            let committed = atomic.commit()?;

            apply_zone_identifier(&committed, zone_id.as_deref());
            if opts.preserve_timestamps && file_time > 0 {
                apply_mtime(&committed, dos_packed_datetime_to_unix(file_time));
            }

            processed = processed.saturating_add(actual_len);
            let est_total = source.len().max(processed.saturating_add(1));
            ctx.report_progress(processed, est_total, Some(&rel_str));
            extracted += 1;
            cursor = next_cursor;
        }

        Ok(ExtractResult {
            output_dir: dest_root_owned.to_string_lossy().into_owned(),
            entries_extracted: extracted,
            bytes_written: processed,
        })
    }

    fn test_integrity(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        ctx: &JobContext,
        password: Option<&SecretString>,
    ) -> Result<TestResult, ArchiveError> {
        let source = RarSourceGuard::open(archive_path)?;
        let mut guard = BombGuard::new(limits.clone(), source.len());
        let mut cursor = open_rar_processing(source.path(), password)?;
        let mut processed = 0u64;
        let mut tested = 0usize;

        while let Some(header_guard) = cursor.read_header().map_err(map_rar_error)? {
            ctx.check_point()?;
            guard.record_entry()?;
            let raw_name = header_guard.entry().filename.to_string_lossy().into_owned();
            sanitize_entry_path(&raw_name)?;
            let sz = header_guard.entry().unpacked_size;
            guard.record_bytes(sz)?;
            processed = processed.saturating_add(sz);
            cursor = header_guard.test().map_err(map_rar_error)?;
            tested += 1;
        }

        Ok(TestResult {
            archive_path: archive_path.to_string_lossy().into_owned(),
            entries_tested: tested,
            ok: true,
            total_uncompressed: processed,
        })
    }

    fn preview_entry(
        &self,
        archive_path: &Path,
        entry_path: &str,
        limits: &SecurityLimits,
        password: Option<&SecretString>,
    ) -> Result<EntryPreview, ArchiveError> {
        let target_clean = path_to_forward_slash(&sanitize_entry_path(entry_path)?);
        let source = RarSourceGuard::open(archive_path)?;
        let mut guard = BombGuard::new(limits.clone(), source.len());
        let mut cursor = open_rar_processing(source.path(), password)?;

        let lower = target_clean.to_lowercase();
        let is_img = is_image_extension(&lower);
        let cap = if is_img { PREVIEW_IMAGE_LIMIT } else { PREVIEW_TEXT_LIMIT };

        while let Some(header_guard) = cursor.read_header().map_err(map_rar_error)? {
            guard.record_entry()?;
            let raw_name = header_guard.entry().filename.to_string_lossy().into_owned();
            let rel = path_to_forward_slash(&sanitize_entry_path(&raw_name)?);
            let is_dir = header_guard.entry().is_directory();
            let sz = header_guard.entry().unpacked_size;

            if rel != target_clean || is_dir {
                cursor = header_guard.skip().map_err(map_rar_error)?;
                continue;
            }
            if sz > cap as u64 && is_img {
                return Ok(EntryPreview {
                    path: rel,
                    kind: PreviewKind::BinaryTooLarge,
                    mime_type: "application/octet-stream".into(),
                    text_content: None,
                    base64_data: None,
                    truncated: false,
                });
            }
            // [OPTIMASI-10] Extract to staged TempDir and read bounded preview slice without loading full entry into RAM
            guard.record_bytes(sz.min(cap as u64))?;
            let tmp = TempDir::new()?;
            let staging_file = tmp.path().join("rar-preview.bin");
            let _ = header_guard
                .extract_to(&staging_file)
                .map_err(map_rar_error)?;
            let meta = fs::symlink_metadata(&staging_file)?;
            if meta.file_type().is_symlink() {
                return Err(ArchiveError::SymlinkBlocked(rel));
            }
            let reader = BufReader::new(perf::open_sequential_read(&staging_file)?);
            let mut bytes = Vec::with_capacity(cap.min(meta.len() as usize));
            reader.take((cap + 1) as u64).read_to_end(&mut bytes)?;
            let truncated = bytes.len() > cap;
            if truncated {
                bytes.truncate(cap);
            }
            return Ok(build_entry_preview(&rel, &bytes, truncated));
        }

        Err(ArchiveError::InvalidPath(format!(
            "Entry not found: {entry_path}"
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::{CompressionMethod, ConflictPolicy};
    use crate::jobs::JobKind;
    use std::sync::Arc;

    #[test]
    fn creates_and_extracts_rar5_without_winrar() {
        let tmp = TempDir::new().unwrap();
        let src_dir = tmp.path().join("project");
        let nested = src_dir.join("sub");
        fs::create_dir_all(&nested).unwrap();
        let f1 = src_dir.join("hello.txt");
        let f2 = nested.join("data.bin");
        fs::write(&f1, b"Hello ArchivePeak RAR5!\n").unwrap();
        let payload: Vec<u8> = (0..4096).map(|i| (i % 251) as u8).collect();
        fs::write(&f2, &payload).unwrap();

        let out_rar = tmp.path().join("project.rar");
        let ctx = JobContext::standalone("r", JobKind::Create, "test", Arc::new(|_| {}));
        let res = RarEngine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src_dir.to_string_lossy().into_owned()],
                    output_path: out_rar.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::Rar,
                    level: 5,
                    method: CompressionMethod::Auto,
                    threads: 0,
                    include_patterns: vec![],
                    exclude_patterns: vec![],
                    ignore_hidden: false,
                    delete_source_after: false,
                    password: None,
                    encrypt_filenames: false,
                    solid_archive: false,
                    dictionary_size_mb: 0,
                    split_volume_bytes: 0,
                },
                &ctx,
            )
            .expect("native RAR5 create should succeed without WinRAR");
        assert!(res.entries_written >= 2);
        assert!(out_rar.exists());

        let entries = RarEngine
            .list(&out_rar, &SecurityLimits::default(), None)
            .expect("list created rar5");
        assert!(entries.iter().any(|e| e.path.ends_with("hello.txt")));
        assert!(entries.iter().any(|e| e.path.ends_with("sub/data.bin")));

        let integrity = RarEngine
            .test_integrity(&out_rar, &SecurityLimits::default(), &ctx, None)
            .expect("test integrity rar5");
        assert!(integrity.ok);

        let extract_dir = tmp.path().join("out");
        RarEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: out_rar.to_string_lossy().into_owned(),
                    output_dir: extract_dir.to_string_lossy().into_owned(),
                    selected_entries: None,
                    conflict_policy: ConflictPolicy::Overwrite,
                    preserve_timestamps: true,
                    ..Default::default()
                },
                &ctx,
            )
            .expect("extract created rar5");
        assert_eq!(
            fs::read(extract_dir.join("project").join("hello.txt")).unwrap(),
            b"Hello ArchivePeak RAR5!\n"
        );
        assert_eq!(
            fs::read(extract_dir.join("project").join("sub").join("data.bin")).unwrap(),
            payload
        );
        let sevenz_cli = Path::new(r"C:\Program Files\7-Zip\7z.exe");
        if sevenz_cli.exists() {
            let status = std::process::Command::new(sevenz_cli)
                .arg("t")
                .arg(&out_rar)
                .status()
                .expect("run 7z t");
            assert!(status.success(), "7z t should validate generated RAR5");
        }
    }

    #[test]
    fn resolves_multivolume_rar_parts_and_dos_timestamps() {
        let tmp = TempDir::new().unwrap();
        let vol_rar = tmp.path().join("release.rar");
        let vol_r00 = tmp.path().join("release.r00");
        fs::write(&vol_rar, b"Rar!").unwrap();
        fs::write(&vol_r00, b"part").unwrap();
        assert_eq!(resolve_rar_primary_volume(&vol_r00), vol_rar);

        let part1 = tmp.path().join("movie.part01.rar");
        let part2 = tmp.path().join("movie.part02.rar");
        fs::write(&part1, b"Rar!").unwrap();
        fs::write(&part2, b"part").unwrap();
        assert_eq!(resolve_rar_primary_volume(&part2), part1);

        // 2026-03-15 10:30:00 in MS-DOS packed datetime:
        // year=(2026-1980)=46, month=3, day=15, hour=10, min=30, sec/2=0
        let dos: u32 = (46 << 25) | (3 << 21) | (15 << 16) | (10 << 11) | (30 << 5);
        let ts = dos_packed_datetime_to_unix(dos).expect("valid dos timestamp");
        assert!(ts > 1_700_000_000);
    }

    #[test]
    fn lists_and_extracts_byte_split_rar_001() {
        let tmp = TempDir::new().unwrap();
        let src_file = tmp.path().join("notes.txt");
        let content = "ArchivePeak byte-split RAR5 volume payload\n".repeat(120);
        fs::write(&src_file, content.as_bytes()).unwrap();

        let out_rar = tmp.path().join("notes.rar");
        let ctx = JobContext::standalone("r2", JobKind::Create, "split-rar", Arc::new(|_| {}));
        RarEngine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src_file.to_string_lossy().into_owned()],
                    output_path: out_rar.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::Rar,
                    level: 5,
                    method: CompressionMethod::Auto,
                    threads: 0,
                    include_patterns: vec![],
                    exclude_patterns: vec![],
                    ignore_hidden: false,
                    delete_source_after: false,
                    password: None,
                    encrypt_filenames: false,
                    solid_archive: false,
                    dictionary_size_mb: 0,
                    split_volume_bytes: 1500,
                },
                &ctx,
            )
            .expect("create split rar");

        let part1 = tmp.path().join("notes.rar.001");
        let part2 = tmp.path().join("notes.rar.002");
        assert!(part1.exists() && part2.exists());

        let entries = RarEngine
            .list(&part2, &SecurityLimits::default(), None)
            .expect("list byte-split rar from .002");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].path, "notes.txt");

        let out_dir = tmp.path().join("extracted");
        RarEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: part2.to_string_lossy().into_owned(),
                    output_dir: out_dir.to_string_lossy().into_owned(),
                    conflict_policy: ConflictPolicy::Overwrite,
                    ..Default::default()
                },
                &ctx,
            )
            .expect("extract byte-split rar from .002");
        assert_eq!(fs::read_to_string(out_dir.join("notes.txt")).unwrap(), content);
    }
}
