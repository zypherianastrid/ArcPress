use std::fs;
use std::path::Path;

use unrar::error::{Code as UnrarCode, UnrarError};
use unrar::Archive as RarArchive;

use crate::engine::io_helpers::{resolve_conflict_path, AtomicOutputFile};
use crate::engine::{
    build_entry_preview, matches_selected, path_to_forward_slash, ArchiveEntryInfo, ArchiveFormat,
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

fn open_rar_listing(
    archive_path: &Path,
    password: Option<&SecretString>,
) -> Result<unrar::OpenArchive<unrar::List, unrar::CursorBeforeHeader>, ArchiveError> {
    match password {
        Some(pw) if !pw.is_empty() => RarArchive::with_password(archive_path, pw.expose().as_bytes())
            .open_for_listing()
            .map_err(map_rar_error),
        _ => RarArchive::new(archive_path)
            .open_for_listing()
            .map_err(map_rar_error),
    }
}

fn open_rar_processing(
    archive_path: &Path,
    password: Option<&SecretString>,
) -> Result<unrar::OpenArchive<unrar::Process, unrar::CursorBeforeHeader>, ArchiveError> {
    match password {
        Some(pw) if !pw.is_empty() => RarArchive::with_password(archive_path, pw.expose().as_bytes())
            .open_for_processing()
            .map_err(map_rar_error),
        _ => RarArchive::new(archive_path)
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
        let compressed_len = fs::metadata(archive_path)?.len();
        let mut guard = BombGuard::new(limits.clone(), compressed_len);
        let mut cursor = open_rar_listing(archive_path, password)?;
        let mut entries = Vec::new();

        while let Some(header_guard) = cursor.read_header().map_err(map_rar_error)? {
            guard.record_entry()?;
            let entry = header_guard.entry();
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
                modified_timestamp: Some(entry.file_time as i64),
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
        _opts: &CreateArchiveOptions,
        _ctx: &JobContext,
    ) -> Result<CreateResult, ArchiveError> {
        Err(ArchiveError::UnsupportedFormat(
            "RAR format is read-only (extraction/browse/test only)".into(),
        ))
    }

    fn extract(
        &self,
        opts: &ExtractArchiveOptions,
        ctx: &JobContext,
    ) -> Result<ExtractResult, ArchiveError> {
        let archive_path = Path::new(&opts.archive_path);
        let dest_root = Path::new(&opts.output_dir);
        fs::create_dir_all(dest_root)?;

        let compressed_len = fs::metadata(archive_path)?.len();
        let mut guard = BombGuard::new(opts.limits.clone(), compressed_len);
        let pw = opts
            .password
            .as_ref()
            .filter(|s| !s.is_empty())
            .map(|s| SecretString::new(s.clone()));

        let mut cursor = open_rar_processing(archive_path, pw.as_ref())?;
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

            if !matches_selected(&opts.selected_entries, &rel_str) {
                cursor = header_guard.skip().map_err(map_rar_error)?;
                continue;
            }

            let safe_target = resolve_safe_destination(dest_root, &clean_rel)?;
            if is_dir {
                fs::create_dir_all(&safe_target)?;
                extracted += 1;
                cursor = header_guard.skip().map_err(map_rar_error)?;
                continue;
            }

            if let Some(parent) = safe_target.parent() {
                fs::create_dir_all(parent)?;
            }

            let Some(final_target) = resolve_conflict_path(&safe_target, opts.conflict_policy)? else {
                cursor = header_guard.skip().map_err(map_rar_error)?;
                continue;
            };

            guard.record_bytes(unpacked_size)?;
            let (atomic, mut out_file) = AtomicOutputFile::create(&final_target)?;
            let (bytes, next_cursor) = header_guard.read().map_err(map_rar_error)?;
            use std::io::Write;
            out_file.write_all(&bytes)?;
            out_file.flush()?;
            drop(out_file);
            atomic.commit()?;

            processed = processed.saturating_add(bytes.len() as u64);
            ctx.report_progress(processed, processed, Some(&rel_str));
            extracted += 1;
            cursor = next_cursor;
        }

        Ok(ExtractResult {
            output_dir: dest_root.to_string_lossy().into_owned(),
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
        let compressed_len = fs::metadata(archive_path)?.len();
        let mut guard = BombGuard::new(limits.clone(), compressed_len);
        let mut cursor = open_rar_processing(archive_path, password)?;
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
        let compressed_len = fs::metadata(archive_path)?.len();
        let mut guard = BombGuard::new(limits.clone(), compressed_len);
        let mut cursor = open_rar_processing(archive_path, password)?;

        let lower = target_clean.to_lowercase();
        let is_img = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp"]
            .iter()
            .any(|ext| lower.ends_with(ext));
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
            guard.record_bytes(sz.min(cap as u64))?;
            let (mut bytes, _) = header_guard.read().map_err(map_rar_error)?;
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
    use crate::engine::CompressionMethod;
    use crate::jobs::JobKind;
    use std::sync::Arc;

    #[test]
    fn rar_is_strictly_read_only() {
        let ctx = JobContext::standalone("r", JobKind::Create, "test", Arc::new(|_| {}));
        let res = RarEngine.create(
            &CreateArchiveOptions {
                sources: vec!["a.txt".into()],
                output_path: "out.rar".into(),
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
        );
        assert!(matches!(res, Err(ArchiveError::UnsupportedFormat(_))));
    }
}
