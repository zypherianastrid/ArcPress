use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod as ZipCompression, ZipArchive, ZipWriter};

use crate::engine::io_helpers::{
    collect_source_files, resolve_conflict_path, stream_copy_guarded, AtomicOutputFile,
};
use crate::engine::split_volume::{is_split_volume_path, split_file_into_volumes, MultiVolumeReader};
use crate::engine::{
    apply_mtime, build_entry_preview, matches_selected, path_to_forward_slash,
    remove_sources_if_requested, ArchiveEntryInfo, ArchiveFormat, ArchiveFormatKind,
    CompressionMethod, CreateArchiveOptions, CreateResult, EntryPreview, ExtractArchiveOptions,
    ExtractResult, PreviewKind, TestResult, PREVIEW_IMAGE_LIMIT, PREVIEW_TEXT_LIMIT,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{
    resolve_safe_destination, sanitize_entry_path, BombGuard, SecretString, SecurityLimits,
};

pub struct ZipEngine;

fn map_zip_err(err: zip::result::ZipError) -> ArchiveError {
    match err {
        zip::result::ZipError::InvalidPassword => ArchiveError::WrongPassword,
        zip::result::ZipError::UnsupportedArchive(msg)
            if msg.to_lowercase().contains("password") || msg.to_lowercase().contains("decrypt") =>
        {
            ArchiveError::WrongPassword
        }
        zip::result::ZipError::Io(e) => ArchiveError::Io(e),
        other => ArchiveError::IntegrityFailed(other.to_string()),
    }
}

fn map_zip_method(method: CompressionMethod, level: u32) -> ZipCompression {
    if level == 0 {
        return ZipCompression::Stored;
    }
    match method {
        CompressionMethod::Store => ZipCompression::Stored,
        CompressionMethod::Bzip2 => ZipCompression::Bzip2,
        CompressionMethod::Zstd => ZipCompression::Zstd,
        CompressionMethod::Auto | CompressionMethod::Deflate | CompressionMethod::Lzma => {
            ZipCompression::Deflated
        }
    }
}

fn zip_datetime_to_unix(dt: Option<zip::DateTime>) -> Option<i64> {
    let dt = dt?;
    // Civil date to Unix timestamp (UTC approximation for ZIP DOS timestamps)
    let y = dt.year() as i64;
    let m = dt.month() as i64;
    let d = dt.day() as i64;
    let y_adj = y - if m <= 2 { 1 } else { 0 };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = y_adj - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(
        days * 86_400
            + (dt.hour() as i64) * 3_600
            + (dt.minute() as i64) * 60
            + (dt.second() as i64),
    )
}

impl ArchiveFormat for ZipEngine {
    fn kind(&self) -> ArchiveFormatKind {
        ArchiveFormatKind::Zip
    }

    fn list(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        _password: Option<&SecretString>,
    ) -> Result<Vec<ArchiveEntryInfo>, ArchiveError> {
        let mv = MultiVolumeReader::open(archive_path)?;
        let compressed_len = mv.total_len();
        let mut archive = ZipArchive::new(BufReader::new(mv)).map_err(map_zip_err)?;

        let mut guard = BombGuard::new(limits.clone(), compressed_len);
        let mut entries = Vec::with_capacity(archive.len());

        for i in 0..archive.len() {
            guard.record_entry()?;
            let entry = archive
                .by_index_raw(i)
                .map_err(|e| ArchiveError::IntegrityFailed(e.to_string()))?;

            let raw_name = entry.name().to_string();
            let clean = sanitize_entry_path(&raw_name)?;
            let path_str = path_to_forward_slash(&clean);
            let name = clean
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| path_str.clone());

            let size = entry.size();
            let csize = entry.compressed_size();
            let ratio_percent = if size > 0 {
                ((1.0 - (csize as f64 / size as f64)) * 100.0).clamp(0.0, 99.9)
            } else {
                0.0
            };

            entries.push(ArchiveEntryInfo {
                path: path_str,
                name,
                is_dir: entry.is_dir(),
                size,
                compressed_size: csize,
                ratio_percent: (ratio_percent * 10.0).round() / 10.0,
                modified_timestamp: zip_datetime_to_unix(entry.last_modified()),
                crc32: Some(entry.crc32()),
                encrypted: entry.encrypted(),
                method: format!("{:?}", entry.compression()),
            });
        }

        Ok(entries)
    }

    fn create(
        &self,
        opts: &CreateArchiveOptions,
        ctx: &JobContext,
    ) -> Result<CreateResult, ArchiveError> {
        let (items, total_bytes) = collect_source_files(
            &opts.sources,
            &opts.include_patterns,
            &opts.exclude_patterns,
            opts.ignore_hidden,
        )?;

        let out_path = Path::new(&opts.output_path);
        let (atomic, file) = AtomicOutputFile::create(out_path)?;
        let mut zip = ZipWriter::new(BufWriter::new(file));

        let zip_method = map_zip_method(opts.method, opts.level);
        let mut options = SimpleFileOptions::default().compression_method(zip_method);
        if zip_method != ZipCompression::Stored {
            options = options.compression_level(Some(opts.level.clamp(1, 9) as i64));
        }
        let pw_secret = opts
            .password
            .as_ref()
            .filter(|s| !s.is_empty())
            .map(|s| SecretString::new(s.clone()));
        if let Some(pw) = &pw_secret {
            options = options.with_aes_encryption(zip::AesMode::Aes256, pw.expose());
        }

        let mut processed = 0u64;
        let mut entries_written = 0usize;

        for item in &items {
            ctx.check_point()?;
            let entry_name = path_to_forward_slash(&item.rel_path);
            if item.is_dir {
                zip.add_directory(format!("{entry_name}/"), options)
                    .map_err(|e| ArchiveError::Internal(e.to_string()))?;
                entries_written += 1;
                continue;
            }

            zip.start_file(&entry_name, options)
                .map_err(|e| ArchiveError::Internal(e.to_string()))?;

            let mut src = File::open(&item.abs_path)?;
            stream_copy_guarded(
                &mut src,
                Some(&mut zip),
                None,
                ctx,
                &mut processed,
                total_bytes,
                &entry_name,
            )?;
            entries_written += 1;
        }

        let buf_writer = zip
            .finish()
            .map_err(|e| ArchiveError::Internal(e.to_string()))?;
        drop(buf_writer);

        let committed_path = atomic.commit()?;
        let final_path = if opts.split_volume_bytes > 0 {
            let parts = split_file_into_volumes(&committed_path, opts.split_volume_bytes)?;
            parts.into_iter().next().unwrap_or(committed_path)
        } else {
            committed_path
        };
        let output_bytes = fs::metadata(&final_path)?.len();
        remove_sources_if_requested(&opts.sources, opts.delete_source_after);

        Ok(CreateResult {
            output_path: final_path.to_string_lossy().into_owned(),
            entries_written,
            input_bytes: total_bytes,
            output_bytes,
        })
    }

    fn extract(
        &self,
        opts: &ExtractArchiveOptions,
        ctx: &JobContext,
    ) -> Result<ExtractResult, ArchiveError> {
        let archive_path = Path::new(&opts.archive_path);
        let dest_root = Path::new(&opts.output_dir);
        fs::create_dir_all(dest_root)?;

        let mv = MultiVolumeReader::open(archive_path)?;
        let archive_bytes = mv.total_len();
        let mut archive = ZipArchive::new(BufReader::new(mv)).map_err(map_zip_err)?;

        let pw_secret = opts
            .password
            .as_ref()
            .filter(|s| !s.is_empty())
            .map(|s| SecretString::new(s.clone()));

        let mut guard = BombGuard::new(opts.limits.clone(), archive_bytes);
        let mut total_declared: u64 = 0;
        for i in 0..archive.len() {
            if let Ok(entry) = archive.by_index_raw(i) {
                total_declared = total_declared.saturating_add(entry.size());
            }
        }

        let mut processed = 0u64;
        let mut extracted_count = 0usize;

        for i in 0..archive.len() {
            ctx.check_point()?;
            guard.record_entry()?;

            let is_encrypted = archive
                .by_index_raw(i)
                .map(|e| e.encrypted())
                .unwrap_or(false);

            let mut entry = if is_encrypted {
                let Some(pw) = &pw_secret else {
                    return Err(ArchiveError::WrongPassword);
                };
                archive
                    .by_index_decrypt(i, pw.expose().as_bytes())
                    .map_err(map_zip_err)?
            } else {
                archive.by_index(i).map_err(map_zip_err)?
            };

            if entry.is_symlink() {
                return Err(ArchiveError::SymlinkBlocked(entry.name().to_string()));
            }

            let raw_name = entry.name().to_string();
            let clean_rel = sanitize_entry_path(&raw_name)?;
            let rel_str = path_to_forward_slash(&clean_rel);

            if !matches_selected(&opts.selected_entries, &rel_str) {
                continue;
            }

            let safe_target = resolve_safe_destination(dest_root, &clean_rel)?;

            if entry.is_dir() {
                fs::create_dir_all(&safe_target)?;
                extracted_count += 1;
                continue;
            }

            if let Some(parent) = safe_target.parent() {
                fs::create_dir_all(parent)?;
            }

            let Some(final_target) = resolve_conflict_path(&safe_target, opts.conflict_policy)? else {
                continue;
            };

            let mtime = zip_datetime_to_unix(entry.last_modified());
            let (atomic, mut out_file) = AtomicOutputFile::create(&final_target)?;
            stream_copy_guarded(
                &mut entry,
                Some(&mut out_file),
                Some(&mut guard),
                ctx,
                &mut processed,
                total_declared,
                &rel_str,
            )?;
            out_file.flush()?;
            drop(out_file);
            let committed = atomic.commit()?;

            if opts.preserve_timestamps {
                apply_mtime(&committed, mtime);
            }
            extracted_count += 1;
        }

        Ok(ExtractResult {
            output_dir: dest_root.to_string_lossy().into_owned(),
            entries_extracted: extracted_count,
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
        let mv = MultiVolumeReader::open(archive_path)?;
        let archive_bytes = mv.total_len();
        let mut archive = ZipArchive::new(BufReader::new(mv)).map_err(map_zip_err)?;

        let mut guard = BombGuard::new(limits.clone(), archive_bytes);
        let mut total_declared: u64 = 0;
        for i in 0..archive.len() {
            if let Ok(entry) = archive.by_index_raw(i) {
                total_declared = total_declared.saturating_add(entry.size());
            }
        }

        let mut processed = 0u64;
        let mut tested = 0usize;

        for i in 0..archive.len() {
            ctx.check_point()?;
            guard.record_entry()?;
            let is_encrypted = archive
                .by_index_raw(i)
                .map(|e| e.encrypted())
                .unwrap_or(false);
            let mut entry = if is_encrypted {
                let Some(pw) = password.filter(|p| !p.is_empty()) else {
                    return Err(ArchiveError::WrongPassword);
                };
                archive
                    .by_index_decrypt(i, pw.expose().as_bytes())
                    .map_err(map_zip_err)?
            } else {
                archive.by_index(i).map_err(map_zip_err)?
            };

            let name = entry.name().to_string();
            sanitize_entry_path(&name)?;

            if !entry.is_dir() {
                let expected_crc = entry.crc32();
                let (_, actual_crc) = stream_copy_guarded(
                    &mut entry,
                    Option::<&mut std::io::Sink>::None,
                    Some(&mut guard),
                    ctx,
                    &mut processed,
                    total_declared,
                    &name,
                )?;
                if actual_crc != expected_crc {
                    return Err(ArchiveError::IntegrityFailed(format!(
                        "CRC mismatch for {name}: expected {expected_crc:#x}, got {actual_crc:#x}"
                    )));
                }
            }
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
        let mv = MultiVolumeReader::open(archive_path)?;
        let archive_bytes = mv.total_len();
        let mut archive = ZipArchive::new(BufReader::new(mv)).map_err(map_zip_err)?;

        let mut guard = BombGuard::new(limits.clone(), archive_bytes);
        let lower = target_clean.to_lowercase();
        let is_img = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp"]
            .iter()
            .any(|ext| lower.ends_with(ext));
        let cap = if is_img { PREVIEW_IMAGE_LIMIT } else { PREVIEW_TEXT_LIMIT };

        for i in 0..archive.len() {
            guard.record_entry()?;
            let is_encrypted = archive
                .by_index_raw(i)
                .map(|e| e.encrypted())
                .unwrap_or(false);
            let mut entry = if is_encrypted {
                let Some(pw) = password.filter(|p| !p.is_empty()) else {
                    return Err(ArchiveError::WrongPassword);
                };
                archive
                    .by_index_decrypt(i, pw.expose().as_bytes())
                    .map_err(map_zip_err)?
            } else {
                archive.by_index(i).map_err(map_zip_err)?
            };
            let clean = sanitize_entry_path(entry.name())?;
            let rel = path_to_forward_slash(&clean);
            if rel != target_clean || entry.is_dir() {
                continue;
            }
            if is_img && entry.size() > PREVIEW_IMAGE_LIMIT as u64 {
                return Ok(EntryPreview {
                    path: rel,
                    kind: PreviewKind::BinaryTooLarge,
                    mime_type: "application/octet-stream".into(),
                    text_content: None,
                    base64_data: None,
                    truncated: false,
                });
            }

            let mut buf = Vec::with_capacity((entry.size() as usize).min(cap));
            let mut limited = (&mut entry).take((cap + 1) as u64);
            limited.read_to_end(&mut buf)?;
            let truncated = buf.len() > cap;
            if truncated {
                buf.truncate(cap);
            }
            guard.record_bytes(buf.len() as u64)?;
            return Ok(build_entry_preview(&rel, &buf, truncated));
        }

        Err(ArchiveError::InvalidPath(format!(
            "Entry not found in archive: {entry_path}"
        )))
    }

    fn add_entries(
        &self,
        archive_path: &Path,
        sources: &[String],
        _password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        if is_split_volume_path(archive_path) {
            return Err(ArchiveError::UnsupportedFormat(
                "Editing split multi-volume archives is not supported".into(),
            ));
        }
        let (items, _) = collect_source_files(sources, &[], &[], false)?;
        let src_file = File::open(archive_path)?;
        let mut archive = ZipArchive::new(BufReader::new(src_file))
            .map_err(|e| ArchiveError::IntegrityFailed(e.to_string()))?;

        let (atomic, out_file) = AtomicOutputFile::create(archive_path)?;
        let mut writer = ZipWriter::new(BufWriter::new(out_file));

        let incoming_names: std::collections::HashSet<String> = items
            .iter()
            .map(|i| path_to_forward_slash(&i.rel_path))
            .collect();

        for i in 0..archive.len() {
            let entry = archive
                .by_index_raw(i)
                .map_err(|e| ArchiveError::IntegrityFailed(e.to_string()))?;
            let clean = path_to_forward_slash(&sanitize_entry_path(entry.name())?);
            if incoming_names.contains(&clean) {
                continue;
            }
            writer
                .raw_copy_file(entry)
                .map_err(|e| ArchiveError::Internal(e.to_string()))?;
        }

        let options = SimpleFileOptions::default()
            .compression_method(ZipCompression::Deflated)
            .compression_level(Some(6));

        for item in &items {
            let entry_name = path_to_forward_slash(&item.rel_path);
            if item.is_dir {
                writer
                    .add_directory(format!("{entry_name}/"), options)
                    .map_err(|e| ArchiveError::Internal(e.to_string()))?;
            } else {
                writer
                    .start_file(&entry_name, options)
                    .map_err(|e| ArchiveError::Internal(e.to_string()))?;
                let mut f = File::open(&item.abs_path)?;
                std::io::copy(&mut f, &mut writer)?;
            }
        }

        let inner = writer
            .finish()
            .map_err(|e| ArchiveError::Internal(e.to_string()))?;
        drop(inner);
        drop(archive);
        atomic.commit()?;
        Ok(())
    }

    fn rename_entry(
        &self,
        archive_path: &Path,
        old_path: &str,
        new_path: &str,
        _password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        let old_clean = path_to_forward_slash(&sanitize_entry_path(old_path)?);
        let new_clean = path_to_forward_slash(&sanitize_entry_path(new_path)?);

        let src_file = File::open(archive_path)?;
        let mut archive = ZipArchive::new(BufReader::new(src_file))
            .map_err(|e| ArchiveError::IntegrityFailed(e.to_string()))?;

        let (atomic, out_file) = AtomicOutputFile::create(archive_path)?;
        let mut writer = ZipWriter::new(BufWriter::new(out_file));
        let mut found = false;

        for i in 0..archive.len() {
            let entry = archive
                .by_index_raw(i)
                .map_err(|e| ArchiveError::IntegrityFailed(e.to_string()))?;
            let current_clean = path_to_forward_slash(&sanitize_entry_path(entry.name())?);

            if current_clean == old_clean {
                found = true;
                let final_name = if entry.is_dir() {
                    format!("{new_clean}/")
                } else {
                    new_clean.clone()
                };
                writer
                    .raw_copy_file_rename(entry, final_name)
                    .map_err(|e| ArchiveError::Internal(e.to_string()))?;
            } else if current_clean.starts_with(&format!("{old_clean}/")) {
                found = true;
                let suffix = &current_clean[old_clean.len()..];
                let final_name = if entry.is_dir() {
                    format!("{new_clean}{suffix}/")
                } else {
                    format!("{new_clean}{suffix}")
                };
                writer
                    .raw_copy_file_rename(entry, final_name)
                    .map_err(|e| ArchiveError::Internal(e.to_string()))?;
            } else {
                writer
                    .raw_copy_file(entry)
                    .map_err(|e| ArchiveError::Internal(e.to_string()))?;
            }
        }

        if !found {
            return Err(ArchiveError::InvalidPath(format!(
                "Entry not found: {old_clean}"
            )));
        }

        let inner = writer
            .finish()
            .map_err(|e| ArchiveError::Internal(e.to_string()))?;
        drop(inner);
        drop(archive);
        atomic.commit()?;
        Ok(())
    }

    fn delete_entries(
        &self,
        archive_path: &Path,
        entry_paths: &[String],
        _password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        let mut targets = Vec::with_capacity(entry_paths.len());
        for p in entry_paths {
            targets.push(path_to_forward_slash(&sanitize_entry_path(p)?));
        }

        let src_file = File::open(archive_path)?;
        let mut archive = ZipArchive::new(BufReader::new(src_file))
            .map_err(|e| ArchiveError::IntegrityFailed(e.to_string()))?;

        let (atomic, out_file) = AtomicOutputFile::create(archive_path)?;
        let mut writer = ZipWriter::new(BufWriter::new(out_file));

        for i in 0..archive.len() {
            let entry = archive
                .by_index_raw(i)
                .map_err(|e| ArchiveError::IntegrityFailed(e.to_string()))?;
            let current_clean = path_to_forward_slash(&sanitize_entry_path(entry.name())?);
            let should_delete = targets.iter().any(|t| {
                current_clean == *t || current_clean.starts_with(&format!("{t}/"))
            });
            if should_delete {
                continue;
            }
            writer
                .raw_copy_file(entry)
                .map_err(|e| ArchiveError::Internal(e.to_string()))?;
        }

        let inner = writer
            .finish()
            .map_err(|e| ArchiveError::Internal(e.to_string()))?;
        drop(inner);
        drop(archive);
        atomic.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::ConflictPolicy;
    use crate::jobs::JobKind;
    use std::sync::Arc;
    use tempfile::TempDir;

    fn noop_ctx(kind: JobKind) -> JobContext {
        JobContext::standalone("t", kind, "test", Arc::new(|_| {}))
    }

    #[test]
    fn zip_create_list_test_extract_roundtrip() {
        let tmp = TempDir::new().expect("tempdir");
        let src_dir = tmp.path().join("src");
        fs::create_dir_all(src_dir.join("sub")).unwrap();
        fs::write(src_dir.join("hello.txt"), b"Hello ArchivePeak ZIP!").unwrap();
        fs::write(src_dir.join("sub/data.json"), br#"{"ok":true}"#).unwrap();
        fs::write(src_dir.join("ignore.log"), b"ignored").unwrap();

        let archive_path = tmp.path().join("out.zip");
        let engine = ZipEngine;

        let create_res = engine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src_dir.to_string_lossy().into_owned()],
                    output_path: archive_path.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::Zip,
                    level: 6,
                    method: CompressionMethod::Deflate,
                    threads: 0,
                    include_patterns: vec![],
                    exclude_patterns: vec!["*.log".into()],
                    ignore_hidden: true,
                    delete_source_after: false,
                    password: None,
                    encrypt_filenames: false,
                    solid_archive: false,
                    dictionary_size_mb: 0,
                    split_volume_bytes: 0,
                },
                &noop_ctx(JobKind::Create),
            )
            .expect("create zip");
        assert!(create_res.entries_written >= 2);
        assert!(archive_path.exists());

        let listed = engine
            .list(&archive_path, &SecurityLimits::default(), None)
            .expect("list zip");
        assert!(listed.iter().any(|e| e.path.ends_with("hello.txt")));
        assert!(!listed.iter().any(|e| e.path.ends_with("ignore.log")));

        let test_res = engine
            .test_integrity(&archive_path, &SecurityLimits::default(), &noop_ctx(JobKind::Test), None)
            .expect("test zip");
        assert!(test_res.ok);

        let extract_dir = tmp.path().join("extracted");
        let ext_res = engine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: archive_path.to_string_lossy().into_owned(),
                    output_dir: extract_dir.to_string_lossy().into_owned(),
                    selected_entries: None,
                    conflict_policy: ConflictPolicy::Overwrite,
                    preserve_timestamps: true,
                    limits: SecurityLimits::default(),
                    password: None,
                },
                &noop_ctx(JobKind::Extract),
            )
            .expect("extract zip");
        assert!(ext_res.entries_extracted >= 2);
        assert_eq!(
            fs::read(extract_dir.join("src/hello.txt")).unwrap(),
            b"Hello ArchivePeak ZIP!"
        );
    }

    #[test]
    fn zip_blocks_zip_slip_malicious_entry() {
        let tmp = TempDir::new().expect("tempdir");
        let bad_zip = tmp.path().join("evil.zip");
        {
            let f = File::create(&bad_zip).unwrap();
            let mut zw = ZipWriter::new(f);
            zw.start_file("../evil.txt", SimpleFileOptions::default())
                .unwrap();
            zw.write_all(b"pwned").unwrap();
            zw.finish().unwrap();
        }

        let engine = ZipEngine;
        let out_dir = tmp.path().join("out");
        let res = engine.extract(
            &ExtractArchiveOptions {
                archive_path: bad_zip.to_string_lossy().into_owned(),
                output_dir: out_dir.to_string_lossy().into_owned(),
                selected_entries: None,
                conflict_policy: ConflictPolicy::Overwrite,
                preserve_timestamps: false,
                limits: SecurityLimits::default(),
                password: None,
            },
            &noop_ctx(JobKind::Extract),
        );
        assert!(matches!(res, Err(ArchiveError::PathTraversal(_))));
        assert!(!tmp.path().join("evil.txt").exists());
    }

    #[test]
    fn zip_cancellation_cleans_temp_file() {
        let tmp = TempDir::new().expect("tempdir");
        let src = tmp.path().join("big.bin");
        fs::write(&src, vec![42u8; 256 * 1024]).unwrap();

        let out = tmp.path().join("cancelled.zip");
        let ctx = noop_ctx(JobKind::Create);
        ctx.request_cancel();

        let res = ZipEngine.create(
            &CreateArchiveOptions {
                sources: vec![src.to_string_lossy().into_owned()],
                output_path: out.to_string_lossy().into_owned(),
                format: ArchiveFormatKind::Zip,
                level: 5,
                method: CompressionMethod::Deflate,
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
        assert!(matches!(res, Err(ArchiveError::Cancelled)));
        assert!(!out.exists());
        // No leftover .ap-tmp files
        let leftovers: Vec<_> = fs::read_dir(tmp.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains("ap-tmp"))
            .collect();
        assert!(leftovers.is_empty());
    }

    #[test]
    fn zip_extract_selected_and_conflict_policies() {
        let tmp = TempDir::new().unwrap();
        let src = tmp.path().join("docs");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("a.txt"), b"original-a").unwrap();
        fs::write(src.join("b.txt"), b"original-b").unwrap();

        let archive = tmp.path().join("sel.zip");
        ZipEngine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src.to_string_lossy().into_owned()],
                    output_path: archive.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::Zip,
                    level: 5,
                    method: CompressionMethod::Deflate,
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
                &noop_ctx(JobKind::Create),
            )
            .unwrap();

        let out = tmp.path().join("out");
        fs::create_dir_all(out.join("docs")).unwrap();
        fs::write(out.join("docs/a.txt"), b"existing").unwrap();

        // Extract only docs/a.txt with Rename policy
        ZipEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: archive.to_string_lossy().into_owned(),
                    output_dir: out.to_string_lossy().into_owned(),
                    selected_entries: Some(vec!["docs/a.txt".into()]),
                    conflict_policy: ConflictPolicy::Rename,
                    preserve_timestamps: true,
                    limits: SecurityLimits::default(),
                    password: None,
                },
                &noop_ctx(JobKind::Extract),
            )
            .unwrap();

        assert_eq!(fs::read(out.join("docs/a.txt")).unwrap(), b"existing");
        assert_eq!(fs::read(out.join("docs/a (1).txt")).unwrap(), b"original-a");
        assert!(!out.join("docs/b.txt").exists());
    }

    #[test]
    fn zip_preview_and_atomic_edit_add_rename_delete() {
        let tmp = TempDir::new().unwrap();
        let src = tmp.path().join("bundle");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("config.json"), br#"{"name":"ArchivePeak","v":1}"#).unwrap();
        fs::write(src.join("notes.txt"), b"Initial note").unwrap();

        let archive = tmp.path().join("edit.zip");
        ZipEngine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src.to_string_lossy().into_owned()],
                    output_path: archive.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::Zip,
                    level: 5,
                    method: CompressionMethod::Deflate,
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
                &noop_ctx(JobKind::Create),
            )
            .unwrap();

        // Preview JSON
        let preview = ZipEngine
            .preview_entry(&archive, "bundle/config.json", &SecurityLimits::default(), None)
            .expect("preview json");
        assert_eq!(preview.kind, PreviewKind::Json);
        assert!(preview.text_content.unwrap().contains("\"ArchivePeak\""));

        // Add new file
        let extra = tmp.path().join("extra.md");
        fs::write(&extra, b"# Added").unwrap();
        ZipEngine
            .add_entries(&archive, &[extra.to_string_lossy().into_owned()], None)
            .expect("add entry");

        // Rename file & block traversal on rename
        assert!(matches!(
            ZipEngine.rename_entry(&archive, "extra.md", "../escape.md", None),
            Err(ArchiveError::PathTraversal(_))
        ));
        ZipEngine
            .rename_entry(&archive, "extra.md", "docs/added.md", None)
            .expect("rename entry");

        // Delete original notes.txt
        ZipEngine
            .delete_entries(&archive, &["bundle/notes.txt".into()], None)
            .expect("delete entry");

        let listed = ZipEngine
            .list(&archive, &SecurityLimits::default(), None)
            .expect("list after edits");
        let paths: Vec<_> = listed.iter().map(|e| e.path.as_str()).collect();
        assert!(paths.contains(&"bundle/config.json"));
        assert!(paths.contains(&"docs/added.md"));
        assert!(!paths.contains(&"extra.md"));
        assert!(!paths.contains(&"bundle/notes.txt"));
    }

    #[test]
    fn zip_aes256_password_roundtrip() {
        let tmp = TempDir::new().unwrap();
        let src = tmp.path().join("secret.txt");
        fs::write(&src, b"Encrypted ZIP AES-256 payload").unwrap();

        let archive = tmp.path().join("aes.zip");
        ZipEngine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src.to_string_lossy().into_owned()],
                    output_path: archive.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::Zip,
                    level: 6,
                    method: CompressionMethod::Deflate,
                    threads: 0,
                    include_patterns: vec![],
                    exclude_patterns: vec![],
                    ignore_hidden: false,
                    delete_source_after: false,
                    password: Some("ZipPass#123".into()),
                    encrypt_filenames: false,
                    solid_archive: false,
                    dictionary_size_mb: 0,
                    split_volume_bytes: 0,
                },
                &noop_ctx(JobKind::Create),
            )
            .expect("create aes zip");

        let out = tmp.path().join("ext");
        // Missing password fails
        assert!(matches!(
            ZipEngine.extract(
                &ExtractArchiveOptions {
                    archive_path: archive.to_string_lossy().into_owned(),
                    output_dir: out.to_string_lossy().into_owned(),
                    selected_entries: None,
                    conflict_policy: ConflictPolicy::Overwrite,
                    preserve_timestamps: true,
                    limits: SecurityLimits::default(),
                    password: None,
                },
                &noop_ctx(JobKind::Extract),
            ),
            Err(ArchiveError::WrongPassword)
        ));

        // Correct password succeeds
        ZipEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: archive.to_string_lossy().into_owned(),
                    output_dir: out.to_string_lossy().into_owned(),
                    selected_entries: None,
                    conflict_policy: ConflictPolicy::Overwrite,
                    preserve_timestamps: true,
                    limits: SecurityLimits::default(),
                    password: Some("ZipPass#123".into()),
                },
                &noop_ctx(JobKind::Extract),
            )
            .expect("extract aes zip");
        assert_eq!(
            fs::read(out.join("secret.txt")).unwrap(),
            b"Encrypted ZIP AES-256 payload"
        );
    }
}
