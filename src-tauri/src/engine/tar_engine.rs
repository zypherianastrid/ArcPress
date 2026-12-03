use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use bzip2::read::BzDecoder;
use bzip2::write::BzEncoder;
use bzip2::Compression as BzCompression;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression as GzCompression;
use tar::{Archive as TarArchive, Builder as TarBuilder, EntryType};
use xz2::read::XzDecoder;
use xz2::write::XzEncoder;

use crate::engine::io_helpers::{
    collect_source_files, resolve_conflict_path, stream_copy_guarded, AtomicOutputFile,
    FastExtractFile,
};
use crate::engine::perf::{self, DirCache};
use crate::engine::split_volume::{split_file_into_volumes, MultiVolumeReader};
use crate::engine::{
    apply_mtime, apply_zone_identifier, build_entry_preview, is_image_extension,
    matches_selected, path_to_forward_slash, read_archive_zone_id, remove_sources_if_requested,
    ArchiveEntryInfo, ArchiveFormat, ArchiveFormatKind, CreateArchiveOptions, CreateResult,
    EntryPreview, ExtractArchiveOptions, ExtractResult, PreviewKind, TestResult,
    PREVIEW_IMAGE_LIMIT, PREVIEW_TEXT_LIMIT,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{
    resolve_safe_destination, sanitize_entry_path, BombGuard, SecretString, SecurityLimits,
};

pub struct TarEngine {
    format: ArchiveFormatKind,
}

impl TarEngine {
    pub fn new(format: ArchiveFormatKind) -> Self {
        Self { format }
    }

    fn open_reader(&self, archive_path: &Path) -> Result<(Box<dyn Read>, u64), ArchiveError> {
        let mv = MultiVolumeReader::open(archive_path)?;
        let len = mv.total_len();
        let buf = BufReader::with_capacity(1024 * 1024, mv);

        let reader: Box<dyn Read> = match self.format {
            ArchiveFormatKind::Tar => Box::new(buf),
            ArchiveFormatKind::TarGz => Box::new(GzDecoder::new(buf)),
            ArchiveFormatKind::TarBz2 => Box::new(BzDecoder::new(buf)),
            ArchiveFormatKind::TarXz => Box::new(XzDecoder::new(buf)),
            ArchiveFormatKind::TarZst => {
                let dec = zstd::stream::read::Decoder::new(buf)?;
                Box::new(dec)
            }
            other => {
                return Err(ArchiveError::UnsupportedFormat(format!("{other:?}")));
            }
        };

        Ok((reader, len))
    }

    fn open_writer(
        &self,
        file: File,
        level: u32,
        threads: u32,
    ) -> Result<Box<dyn Write>, ArchiveError> {
        let buf = BufWriter::with_capacity(1024 * 1024, file);
        let lvl = level.clamp(1, 9);

        let writer: Box<dyn Write> = match self.format {
            ArchiveFormatKind::Tar => Box::new(buf),
            ArchiveFormatKind::TarGz => {
                Box::new(GzEncoder::new(buf, GzCompression::new(lvl)))
            }
            ArchiveFormatKind::TarBz2 => {
                Box::new(BzEncoder::new(buf, BzCompression::new(lvl)))
            }
            ArchiveFormatKind::TarXz => Box::new(XzEncoder::new(buf, lvl)),
            ArchiveFormatKind::TarZst => {
                // [OPTIMASI-PERF] Map level 1..9 cleanly to 1..19 (level 3 -> 3 default) and always enable zstdmt when threads == 0 (Auto)
                let zstd_lvl = match lvl {
                    1 => 1,
                    2 => 2,
                    3 => 3,
                    4 => 5,
                    5 => 6,
                    6 => 9,
                    7 => 12,
                    8 => 16,
                    _ => 19,
                };
                let mut enc = zstd::stream::write::Encoder::new(buf, zstd_lvl)?;
                let eff_threads = perf::resolve_worker_threads(threads) as u32;
                if eff_threads > 1 {
                    let _ = enc.multithread(eff_threads);
                }
                Box::new(enc.auto_finish())
            }
            other => {
                return Err(ArchiveError::UnsupportedFormat(format!("{other:?}")));
            }
        };

        Ok(writer)
    }

    fn method_label(&self) -> &'static str {
        match self.format {
            ArchiveFormatKind::Tar => "TAR",
            ArchiveFormatKind::TarGz => "GZIP",
            ArchiveFormatKind::TarBz2 => "BZIP2",
            ArchiveFormatKind::TarXz => "XZ",
            ArchiveFormatKind::TarZst => "ZSTD",
            _ => "TAR",
        }
    }
}

impl ArchiveFormat for TarEngine {
    fn kind(&self) -> ArchiveFormatKind {
        self.format
    }

    fn list(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        _password: Option<&SecretString>,
    ) -> Result<Vec<ArchiveEntryInfo>, ArchiveError> {
        let (reader, compressed_len) = self.open_reader(archive_path)?;
        let mut tar = TarArchive::new(reader);
        let mut guard = BombGuard::new(limits.clone(), compressed_len);
        let mut entries = Vec::new();

        for entry_res in tar.entries()? {
            guard.record_entry()?;
            let entry = entry_res?;
            let raw_path = entry.path()?.to_string_lossy().into_owned();
            let clean = sanitize_entry_path(&raw_path)?;
            let path_str = path_to_forward_slash(&clean);
            let name = clean
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| path_str.clone());
            let size = entry.header().size().unwrap_or(0);
            guard.record_bytes(size)?;
            let mtime = entry.header().mtime().ok().map(|v| v as i64);
            let is_dir = entry.header().entry_type().is_dir();

            entries.push(ArchiveEntryInfo {
                path: path_str,
                name,
                is_dir,
                size,
                compressed_size: size,
                ratio_percent: 0.0,
                modified_timestamp: mtime,
                crc32: None,
                encrypted: false,
                method: self.method_label().to_string(),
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
        let encoder = self.open_writer(file, opts.level, opts.threads)?;
        let mut builder = TarBuilder::new(encoder);

        let mut processed = 0u64;
        let mut entries_written = 0usize;

        for item in &items {
            ctx.check_point()?;
            let rel_str = path_to_forward_slash(&item.rel_path);
            if item.is_dir {
                builder.append_dir(&item.rel_path, &item.abs_path)?;
                entries_written += 1;
                continue;
            }

            let mut src = perf::open_sequential_read(&item.abs_path)?;
            builder.append_file(&item.rel_path, &mut src)?;
            processed = processed.saturating_add(item.size);
            ctx.report_progress(processed, total_bytes, Some(&rel_str));
            entries_written += 1;
        }

        let mut encoder = builder.into_inner()?;
        encoder.flush()?;
        drop(encoder);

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
        let dest_root = Path::new(&opts.output_dir);
        fs::create_dir_all(dest_root)?;

        let (reader, compressed_len) = self.open_reader(archive_path)?;
        let mut tar = TarArchive::new(reader);
        let mut guard = BombGuard::new(opts.limits.clone(), compressed_len);
        let zone_id = if opts.preserve_zone_id {
            read_archive_zone_id(archive_path)
        } else {
            None
        };

        let mut processed = 0u64;
        let mut extracted = 0usize;
        let mut dir_cache = DirCache::default();
        let _ = dir_cache.ensure_dir(dest_root);

        for entry_res in tar.entries()? {
            ctx.check_point()?;
            guard.record_entry()?;
            let mut entry = entry_res?;

            let entry_type = entry.header().entry_type();
            let raw_path = entry.path()?.to_string_lossy().into_owned();
            let clean_rel = sanitize_entry_path(&raw_path)?;
            let rel_str = path_to_forward_slash(&clean_rel);

            if !matches_selected(&opts.selected_entries, &rel_str) {
                continue;
            }

            // [OPTIMASI-01] Block symlink/hardlink entries cleanly during extraction
            if entry_type == EntryType::Symlink || entry_type == EntryType::Link {
                return Err(ArchiveError::SymlinkBlocked(rel_str));
            }

            let safe_target = resolve_safe_destination(dest_root, &clean_rel)?;

            if entry_type.is_dir() {
                dir_cache.ensure_dir(&safe_target)?;
                extracted += 1;
                continue;
            }

            if !entry_type.is_file() {
                continue;
            }

            let Some(final_target) = resolve_conflict_path(&safe_target, opts.conflict_policy)? else {
                continue;
            };

            let mtime = entry.header().mtime().ok().map(|v| v as i64);
            let entry_size = entry.header().size().unwrap_or(0);
            let est_total = compressed_len.max(processed.saturating_add(entry_size));
            let (fast_out, mut out_file) =
                FastExtractFile::create(&final_target, entry_size, &mut dir_cache)?;
            let (written, _) = stream_copy_guarded(
                &mut entry,
                Some(&mut out_file),
                Some(&mut guard),
                ctx,
                &mut processed,
                est_total,
                &rel_str,
            )?;
            out_file.flush()?;
            fast_out.ensure_final_len(&out_file, written)?;
            drop(out_file);
            let committed = fast_out.commit()?;
            apply_zone_identifier(&committed, zone_id.as_deref());
            if opts.preserve_timestamps {
                apply_mtime(&committed, mtime);
            }
            extracted += 1;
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
        _password: Option<&SecretString>,
    ) -> Result<TestResult, ArchiveError> {
        let (reader, compressed_len) = self.open_reader(archive_path)?;
        let mut tar = TarArchive::new(reader);
        let mut guard = BombGuard::new(limits.clone(), compressed_len);

        let mut processed = 0u64;
        let mut tested = 0usize;

        for entry_res in tar.entries()? {
            ctx.check_point()?;
            guard.record_entry()?;
            let mut entry = entry_res?;
            let raw_path = entry.path()?.to_string_lossy().into_owned();
            sanitize_entry_path(&raw_path)?;

            if entry.header().entry_type().is_file() {
                let sz = entry.header().size().unwrap_or(0);
                let est_total = processed.saturating_add(sz);
                stream_copy_guarded(
                    &mut entry,
                    Option::<&mut std::io::Sink>::None,
                    Some(&mut guard),
                    ctx,
                    &mut processed,
                    est_total,
                    &raw_path,
                )?;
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
        _password: Option<&SecretString>,
    ) -> Result<EntryPreview, ArchiveError> {
        let target_clean = path_to_forward_slash(&sanitize_entry_path(entry_path)?);
        let (reader, compressed_len) = self.open_reader(archive_path)?;
        let mut tar = TarArchive::new(reader);
        let mut guard = BombGuard::new(limits.clone(), compressed_len);

        let lower = target_clean.to_lowercase();
        let is_img = is_image_extension(&lower);
        let cap = if is_img { PREVIEW_IMAGE_LIMIT } else { PREVIEW_TEXT_LIMIT };

        for entry_res in tar.entries()? {
            guard.record_entry()?;
            let mut entry = entry_res?;
            let raw_path = entry.path()?.to_string_lossy().into_owned();
            let rel = path_to_forward_slash(&sanitize_entry_path(&raw_path)?);
            if rel != target_clean || !entry.header().entry_type().is_file() {
                continue;
            }
            let sz = entry.header().size().unwrap_or(0);
            if is_img && sz > PREVIEW_IMAGE_LIMIT as u64 {
                return Ok(EntryPreview {
                    path: rel,
                    kind: PreviewKind::BinaryTooLarge,
                    mime_type: "application/octet-stream".into(),
                    text_content: None,
                    base64_data: None,
                    truncated: false,
                });
            }
            let mut buf = Vec::with_capacity((sz as usize).min(cap));
            (&mut entry).take((cap + 1) as u64).read_to_end(&mut buf)?;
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
    fn tar_formats_roundtrip_all_codecs() {
        let formats = [
            (ArchiveFormatKind::Tar, "out.tar"),
            (ArchiveFormatKind::TarGz, "out.tar.gz"),
            (ArchiveFormatKind::TarBz2, "out.tar.bz2"),
            (ArchiveFormatKind::TarXz, "out.tar.xz"),
            (ArchiveFormatKind::TarZst, "out.tar.zst"),
        ];

        for (fmt, filename) in formats {
            let tmp = TempDir::new().unwrap();
            let src = tmp.path().join("payload");
            fs::create_dir_all(&src).unwrap();
            fs::write(src.join("notes.txt"), b"ArchivePeak TAR codec check").unwrap();

            let archive = tmp.path().join(filename);
            let engine = TarEngine::new(fmt);
            engine
                .create(
                    &CreateArchiveOptions {
                        sources: vec![src.to_string_lossy().into_owned()],
                        output_path: archive.to_string_lossy().into_owned(),
                        format: fmt,
                        level: 5,
                        method: crate::engine::CompressionMethod::Auto,
                        threads: 2,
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
                .expect("create tar variant");

            let entries = engine.list(&archive, &SecurityLimits::default(), None).unwrap();
            assert!(entries.iter().any(|e| e.path.ends_with("notes.txt")));

            let test = engine
                .test_integrity(&archive, &SecurityLimits::default(), &noop_ctx(JobKind::Test), None)
                .unwrap();
            assert!(test.ok);

            let out = tmp.path().join("ext");
            engine
                .extract(
                    &ExtractArchiveOptions {
                        archive_path: archive.to_string_lossy().into_owned(),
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
                .expect("extract tar variant");

            assert_eq!(
                fs::read(out.join("payload/notes.txt")).unwrap(),
                b"ArchivePeak TAR codec check"
            );
        }
    }
}
