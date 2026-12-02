use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use bzip2::read::BzDecoder;
use bzip2::write::BzEncoder;
use bzip2::Compression as BzCompression;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression as GzCompression;
use lz4_flex::frame::{FrameDecoder, FrameEncoder};
use xz2::read::XzDecoder;
use xz2::write::XzEncoder;

use crate::engine::io_helpers::{
    resolve_conflict_path, stream_copy_guarded, AtomicOutputFile,
};
use crate::engine::split_volume::{split_file_into_volumes, MultiVolumeReader};
use crate::engine::{
    remove_sources_if_requested, ArchiveEntryInfo, ArchiveFormat, ArchiveFormatKind,
    CreateArchiveOptions, CreateResult, ExtractArchiveOptions, ExtractResult, TestResult,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{
    resolve_safe_destination, sanitize_entry_path, BombGuard, SecretString, SecurityLimits,
};

pub struct SingleStreamEngine {
    format: ArchiveFormatKind,
}

impl SingleStreamEngine {
    pub fn new(format: ArchiveFormatKind) -> Self {
        Self { format }
    }

    fn inner_name(archive_path: &Path) -> String {
        archive_path
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("decompressed")
            .to_string()
    }

    fn open_decoder(&self, archive_path: &Path) -> Result<(Box<dyn Read>, u64), ArchiveError> {
        let mv = MultiVolumeReader::open(archive_path)?;
        let len = mv.total_len();
        let buf = BufReader::new(mv);

        let reader: Box<dyn Read> = match self.format {
            ArchiveFormatKind::Gz => Box::new(GzDecoder::new(buf)),
            ArchiveFormatKind::Bz2 => Box::new(BzDecoder::new(buf)),
            ArchiveFormatKind::Xz => Box::new(XzDecoder::new(buf)),
            ArchiveFormatKind::Zst => Box::new(zstd::stream::read::Decoder::new(buf)?),
            ArchiveFormatKind::Lz4 => Box::new(FrameDecoder::new(buf)),
            other => return Err(ArchiveError::UnsupportedFormat(format!("{other:?}"))),
        };
        Ok((reader, len))
    }

    fn method_name(&self) -> &'static str {
        match self.format {
            ArchiveFormatKind::Gz => "GZIP",
            ArchiveFormatKind::Bz2 => "BZIP2",
            ArchiveFormatKind::Xz => "XZ",
            ArchiveFormatKind::Zst => "ZSTD",
            ArchiveFormatKind::Lz4 => "LZ4",
            _ => "RAW",
        }
    }
}

impl ArchiveFormat for SingleStreamEngine {
    fn kind(&self) -> ArchiveFormatKind {
        self.format
    }

    fn list(
        &self,
        archive_path: &Path,
        _limits: &SecurityLimits,
        _password: Option<&SecretString>,
    ) -> Result<Vec<ArchiveEntryInfo>, ArchiveError> {
        let csize = fs::metadata(archive_path)?.len();
        let name = Self::inner_name(archive_path);
        Ok(vec![ArchiveEntryInfo {
            path: name.clone(),
            name,
            is_dir: false,
            size: csize,
            compressed_size: csize,
            ratio_percent: 0.0,
            modified_timestamp: None,
            crc32: None,
            encrypted: false,
            method: self.method_name().to_string(),
        }])
    }

    fn create(
        &self,
        opts: &CreateArchiveOptions,
        ctx: &JobContext,
    ) -> Result<CreateResult, ArchiveError> {
        if opts.sources.len() != 1 {
            return Err(ArchiveError::InvalidPath(
                "Single-stream compression requires exactly one source file".into(),
            ));
        }
        let src_path = Path::new(&opts.sources[0]);
        if !src_path.is_file() {
            return Err(ArchiveError::InvalidPath(
                "Single-stream compression supports files only (use TAR.* for folders)".into(),
            ));
        }
        let total_bytes = fs::metadata(src_path)?.len();
        let mut src = File::open(src_path)?;
        let out_path = Path::new(&opts.output_path);
        let (atomic, file) = AtomicOutputFile::create(out_path)?;
        let buf = BufWriter::new(file);
        let lvl = opts.level.clamp(1, 9);
        let mut processed = 0u64;
        let label = src_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file");

        match self.format {
            ArchiveFormatKind::Gz => {
                let mut enc = GzEncoder::new(buf, GzCompression::new(lvl));
                stream_copy_guarded(&mut src, Some(&mut enc), None, ctx, &mut processed, total_bytes, label)?;
                enc.finish()?;
            }
            ArchiveFormatKind::Bz2 => {
                let mut enc = BzEncoder::new(buf, BzCompression::new(lvl));
                stream_copy_guarded(&mut src, Some(&mut enc), None, ctx, &mut processed, total_bytes, label)?;
                enc.finish()?;
            }
            ArchiveFormatKind::Xz => {
                let mut enc = XzEncoder::new(buf, lvl);
                stream_copy_guarded(&mut src, Some(&mut enc), None, ctx, &mut processed, total_bytes, label)?;
                enc.finish()?;
            }
            ArchiveFormatKind::Zst => {
                let zstd_lvl = ((lvl as i32) * 2).clamp(1, 19);
                let mut enc = zstd::stream::write::Encoder::new(buf, zstd_lvl)?;
                if opts.threads > 0 {
                    let _ = enc.multithread(opts.threads);
                }
                stream_copy_guarded(&mut src, Some(&mut enc), None, ctx, &mut processed, total_bytes, label)?;
                enc.finish()?;
            }
            ArchiveFormatKind::Lz4 => {
                let mut enc = FrameEncoder::new(buf);
                stream_copy_guarded(&mut src, Some(&mut enc), None, ctx, &mut processed, total_bytes, label)?;
                enc.finish().map_err(|e| ArchiveError::Internal(e.to_string()))?;
            }
            other => return Err(ArchiveError::UnsupportedFormat(format!("{other:?}"))),
        }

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
            entries_written: 1,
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

        let inner = Self::inner_name(archive_path);
        let clean_rel = sanitize_entry_path(&inner)?;
        let safe_target = resolve_safe_destination(dest_root, &clean_rel)?;
        let Some(final_target) = resolve_conflict_path(&safe_target, opts.conflict_policy)? else {
            return Ok(ExtractResult {
                output_dir: dest_root.to_string_lossy().into_owned(),
                entries_extracted: 0,
                bytes_written: 0,
            });
        };

        let (mut reader, csize) = self.open_decoder(archive_path)?;
        let mut guard = BombGuard::new(opts.limits.clone(), csize);
        guard.record_entry()?;

        let (atomic, mut out_file) = AtomicOutputFile::create(&final_target)?;
        let mut processed = 0u64;
        stream_copy_guarded(
            &mut reader,
            Some(&mut out_file),
            Some(&mut guard),
            ctx,
            &mut processed,
            csize,
            &inner,
        )?;
        out_file.flush()?;
        drop(out_file);
        atomic.commit()?;

        Ok(ExtractResult {
            output_dir: dest_root.to_string_lossy().into_owned(),
            entries_extracted: 1,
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
        let (mut reader, csize) = self.open_decoder(archive_path)?;
        let mut guard = BombGuard::new(limits.clone(), csize);
        guard.record_entry()?;
        let mut processed = 0u64;
        let inner = Self::inner_name(archive_path);
        stream_copy_guarded(
            &mut reader,
            Option::<&mut std::io::Sink>::None,
            Some(&mut guard),
            ctx,
            &mut processed,
            csize,
            &inner,
        )?;

        Ok(TestResult {
            archive_path: archive_path.to_string_lossy().into_owned(),
            entries_tested: 1,
            ok: true,
            total_uncompressed: processed,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::ConflictPolicy;
    use crate::jobs::JobKind;
    use std::sync::Arc;
    use tempfile::TempDir;

    #[test]
    fn single_stream_lz4_zst_gz_roundtrip() {
        for (fmt, ext) in [
            (ArchiveFormatKind::Gz, "sample.txt.gz"),
            (ArchiveFormatKind::Zst, "sample.txt.zst"),
            (ArchiveFormatKind::Lz4, "sample.txt.lz4"),
        ] {
            let tmp = TempDir::new().unwrap();
            let src = tmp.path().join("sample.txt");
            fs::write(&src, b"Single stream compression roundtrip!").unwrap();

            let archive = tmp.path().join(ext);
            let engine = SingleStreamEngine::new(fmt);
            let ctx = JobContext::standalone("s", JobKind::Create, "test", Arc::new(|_| {}));

            engine
                .create(
                    &CreateArchiveOptions {
                        sources: vec![src.to_string_lossy().into_owned()],
                        output_path: archive.to_string_lossy().into_owned(),
                        format: fmt,
                        level: 5,
                        method: crate::engine::CompressionMethod::Auto,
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
                .expect("create single stream");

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
                    },
                    &ctx,
                )
                .expect("extract single stream");

            assert_eq!(
                fs::read(out.join("sample.txt")).unwrap(),
                b"Single stream compression roundtrip!"
            );
        }
    }
}
