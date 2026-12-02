use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::Path;
use std::time::Instant;

use crc32fast::Hasher as Crc32Hasher;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tempfile::TempDir;
use ts_rs::TS;

use crate::engine::{
    engine_for_format, ArchiveFormatKind, CompressionMethod, ConflictPolicy, CreateArchiveOptions,
    ExtractArchiveOptions,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::SecurityLimits;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct ChecksumResult {
    pub file_path: String,
    #[ts(type = "number")]
    pub size_bytes: u64,
    pub blake3: String,
    pub sha256: String,
    pub crc32: String,
    pub matches_expected: Option<bool>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct BenchmarkEntry {
    pub label: String,
    pub format: ArchiveFormatKind,
    #[ts(type = "number")]
    pub input_bytes: u64,
    #[ts(type = "number")]
    pub output_bytes: u64,
    pub ratio_percent: f64,
    pub compress_mb_per_sec: f64,
    pub decompress_mb_per_sec: f64,
}

fn to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02x}", b);
    }
    s
}

/// Computes BLAKE3, SHA-256, and CRC32 in a single streaming pass over `file_path`.
pub fn compute_file_checksums(
    file_path: &Path,
    expected_hash: Option<&str>,
) -> Result<ChecksumResult, ArchiveError> {
    if !file_path.is_file() {
        return Err(ArchiveError::InvalidPath(format!(
            "File not found: {}",
            file_path.display()
        )));
    }
    let size_bytes = fs::metadata(file_path)?.len();
    let mut reader = BufReader::new(File::open(file_path)?);
    let mut buf = [0u8; 64 * 1024];

    let mut blake3_hasher = blake3::Hasher::new();
    let mut sha256_hasher = Sha256::new();
    let mut crc32_hasher = Crc32Hasher::new();

    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        blake3_hasher.update(chunk);
        sha256_hasher.update(chunk);
        crc32_hasher.update(chunk);
    }

    let blake3_hex = blake3_hasher.finalize().to_hex().to_string();
    let sha256_hex = to_hex(&sha256_hasher.finalize());
    let crc32_hex = format!("{:08x}", crc32_hasher.finalize());

    let matches_expected = expected_hash
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .map(|exp| exp == blake3_hex || exp == sha256_hex || exp == crc32_hex);

    Ok(ChecksumResult {
        file_path: file_path.to_string_lossy().into_owned(),
        size_bytes,
        blake3: blake3_hex,
        sha256: sha256_hex,
        crc32: crc32_hex,
        matches_expected,
    })
}

fn collect_top_level_children(dir: &Path) -> Result<Vec<String>, ArchiveError> {
    let mut out = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        out.push(entry.path().to_string_lossy().into_owned());
    }
    Ok(out)
}

/// Converts an archive into a new format atomically via a secure staging directory.
pub fn convert_archive(
    source_path: &Path,
    target_path: &Path,
    target_format: ArchiveFormatKind,
    level: u32,
    password: Option<String>,
    ctx: &JobContext,
) -> Result<(u64, String), ArchiveError> {
    let source_format = ArchiveFormatKind::from_path(source_path)?;
    let source_engine = engine_for_format(source_format);
    let staging = TempDir::new()?;

    let ext_res = source_engine.extract(
        &ExtractArchiveOptions {
            archive_path: source_path.to_string_lossy().into_owned(),
            output_dir: staging.path().to_string_lossy().into_owned(),
            selected_entries: None,
            conflict_policy: ConflictPolicy::Overwrite,
            preserve_timestamps: true,
            limits: SecurityLimits::default(),
            password: password.clone(),
        },
        ctx,
    )?;

    let children = collect_top_level_children(staging.path())?;
    if children.is_empty() {
        return Err(ArchiveError::InvalidPath(
            "Source archive contains no extractable entries".into(),
        ));
    }

    let target_engine = engine_for_format(target_format);
    let create_res = target_engine.create(
        &CreateArchiveOptions {
            sources: children,
            output_path: target_path.to_string_lossy().into_owned(),
            format: target_format,
            level,
            method: CompressionMethod::Auto,
            threads: 0,
            include_patterns: vec![],
            exclude_patterns: vec![],
            ignore_hidden: false,
            delete_source_after: false,
            password,
            encrypt_filenames: false,
            solid_archive: true,
            dictionary_size_mb: 0,
            split_volume_bytes: 0,
        },
        ctx,
    )?;

    Ok((ext_res.bytes_written.max(create_res.input_bytes), create_res.output_path))
}

/// Merges multiple source archives into one target archive safely.
pub fn merge_archives(
    source_archives: &[String],
    target_path: &Path,
    target_format: ArchiveFormatKind,
    level: u32,
    ctx: &JobContext,
) -> Result<(u64, String), ArchiveError> {
    if source_archives.len() < 2 {
        return Err(ArchiveError::InvalidPath(
            "Select at least 2 archives to merge".into(),
        ));
    }
    let staging = TempDir::new()?;
    let mut total_written = 0u64;

    for raw in source_archives {
        ctx.check_point()?;
        let p = Path::new(raw);
        let fmt = ArchiveFormatKind::from_path(p)?;
        let engine = engine_for_format(fmt);
        let res = engine.extract(
            &ExtractArchiveOptions {
                archive_path: raw.clone(),
                output_dir: staging.path().to_string_lossy().into_owned(),
                selected_entries: None,
                conflict_policy: ConflictPolicy::Rename,
                preserve_timestamps: true,
                limits: SecurityLimits::default(),
                password: None,
            },
            ctx,
        )?;
        total_written = total_written.saturating_add(res.bytes_written);
    }

    let children = collect_top_level_children(staging.path())?;
    if children.is_empty() {
        return Err(ArchiveError::InvalidPath("No entries found to merge".into()));
    }

    let target_engine = engine_for_format(target_format);
    let create_res = target_engine.create(
        &CreateArchiveOptions {
            sources: children,
            output_path: target_path.to_string_lossy().into_owned(),
            format: target_format,
            level,
            method: CompressionMethod::Auto,
            threads: 0,
            include_patterns: vec![],
            exclude_patterns: vec![],
            ignore_hidden: false,
            delete_source_after: false,
            password: None,
            encrypt_filenames: false,
            solid_archive: true,
            dictionary_size_mb: 0,
            split_volume_bytes: 0,
        },
        ctx,
    )?;

    Ok((total_written.max(create_res.input_bytes), create_res.output_path))
}

/// Benchmarks ZIP, 7z, TAR.ZST, TAR.GZ, and LZ4 compression & decompression on a sample file
/// (or a generated 2 MiB mixed sample when `sample_path` is omitted).
pub fn run_compression_benchmark(
    sample_path: Option<&Path>,
) -> Result<Vec<BenchmarkEntry>, ArchiveError> {
    let tmp = TempDir::new()?;
    let sample_file = match sample_path {
        Some(p) if p.is_file() => p.to_path_buf(),
        _ => {
            let synthetic = tmp.path().join("benchmark-sample.bin");
            let pattern = b"ArchivePeak benchmark sample data: JSON {\"ok\":true,\"items\":[1,2,3]} \n";
            let mut buf = Vec::with_capacity(2 * 1024 * 1024);
            let mut state: u32 = 0x9E37_79B9;
            while buf.len() < 2 * 1024 * 1024 {
                buf.extend_from_slice(pattern);
                // Mix deterministic xorshift noise so sample mimics real semi-compressible files (~45-65%)
                for _ in 0..16 {
                    state ^= state << 13;
                    state ^= state >> 17;
                    state ^= state << 5;
                    buf.extend_from_slice(&state.to_le_bytes());
                }
            }
            fs::write(&synthetic, &buf)?;
            synthetic
        }
    };

    let input_bytes = fs::metadata(&sample_file)?.len().max(1);
    let ctx = JobContext::standalone("bench", crate::jobs::JobKind::Test, "bench", std::sync::Arc::new(|_| {}));

    let candidates = [
        ("7z (LZMA2)", ArchiveFormatKind::SevenZ, "bench.7z", 5),
        ("ZIP (Deflate)", ArchiveFormatKind::Zip, "bench.zip", 6),
        ("TAR.ZST (Zstd)", ArchiveFormatKind::TarZst, "bench.tar.zst", 5),
        ("TAR.GZ (Gzip)", ArchiveFormatKind::TarGz, "bench.tar.gz", 6),
        ("LZ4 (Fast)", ArchiveFormatKind::Lz4, "bench.lz4", 1),
    ];

    let mut results = Vec::with_capacity(candidates.len());
    for (label, fmt, fname, level) in candidates {
        let out_archive = tmp.path().join(fname);
        let ext_dir = tmp.path().join(format!("ext_{fname}"));
        let engine = engine_for_format(fmt);

        let t0 = Instant::now();
        let create_res = engine.create(
            &CreateArchiveOptions {
                sources: vec![sample_file.to_string_lossy().into_owned()],
                output_path: out_archive.to_string_lossy().into_owned(),
                format: fmt,
                level,
                method: CompressionMethod::Auto,
                threads: 0,
                include_patterns: vec![],
                exclude_patterns: vec![],
                ignore_hidden: false,
                delete_source_after: false,
                password: None,
                encrypt_filenames: false,
                solid_archive: true,
                dictionary_size_mb: 0,
                split_volume_bytes: 0,
            },
            &ctx,
        )?;
        let c_secs = t0.elapsed().as_secs_f64().max(0.0005);

        let t1 = Instant::now();
        engine.extract(
            &ExtractArchiveOptions {
                archive_path: out_archive.to_string_lossy().into_owned(),
                output_dir: ext_dir.to_string_lossy().into_owned(),
                selected_entries: None,
                conflict_policy: ConflictPolicy::Overwrite,
                preserve_timestamps: false,
                limits: SecurityLimits {
                    max_entries: 100_000,
                    max_total_uncompressed_bytes: 16 * 1024 * 1024 * 1024,
                    max_compression_ratio: 10_000.0,
                },
                password: None,
            },
            &ctx,
        )?;
        let d_secs = t1.elapsed().as_secs_f64().max(0.0005);

        let mb = input_bytes as f64 / (1024.0 * 1024.0);
        let ratio = ((1.0 - (create_res.output_bytes as f64 / input_bytes as f64)) * 100.0)
            .clamp(0.0, 99.9);

        results.push(BenchmarkEntry {
            label: label.to_string(),
            format: fmt,
            input_bytes,
            output_bytes: create_res.output_bytes,
            ratio_percent: (ratio * 10.0).round() / 10.0,
            compress_mb_per_sec: ((mb / c_secs) * 10.0).round() / 10.0,
            decompress_mb_per_sec: ((mb / d_secs) * 10.0).round() / 10.0,
        });
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::JobKind;
    use std::sync::Arc;

    fn noop_ctx(kind: JobKind) -> JobContext {
        JobContext::standalone("t", kind, "test", Arc::new(|_| {}))
    }

    #[test]
    fn checksum_computes_and_compares_hashes() {
        let tmp = TempDir::new().unwrap();
        let f = tmp.path().join("sample.txt");
        fs::write(&f, b"ArchivePeak checksum test").unwrap();

        let res = compute_file_checksums(&f, None).expect("checksum");
        assert_eq!(res.blake3.len(), 64);
        assert_eq!(res.sha256.len(), 64);
        assert_eq!(res.crc32.len(), 8);
        assert_eq!(res.matches_expected, None);

        let matched = compute_file_checksums(&f, Some(&res.sha256.to_uppercase())).unwrap();
        assert_eq!(matched.matches_expected, Some(true));

        let mismatched = compute_file_checksums(&f, Some("0000deadbeef")).unwrap();
        assert_eq!(mismatched.matches_expected, Some(false));
    }

    #[test]
    fn converts_zip_to_7z_and_merges_archives() {
        let tmp = TempDir::new().unwrap();
        let a_file = tmp.path().join("alpha.txt");
        let b_file = tmp.path().join("beta.txt");
        fs::write(&a_file, b"alpha content").unwrap();
        fs::write(&b_file, b"beta content").unwrap();

        let zip_a = tmp.path().join("a.zip");
        let zip_b = tmp.path().join("b.zip");
        let ctx = noop_ctx(JobKind::Create);

        for (src, out) in [(&a_file, &zip_a), (&b_file, &zip_b)] {
            engine_for_format(ArchiveFormatKind::Zip)
                .create(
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
                )
                .unwrap();
        }

        let converted_7z = tmp.path().join("converted.7z");
        convert_archive(
            &zip_a,
            &converted_7z,
            ArchiveFormatKind::SevenZ,
            5,
            None,
            &noop_ctx(JobKind::Convert),
        )
        .expect("convert zip to 7z");
        let listed_7z = engine_for_format(ArchiveFormatKind::SevenZ)
            .list(&converted_7z, &SecurityLimits::default(), None)
            .unwrap();
        assert!(listed_7z.iter().any(|e| e.name == "alpha.txt"));

        let merged_zip = tmp.path().join("merged.zip");
        merge_archives(
            &[
                zip_a.to_string_lossy().into_owned(),
                zip_b.to_string_lossy().into_owned(),
            ],
            &merged_zip,
            ArchiveFormatKind::Zip,
            5,
            &noop_ctx(JobKind::Convert),
        )
        .expect("merge archives");
        let listed_merged = engine_for_format(ArchiveFormatKind::Zip)
            .list(&merged_zip, &SecurityLimits::default(), None)
            .unwrap();
        assert!(listed_merged.iter().any(|e| e.name == "alpha.txt"));
        assert!(listed_merged.iter().any(|e| e.name == "beta.txt"));
    }

    #[test]
    fn benchmark_returns_metrics_for_all_codecs() {
        let rows = run_compression_benchmark(None).expect("benchmark");
        assert_eq!(rows.len(), 5);
        assert!(rows.iter().all(|r| r.compress_mb_per_sec > 0.0 && r.output_bytes > 0));
    }
}
