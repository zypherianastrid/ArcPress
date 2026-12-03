use std::fs::{self, File};
use std::io::{BufReader, Read, Write};
use std::path::Path;

use sevenz_rust2::encoder_options::{AesEncoderOptions, Lzma2Options};
use sevenz_rust2::{
    ArchiveEntry as SevenZArchiveEntry, ArchiveReader as SevenZReader,
    ArchiveWriter as SevenZWriter, EncoderConfiguration as SevenZMethodConfiguration,
    EncoderMethod as SevenZMethod, EntryDecision, Error as SevenZError, Password,
};

use crate::engine::io_helpers::{
    collect_source_files, resolve_conflict_path, stream_copy_guarded, AtomicOutputFile,
    FastExtractFile,
};
use crate::engine::perf::{self, DirCache};
use crate::engine::split_volume::{is_split_volume_path, split_file_into_volumes, MultiVolumeReader};
use crate::engine::{
    apply_mtime, apply_zone_identifier, build_entry_preview, is_image_extension,
    matches_selected, path_to_forward_slash, read_archive_zone_id, remove_sources_if_requested,
    resolve_smart_extract_root, ArchiveEntryInfo, ArchiveFormat, ArchiveFormatKind,
    CreateArchiveOptions, CreateResult, EntryPreview, ExtractArchiveOptions, ExtractResult,
    PreviewKind, TestResult, PREVIEW_IMAGE_LIMIT, PREVIEW_TEXT_LIMIT,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{
    resolve_safe_destination, sanitize_entry_path, BombGuard, SecretString, SecurityLimits,
};

pub struct SevenzEngine;

fn to_sevenz_password(secret: Option<&SecretString>) -> Password {
    match secret {
        Some(s) if !s.is_empty() => Password::from(s.expose()),
        _ => Password::empty(),
    }
}

fn map_sevenz_err(err: SevenZError) -> ArchiveError {
    match err {
        SevenZError::PasswordRequired | SevenZError::MaybeBadPassword(_) => {
            ArchiveError::WrongPassword
        }
        SevenZError::BadTerminatedStreamsInfo(_) | SevenZError::UnsupportedCompressionMethod(_) => {
            ArchiveError::IntegrityFailed(err.to_string())
        }
        SevenZError::Io(io_err, _) => ArchiveError::Io(io_err),
        other => {
            let msg = other.to_string();
            if msg.to_lowercase().contains("password") {
                ArchiveError::WrongPassword
            } else {
                ArchiveError::IntegrityFailed(msg)
            }
        }
    }
}

fn build_lzma2_options(level: u32, dictionary_size_mb: u32) -> Lzma2Options {
    let mut opts = Lzma2Options::from_level(level.clamp(0, 9));
    if dictionary_size_mb > 0 {
        let bytes = dictionary_size_mb
            .saturating_mul(1024 * 1024)
            .clamp(64 * 1024, 128 * 1024 * 1024);
        opts.set_dictionary_size(bytes);
    }
    opts
}

fn configure_writer(
    writer: &mut SevenZWriter<std::io::BufWriter<File>>,
    level: u32,
    dictionary_size_mb: u32,
    password: Option<&SecretString>,
    encrypt_filenames: bool,
) {
    let mut methods: Vec<SevenZMethodConfiguration> = Vec::new();
    if let Some(pw) = password {
        if !pw.is_empty() {
            methods.push(AesEncoderOptions::new(Password::from(pw.expose())).into());
            writer.set_encrypt_header(encrypt_filenames);
        }
    }
    methods.push(build_lzma2_options(level, dictionary_size_mb).into());
    writer.set_content_methods(methods);
}

impl ArchiveFormat for SevenzEngine {
    fn kind(&self) -> ArchiveFormatKind {
        ArchiveFormatKind::SevenZ
    }

    fn list(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        password: Option<&SecretString>,
    ) -> Result<Vec<ArchiveEntryInfo>, ArchiveError> {
        let reader_stream = MultiVolumeReader::open(archive_path)?;
        let total_len = reader_stream.total_len();
        let pw = to_sevenz_password(password);
        let reader = SevenZReader::new(reader_stream, pw).map_err(map_sevenz_err)?;

        let mut guard = BombGuard::new(limits.clone(), total_len);
        let arch = reader.archive();
        let has_aes = password.is_some()
            || arch.blocks.iter().any(|block| {
                block
                    .coders
                    .iter()
                    .any(|c| c.encoder_method_id() == SevenZMethod::ID_AES256_SHA256)
            });

        let mut entries = Vec::with_capacity(arch.files.len());
        for entry in &arch.files {
            if entry.is_anti_item {
                continue;
            }
            guard.record_entry()?;
            let clean = sanitize_entry_path(&entry.name)?;
            let path_str = path_to_forward_slash(&clean);
            let name = clean
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| path_str.clone());

            let size = entry.size;
            let csize = entry.compressed_size;
            guard.record_bytes(size)?;
            let ratio_percent = if size > 0 && csize > 0 {
                ((1.0 - (csize as f64 / size as f64)) * 100.0).clamp(0.0, 99.9)
            } else {
                0.0
            };

            let mtime = if entry.has_last_modified_date {
                let raw: u64 = entry.last_modified_date.into();
                let secs = (raw / 10_000_000) as i64 - 11_644_473_600;
                Some(secs)
            } else {
                None
            };

            entries.push(ArchiveEntryInfo {
                path: path_str,
                name,
                is_dir: entry.is_directory,
                size,
                compressed_size: csize,
                ratio_percent: (ratio_percent * 10.0).round() / 10.0,
                modified_timestamp: mtime,
                crc32: if entry.has_crc {
                    Some(entry.crc as u32)
                } else {
                    None
                },
                encrypted: has_aes,
                method: "LZMA2".to_string(),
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
        let mut writer = SevenZWriter::new(std::io::BufWriter::with_capacity(1024 * 1024, file))
            .map_err(|e| ArchiveError::Internal(e.to_string()))?;

        let pw_secret = opts
            .password
            .as_ref()
            .filter(|s| !s.is_empty())
            .map(|s| SecretString::new(s.clone()));
        configure_writer(
            &mut writer,
            opts.level,
            opts.dictionary_size_mb,
            pw_secret.as_ref(),
            opts.encrypt_filenames,
        );

        let mut processed = 0u64;
        let mut entries_written = 0usize;

        for item in &items {
            ctx.check_point()?;
            let entry_name = path_to_forward_slash(&item.rel_path);
            let mut sz_entry = SevenZArchiveEntry::from_path(&item.abs_path, entry_name.clone());
            if item.is_dir {
                sz_entry.is_directory = true;
                sz_entry.has_stream = false;
                writer
                    .push_archive_entry::<File>(sz_entry, None)
                    .map_err(|e| ArchiveError::Internal(e.to_string()))?;
            } else {
                let f = BufReader::with_capacity(
                    1024 * 1024,
                    perf::open_sequential_read(&item.abs_path)?,
                );
                writer
                    .push_archive_entry(sz_entry, Some(f))
                    .map_err(|e| ArchiveError::Internal(e.to_string()))?;
                processed = processed.saturating_add(item.size);
                ctx.report_progress(processed, total_bytes, Some(&entry_name));
            }
            entries_written += 1;
        }

        writer
            .finish()
            .map_err(|e| ArchiveError::Internal(e.to_string()))?;

        let committed = atomic.commit()?;
        let final_path = if opts.split_volume_bytes > 0 {
            let parts = split_file_into_volumes(&committed, opts.split_volume_bytes)?;
            parts.into_iter().next().unwrap_or(committed)
        } else {
            committed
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
        let base_dest = Path::new(&opts.output_dir);
        fs::create_dir_all(base_dest)?;

        let zone_id = if opts.preserve_zone_id {
            read_archive_zone_id(archive_path)
        } else {
            None
        };
        let reader_stream = MultiVolumeReader::open(archive_path)?;
        let total_len = reader_stream.total_len();
        let pw_secret = opts
            .password
            .as_ref()
            .filter(|s| !s.is_empty())
            .map(|s| SecretString::new(s.clone()));
        let pw = to_sevenz_password(pw_secret.as_ref());

        let mut reader = SevenZReader::new(reader_stream, pw).map_err(map_sevenz_err)?;
        let raw_paths: Vec<String> = reader
            .archive()
            .files
            .iter()
            .filter(|f| !f.is_anti_item)
            .map(|f| f.name.clone())
            .collect();
        // [OPTIMASI-NANAZIP] Smart Extraction (-sps) & Eliminate Duplicate Root Folder
        let (dest_root_owned, strip_root) = resolve_smart_extract_root(
            archive_path,
            base_dest,
            &raw_paths,
            opts.smart_extract,
            opts.eliminate_dup_root,
        );
        fs::create_dir_all(&dest_root_owned)?;
        let dest_root = dest_root_owned.as_path();

        let total_declared: u64 = reader
            .archive()
            .files
            .iter()
            .map(|f| f.size)
            .fold(0u64, u64::saturating_add);

        let mut guard = BombGuard::new(opts.limits.clone(), total_len);
        let mut processed = 0u64;
        let mut extracted = 0usize;
        let selected = opts.selected_entries.clone();
        let conflict_policy = opts.conflict_policy;
        let preserve_ts = opts.preserve_timestamps;

        let mut dir_cache = DirCache::default();
        let _ = dir_cache.ensure_dir(dest_root);
        let mut inner_err: Option<ArchiveError> = None;

        let res = reader.for_each_entries_with_decision(|entry, stream| {
            if let Err(e) = ctx.check_point() {
                inner_err = Some(e);
                return Ok(EntryDecision::Stop);
            }
            if let Err(e) = guard.record_entry() {
                inner_err = Some(e);
                return Ok(EntryDecision::Stop);
            }
            if entry.is_anti_item {
                return Ok(EntryDecision::Continue);
            }

            let clean_rel = match sanitize_entry_path(&entry.name) {
                Ok(p) => p,
                Err(e) => {
                    inner_err = Some(e);
                    return Ok(EntryDecision::Stop);
                }
            };
            let rel_str = path_to_forward_slash(&clean_rel);

            if !matches_selected(&selected, &rel_str) {
                return Ok(EntryDecision::Continue);
            }

            let adjusted_rel = if let Some(ref prefix) = strip_root {
                if let Some(stripped) = rel_str.strip_prefix(prefix) {
                    if stripped.is_empty() {
                        return Ok(EntryDecision::Continue);
                    }
                    match sanitize_entry_path(stripped) {
                        Ok(p) => p,
                        Err(e) => {
                            inner_err = Some(e);
                            return Ok(EntryDecision::Stop);
                        }
                    }
                } else {
                    clean_rel.clone()
                }
            } else {
                clean_rel.clone()
            };

            let safe_target = match resolve_safe_destination(dest_root, &adjusted_rel) {
                Ok(p) => p,
                Err(e) => {
                    inner_err = Some(e);
                    return Ok(EntryDecision::Stop);
                }
            };

            if entry.is_directory {
                if let Err(e) = dir_cache.ensure_dir(&safe_target) {
                    inner_err = Some(e);
                    return Ok(EntryDecision::Stop);
                }
                extracted += 1;
                return Ok(EntryDecision::Continue);
            }

            let final_target = match resolve_conflict_path(&safe_target, conflict_policy) {
                Ok(Some(p)) => p,
                Ok(None) => return Ok(EntryDecision::Continue),
                Err(e) => {
                    inner_err = Some(e);
                    return Ok(EntryDecision::Stop);
                }
            };

            let (fast_out, mut out_file) =
                match FastExtractFile::create(&final_target, entry.size, &mut dir_cache) {
                    Ok(pair) => pair,
                    Err(e) => {
                        inner_err = Some(e);
                        return Ok(EntryDecision::Stop);
                    }
                };

            let mut reader_wrap = stream;
            let written = match stream_copy_guarded(
                &mut reader_wrap,
                Some(&mut out_file),
                Some(&mut guard),
                ctx,
                &mut processed,
                total_declared,
                &rel_str,
            ) {
                Ok((w, _)) => w,
                Err(e) => {
                    inner_err = Some(e);
                    return Ok(EntryDecision::Stop);
                }
            };
            if let Err(e) = out_file
                .flush()
                .and_then(|_| fast_out.ensure_final_len(&out_file, written))
            {
                inner_err = Some(ArchiveError::Io(e));
                return Ok(EntryDecision::Stop);
            }
            drop(out_file);

            match fast_out.commit() {
                Ok(committed) => {
                    apply_zone_identifier(&committed, zone_id.as_deref());
                    if preserve_ts && entry.has_last_modified_date {
                        let raw: u64 = entry.last_modified_date.into();
                        let secs = (raw / 10_000_000) as i64 - 11_644_473_600;
                        apply_mtime(&committed, Some(secs));
                    }
                    extracted += 1;
                    Ok(EntryDecision::Continue)
                }
                Err(e) => {
                    inner_err = Some(e);
                    Ok(EntryDecision::Stop)
                }
            }
        });

        if let Some(err) = inner_err {
            return Err(err);
        }
        res.map_err(map_sevenz_err)?;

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
        let reader_stream = MultiVolumeReader::open(archive_path)?;
        let total_len = reader_stream.total_len();
        let pw = to_sevenz_password(password);
        let mut reader = SevenZReader::new(reader_stream, pw).map_err(map_sevenz_err)?;

        let total_declared: u64 = reader
            .archive()
            .files
            .iter()
            .map(|f| f.size)
            .fold(0u64, u64::saturating_add);

        let mut guard = BombGuard::new(limits.clone(), total_len);
        let mut processed = 0u64;
        let mut tested = 0usize;
        let mut inner_err: Option<ArchiveError> = None;

        let res = reader.for_each_entries_with_decision(|entry, stream| {
            if let Err(e) = ctx.check_point() {
                inner_err = Some(e);
                return Ok(EntryDecision::Stop);
            }
            if let Err(e) = guard.record_entry() {
                inner_err = Some(e);
                return Ok(EntryDecision::Stop);
            }
            if let Err(e) = sanitize_entry_path(&entry.name) {
                inner_err = Some(e);
                return Ok(EntryDecision::Stop);
            }
            if !entry.is_directory {
                let mut r = stream;
                if let Err(e) = stream_copy_guarded(
                    &mut r,
                    Option::<&mut std::io::Sink>::None,
                    Some(&mut guard),
                    ctx,
                    &mut processed,
                    total_declared,
                    &entry.name,
                ) {
                    inner_err = Some(e);
                    return Ok(EntryDecision::Stop);
                }
            }
            tested += 1;
            Ok(EntryDecision::Continue)
        });

        if let Some(err) = inner_err {
            return Err(err);
        }
        res.map_err(map_sevenz_err)?;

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
        let reader_stream = MultiVolumeReader::open(archive_path)?;
        let total_len = reader_stream.total_len();
        let pw = to_sevenz_password(password);
        let mut reader = SevenZReader::new(reader_stream, pw).map_err(map_sevenz_err)?;

        let lower = target_clean.to_lowercase();
        let is_img = is_image_extension(&lower);
        let cap = if is_img { PREVIEW_IMAGE_LIMIT } else { PREVIEW_TEXT_LIMIT };

        let mut guard = BombGuard::new(limits.clone(), total_len);
        let mut result: Option<EntryPreview> = None;
        let mut inner_err: Option<ArchiveError> = None;

        let res = reader.for_each_entries_with_decision(|entry, stream| {
            if let Err(e) = guard.record_entry() {
                inner_err = Some(e);
                return Ok(EntryDecision::Stop);
            }
            let rel = match sanitize_entry_path(&entry.name) {
                Ok(p) => path_to_forward_slash(&p),
                Err(e) => {
                    inner_err = Some(e);
                    return Ok(EntryDecision::Stop);
                }
            };
            if rel != target_clean || entry.is_directory {
                return Ok(EntryDecision::Continue);
            }
            if is_img && entry.size > PREVIEW_IMAGE_LIMIT as u64 {
                result = Some(EntryPreview {
                    path: rel,
                    kind: PreviewKind::BinaryTooLarge,
                    mime_type: "application/octet-stream".into(),
                    text_content: None,
                    base64_data: None,
                    truncated: false,
                });
                return Ok(EntryDecision::Stop);
            }

            let mut buf = Vec::with_capacity((entry.size as usize).min(cap));
            let mut limited = stream.take((cap + 1) as u64);
            if let Err(e) = limited.read_to_end(&mut buf) {
                inner_err = Some(ArchiveError::Io(e));
                return Ok(EntryDecision::Stop);
            }
            let truncated = buf.len() > cap;
            if truncated {
                buf.truncate(cap);
            }
            if let Err(e) = guard.record_bytes(buf.len() as u64) {
                inner_err = Some(e);
                return Ok(EntryDecision::Stop);
            }
            result = Some(build_entry_preview(&rel, &buf, truncated));
            Ok(EntryDecision::Stop)
        });

        if let Some(err) = inner_err {
            return Err(err);
        }
        res.map_err(map_sevenz_err)?;

        result.ok_or_else(|| ArchiveError::InvalidPath(format!("Entry not found: {entry_path}")))
    }

    fn add_entries(
        &self,
        archive_path: &Path,
        sources: &[String],
        password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        if is_split_volume_path(archive_path) {
            return Err(ArchiveError::UnsupportedFormat(
                "Editing split multi-volume archives is not supported".into(),
            ));
        }
        rewrite_sevenz_archive(archive_path, password, |writer, reader| {
            let (items, _) = collect_source_files(sources, &[], &[], false)?;
            let incoming_names: std::collections::HashSet<String> = items
                .iter()
                .map(|i| path_to_forward_slash(&i.rel_path))
                .collect();

            reader
                .for_each_entries(|entry, stream| {
                    let clean = path_to_forward_slash(
                        &sanitize_entry_path(&entry.name)
                            .map_err(|e| SevenZError::Other(e.to_string().into()))?,
                    );
                    if incoming_names.contains(&clean) {
                        return Ok(true);
                    }
                    let mut cloned = entry.clone();
                    cloned.name = clean;
                    if cloned.is_directory {
                        writer.push_archive_entry::<File>(cloned, None)?;
                    } else {
                        writer.push_archive_entry(cloned, Some(stream))?;
                    }
                    Ok(true)
                })
                .map_err(map_sevenz_err)?;

            for item in &items {
                let entry_name = path_to_forward_slash(&item.rel_path);
                let mut sz_entry = SevenZArchiveEntry::from_path(&item.abs_path, entry_name);
                if item.is_dir {
                    sz_entry.is_directory = true;
                    sz_entry.has_stream = false;
                    writer
                        .push_archive_entry::<File>(sz_entry, None)
                        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
                } else {
                    let f = BufReader::new(File::open(&item.abs_path)?);
                    writer
                        .push_archive_entry(sz_entry, Some(f))
                        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
                }
            }
            Ok(())
        })
    }

    fn rename_entry(
        &self,
        archive_path: &Path,
        old_path: &str,
        new_path: &str,
        password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        if is_split_volume_path(archive_path) {
            return Err(ArchiveError::UnsupportedFormat(
                "Editing split multi-volume archives is not supported".into(),
            ));
        }
        let old_clean = path_to_forward_slash(&sanitize_entry_path(old_path)?);
        let new_clean = path_to_forward_slash(&sanitize_entry_path(new_path)?);
        let mut found = false;

        rewrite_sevenz_archive(archive_path, password, |writer, reader| {
            reader
                .for_each_entries(|entry, stream| {
                    let cur = path_to_forward_slash(
                        &sanitize_entry_path(&entry.name)
                            .map_err(|e| SevenZError::Other(e.to_string().into()))?,
                    );
                    let mut updated = entry.clone();
                    if cur == old_clean {
                        found = true;
                        updated.name = new_clean.clone();
                    } else if cur.starts_with(&format!("{old_clean}/")) {
                        found = true;
                        updated.name = format!("{new_clean}{}", &cur[old_clean.len()..]);
                    } else {
                        updated.name = cur;
                    }
                    if updated.is_directory {
                        writer.push_archive_entry::<File>(updated, None)?;
                    } else {
                        writer.push_archive_entry(updated, Some(stream))?;
                    }
                    Ok(true)
                })
                .map_err(map_sevenz_err)?;
            if !found {
                return Err(ArchiveError::InvalidPath(format!(
                    "Entry not found: {old_clean}"
                )));
            }
            Ok(())
        })
    }

    fn delete_entries(
        &self,
        archive_path: &Path,
        entry_paths: &[String],
        password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        if is_split_volume_path(archive_path) {
            return Err(ArchiveError::UnsupportedFormat(
                "Editing split multi-volume archives is not supported".into(),
            ));
        }
        let mut targets = Vec::with_capacity(entry_paths.len());
        for p in entry_paths {
            targets.push(path_to_forward_slash(&sanitize_entry_path(p)?));
        }

        rewrite_sevenz_archive(archive_path, password, |writer, reader| {
            reader
                .for_each_entries(|entry, stream| {
                    let cur = path_to_forward_slash(
                        &sanitize_entry_path(&entry.name)
                            .map_err(|e| SevenZError::Other(e.to_string().into()))?,
                    );
                    let drop_it = targets
                        .iter()
                        .any(|t| cur == *t || cur.starts_with(&format!("{t}/")));
                    if drop_it {
                        return Ok(true);
                    }
                    let mut kept = entry.clone();
                    kept.name = cur;
                    if kept.is_directory {
                        writer.push_archive_entry::<File>(kept, None)?;
                    } else {
                        writer.push_archive_entry(kept, Some(stream))?;
                    }
                    Ok(true)
                })
                .map_err(map_sevenz_err)?;
            Ok(())
        })
    }
}

fn rewrite_sevenz_archive<F>(
    archive_path: &Path,
    password: Option<&SecretString>,
    op: F,
) -> Result<(), ArchiveError>
where
    F: FnOnce(
        &mut SevenZWriter<std::io::BufWriter<File>>,
        &mut SevenZReader<MultiVolumeReader>,
    ) -> Result<(), ArchiveError>,
{
    let reader_stream = MultiVolumeReader::open(archive_path)?;
    let pw = to_sevenz_password(password);
    let mut reader = SevenZReader::new(reader_stream, pw).map_err(map_sevenz_err)?;

    let (atomic, out_file) = AtomicOutputFile::create(archive_path)?;
    let mut writer = SevenZWriter::new(std::io::BufWriter::new(out_file))
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    configure_writer(&mut writer, 5, 0, password, password.is_some());

    op(&mut writer, &mut reader)?;
    writer
        .finish()
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    drop(reader);
    atomic.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::{CompressionMethod, ConflictPolicy};
    use crate::jobs::JobKind;
    use std::sync::Arc;
    use tempfile::TempDir;

    fn noop_ctx(kind: JobKind) -> JobContext {
        JobContext::standalone("t", kind, "test", Arc::new(|_| {}))
    }

    #[test]
    fn sevenz_encrypted_filename_split_roundtrip_and_edit() {
        let tmp = TempDir::new().unwrap();
        let src = tmp.path().join("project");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("secret.json"), br#"{"key":"value"}"#).unwrap();
        fs::write(src.join("readme.txt"), vec![b'A'; 4096]).unwrap();

        let archive = tmp.path().join("vault.7z");
        let pw = SecretString::new("TopSecret#99".into());

        SevenzEngine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src.to_string_lossy().into_owned()],
                    output_path: archive.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::SevenZ,
                    level: 5,
                    method: CompressionMethod::Lzma,
                    threads: 0,
                    include_patterns: vec![],
                    exclude_patterns: vec![],
                    ignore_hidden: false,
                    delete_source_after: false,
                    password: Some(pw.expose().to_string()),
                    encrypt_filenames: true,
                    solid_archive: true,
                    dictionary_size_mb: 4,
                    split_volume_bytes: 0,
                },
                &noop_ctx(JobKind::Create),
            )
            .expect("create encrypted 7z");

        // Wrong password fails
        let wrong_pw = SecretString::new("Wrong".into());
        assert!(matches!(
            SevenzEngine.list(&archive, &SecurityLimits::default(), Some(&wrong_pw)),
            Err(ArchiveError::WrongPassword)
        ));

        // Correct password lists & previews
        let entries = SevenzEngine
            .list(&archive, &SecurityLimits::default(), Some(&pw))
            .expect("list 7z");
        assert!(entries.iter().any(|e| e.path == "project/secret.json"));
        let prev = SevenzEngine
            .preview_entry(&archive, "project/secret.json", &SecurityLimits::default(), Some(&pw))
            .expect("preview 7z");
        assert_eq!(prev.kind, PreviewKind::Json);

        // Atomic rename & delete inside 7z
        SevenzEngine
            .rename_entry(&archive, "project/readme.txt", "project/renamed.txt", Some(&pw))
            .expect("rename 7z");
        SevenzEngine
            .delete_entries(&archive, &["project/secret.json".into()], Some(&pw))
            .expect("delete 7z");

        let out = tmp.path().join("ext");
        SevenzEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: archive.to_string_lossy().into_owned(),
                    output_dir: out.to_string_lossy().into_owned(),
                    selected_entries: None,
                    conflict_policy: ConflictPolicy::Overwrite,
                    preserve_timestamps: true,
                    limits: SecurityLimits::default(),
                    password: Some(pw.expose().to_string()),
                    ..ExtractArchiveOptions::default()
                },
                &noop_ctx(JobKind::Extract),
            )
            .expect("extract 7z");
        assert!(out.join("project/renamed.txt").exists());
        assert!(!out.join("project/secret.json").exists());
    }

    #[test]
    fn sevenz_split_volume_create_and_extract() {
        let tmp = TempDir::new().unwrap();
        let src = tmp.path().join("data.txt");
        let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
        let payload: Vec<u8> = (0..24000)
            .map(|_| {
                state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                (state >> 32) as u8
            })
            .collect();
        fs::write(&src, &payload).unwrap();

        let archive = tmp.path().join("multi.7z");
        let res = SevenzEngine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src.to_string_lossy().into_owned()],
                    output_path: archive.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::SevenZ,
                    level: 0,
                    method: CompressionMethod::Store,
                    threads: 0,
                    include_patterns: vec![],
                    exclude_patterns: vec![],
                    ignore_hidden: false,
                    delete_source_after: false,
                    password: None,
                    encrypt_filenames: false,
                    solid_archive: true,
                    dictionary_size_mb: 0,
                    split_volume_bytes: 4096,
                },
                &noop_ctx(JobKind::Create),
            )
            .expect("create split 7z");

        assert!(res.output_path.ends_with(".001"));
        assert!(tmp.path().join("multi.7z.002").exists());

        let first_part = Path::new(&res.output_path);
        let listed = SevenzEngine
            .list(first_part, &SecurityLimits::default(), None)
            .expect("list split 7z");
        assert_eq!(listed.len(), 1);

        let out = tmp.path().join("ext_split");
        SevenzEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: res.output_path,
                    output_dir: out.to_string_lossy().into_owned(),
                    selected_entries: None,
                    conflict_policy: ConflictPolicy::Overwrite,
                    preserve_timestamps: true,
                    limits: SecurityLimits::default(),
                    password: None,
                    ..ExtractArchiveOptions::default()
                },
                &noop_ctx(JobKind::Extract),
            )
            .expect("extract split 7z");
        assert_eq!(fs::read(out.join("data.txt")).unwrap(), payload);
    }

    #[test]
    fn extracts_real_wsa_arm64_7z_when_present() {
        let wsa_path = Path::new(
            r"C:\Users\Administrator\Downloads\Compressed\WSA_2407.40000.4.0_x64_Release-Nightly-with-magisk-30.6.30600.-stable-GApps-13.0.7z",
        );
        if !wsa_path.exists() {
            return;
        }
        let entries = SevenzEngine
            .list(wsa_path, &SecurityLimits::default(), None)
            .expect("list WSA 7z");
        assert!(entries.len() >= 300, "Expected >=300 entries, got {}", entries.len());

        // Verify all solid blocks (including Block 1 ARM64 0x0A) decode cleanly
        let mv = MultiVolumeReader::open(wsa_path).expect("open WSA 7z");
        let r = SevenZReader::new(mv, Password::empty()).expect("reader");
        let folder_count = r.archive().blocks.len();
        assert!(folder_count >= 2);
        let mut mv1 = MultiVolumeReader::open(wsa_path).expect("reopen WSA 7z");
        let empty_pw = Password::empty();
        let blk1 = sevenz_rust2::BlockDecoder::new(1, 1, r.archive(), &empty_pw, &mut mv1);
        blk1.for_each_entries(&mut |_entry, stream| {
            std::io::copy(stream, &mut std::io::sink())?;
            Ok(true)
        })
        .expect("decode ARM64 block 1");

        let tmp = TempDir::new().unwrap();
        let res = SevenzEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: wsa_path.to_string_lossy().into_owned(),
                    output_dir: tmp.path().to_string_lossy().into_owned(),
                    selected_entries: None,
                    conflict_policy: ConflictPolicy::Overwrite,
                    preserve_timestamps: true,
                    limits: SecurityLimits::default(),
                    password: None,
                    smart_extract: false,
                    eliminate_dup_root: true,
                    preserve_zone_id: false,
                },
                &noop_ctx(JobKind::Extract),
            )
            .expect("extract WSA 7z");
        assert!(res.entries_extracted >= 300);
        assert!(tmp.path().join("WSA_2407.40000.4.0_x64/AppxManifest.xml").exists());
    }
}
