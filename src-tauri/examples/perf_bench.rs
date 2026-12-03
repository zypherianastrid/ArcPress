//! Reproducible baseline & post-optimization benchmark harness for ArchivePeak engines.
//! Run with: `cargo run --release --example perf_bench --offline`

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use archivepeak_lib::engine::{
    engine_for_format, tools::compute_file_checksums, ArchiveFormatKind, CompressionMethod,
    ConflictPolicy, CreateArchiveOptions, ExtractArchiveOptions,
};
use archivepeak_lib::jobs::{JobContext, JobKind};
use archivepeak_lib::security::SecurityLimits;
use tempfile::TempDir;

fn mb_per_sec(bytes: u64, secs: f64) -> f64 {
    if secs <= 0.0 {
        return 0.0;
    }
    (bytes as f64 / (1024.0 * 1024.0)) / secs
}

fn generate_compressible_file(path: &Path, total_bytes: usize) {
    // Realistic semi-compressible mixed text + identifiers (~3x-5x ratio, avoiding >100x synthetic triggers)
    let mut f = File::create(path).unwrap();
    let mut state = 0x1234_5678_9ABC_DEF0u64;
    let mut buf = Vec::with_capacity(64 * 1024);
    let mut written = 0usize;
    let mut seq = 0u64;
    while written < total_bytes {
        buf.clear();
        while buf.len() < 64 * 1024 {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            seq += 1;
            let row = format!(
                "{{\"seq\":{seq},\"service\":\"archivepeak\",\"hash\":\"{:016x}\",\"msg\":\"structured log entry repeated payload {}\"}}\n",
                state,
                seq % 64
            );
            buf.extend_from_slice(row.as_bytes());
        }
        let take = (total_bytes - written).min(buf.len());
        f.write_all(&buf[..take]).unwrap();
        written += take;
    }
}

fn generate_incompressible_file(path: &Path, total_bytes: usize) {
    // Deterministic fast Xorshift64 pseudo-random high-entropy payload
    let mut f = File::create(path).unwrap();
    let mut state = 0x9E37_79B9_7F4A_7C15u64;
    let mut buf = vec![0u8; 64 * 1024];
    let mut written = 0usize;
    while written < total_bytes {
        for word in buf.chunks_exact_mut(8) {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            word.copy_from_slice(&state.to_le_bytes());
        }
        let take = (total_bytes - written).min(buf.len());
        f.write_all(&buf[..take]).unwrap();
        written += take;
    }
}

fn noop_ctx(kind: JobKind) -> JobContext {
    JobContext::standalone("bench", kind, "bench", Arc::new(|_| {}))
}

fn create_opts(sources: Vec<String>, out: &Path, format: ArchiveFormatKind, method: CompressionMethod, level: u32) -> CreateArchiveOptions {
    CreateArchiveOptions {
        sources,
        output_path: out.to_string_lossy().into_owned(),
        format,
        level,
        method,
        threads: 0, // Auto
        include_patterns: vec![],
        exclude_patterns: vec![],
        ignore_hidden: false,
        delete_source_after: false,
        password: None,
        encrypt_filenames: false,
        solid_archive: true,
        dictionary_size_mb: 0,
        split_volume_bytes: 0,
    }
}

fn extract_opts(archive: &Path, out_dir: &Path) -> ExtractArchiveOptions {
    ExtractArchiveOptions {
        archive_path: archive.to_string_lossy().into_owned(),
        output_dir: out_dir.to_string_lossy().into_owned(),
        selected_entries: None,
        conflict_policy: ConflictPolicy::Overwrite,
        preserve_timestamps: true,
        limits: SecurityLimits::default(),
        password: None,
        smart_extract: false,
        eliminate_dup_root: false,
        preserve_zone_id: false,
    }
}

fn main() {
    let tmp = TempDir::new().unwrap();
    let root = tmp.path();

    let comp_32m = root.join("comp_32m.json");
    let comp_16m = root.join("comp_16m.json");
    let rand_16m = root.join("video_sim.mp4"); // simulated pre-compressed / high-entropy file
    let rand_raw_16m = root.join("random_data.bin"); // unknown ext but high entropy

    generate_compressible_file(&comp_32m, 32 * 1024 * 1024);
    generate_compressible_file(&comp_16m, 16 * 1024 * 1024);
    generate_incompressible_file(&rand_16m, 16 * 1024 * 1024);
    generate_incompressible_file(&rand_raw_16m, 16 * 1024 * 1024);

    // 2,000 small files across 20 nested directories
    let small_dir = root.join("small_tree");
    for d in 0..20 {
        let sub = small_dir.join(format!("dir_{d:02}"));
        fs::create_dir_all(&sub).unwrap();
        for f in 0..100 {
            let fp = sub.join(format!("item_{f:03}.txt"));
            fs::write(fp, format!("Small payload {d}/{f} repeated text data for FS batch benchmark\n")).unwrap();
        }
    }

    println!("=== ArchivePeak Engine Performance Benchmark ===");
    println!("Logical CPUs: {}", std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1));

    // 1. ZIP Deflate (32 MiB compressible)
    {
        let out = root.join("zip_deflate.zip");
        let ext = root.join("ext_zip_deflate");
        let t0 = Instant::now();
        let res = engine_for_format(ArchiveFormatKind::Zip)
            .create(&create_opts(vec![comp_32m.to_string_lossy().into_owned()], &out, ArchiveFormatKind::Zip, CompressionMethod::Deflate, 5), &noop_ctx(JobKind::Create))
            .unwrap();
        let dt_c = t0.elapsed().as_secs_f64();

        let t1 = Instant::now();
        let _ = engine_for_format(ArchiveFormatKind::Zip)
            .extract(&extract_opts(&out, &ext), &noop_ctx(JobKind::Extract))
            .unwrap();
        let dt_e = t1.elapsed().as_secs_f64();
        println!(
            "[1] ZIP Deflate 32MiB       | Create: {:6.1} ms ({:7.1} MB/s) | Extract: {:6.1} ms ({:7.1} MB/s) | Out: {} KB",
            dt_c * 1000.0, mb_per_sec(res.input_bytes, dt_c), dt_e * 1000.0, mb_per_sec(res.input_bytes, dt_e), res.output_bytes / 1024
        );
    }

    // 2. ZIP Mixed Smart Workload (16 MiB compressible + 16 MiB incompressible .mp4 + 16 MiB unknown high-entropy .bin)
    {
        let out = root.join("zip_mixed.zip");
        let ext = root.join("ext_zip_mixed");
        let sources = vec![
            comp_16m.to_string_lossy().into_owned(),
            rand_16m.to_string_lossy().into_owned(),
            rand_raw_16m.to_string_lossy().into_owned(),
        ];
        let t0 = Instant::now();
        let res = engine_for_format(ArchiveFormatKind::Zip)
            .create(&create_opts(sources, &out, ArchiveFormatKind::Zip, CompressionMethod::Deflate, 5), &noop_ctx(JobKind::Create))
            .unwrap();
        let dt_c = t0.elapsed().as_secs_f64();

        let t1 = Instant::now();
        let _ = engine_for_format(ArchiveFormatKind::Zip)
            .extract(&extract_opts(&out, &ext), &noop_ctx(JobKind::Extract))
            .unwrap();
        let dt_e = t1.elapsed().as_secs_f64();
        println!(
            "[2] ZIP Mixed 48MiB (Smart) | Create: {:6.1} ms ({:7.1} MB/s) | Extract: {:6.1} ms ({:7.1} MB/s) | Out: {} KB",
            dt_c * 1000.0, mb_per_sec(res.input_bytes, dt_c), dt_e * 1000.0, mb_per_sec(res.input_bytes, dt_e), res.output_bytes / 1024
        );
    }

    // 3. ZIP Zstd 32 MiB
    {
        let out = root.join("zip_zstd.zip");
        let ext = root.join("ext_zip_zstd");
        let t0 = Instant::now();
        let res = engine_for_format(ArchiveFormatKind::Zip)
            .create(&create_opts(vec![comp_32m.to_string_lossy().into_owned()], &out, ArchiveFormatKind::Zip, CompressionMethod::Zstd, 3), &noop_ctx(JobKind::Create))
            .unwrap();
        let dt_c = t0.elapsed().as_secs_f64();

        let t1 = Instant::now();
        let _ = engine_for_format(ArchiveFormatKind::Zip)
            .extract(&extract_opts(&out, &ext), &noop_ctx(JobKind::Extract))
            .unwrap();
        let dt_e = t1.elapsed().as_secs_f64();
        println!(
            "[3] ZIP Zstd 32MiB          | Create: {:6.1} ms ({:7.1} MB/s) | Extract: {:6.1} ms ({:7.1} MB/s) | Out: {} KB",
            dt_c * 1000.0, mb_per_sec(res.input_bytes, dt_c), dt_e * 1000.0, mb_per_sec(res.input_bytes, dt_e), res.output_bytes / 1024
        );
    }

    // 4. TAR.ZST 32 MiB (threads=0 Auto)
    {
        let out = root.join("tar_zst.tar.zst");
        let ext = root.join("ext_tar_zst");
        let t0 = Instant::now();
        let res = engine_for_format(ArchiveFormatKind::TarZst)
            .create(&create_opts(vec![comp_32m.to_string_lossy().into_owned()], &out, ArchiveFormatKind::TarZst, CompressionMethod::Zstd, 3), &noop_ctx(JobKind::Create))
            .unwrap();
        let dt_c = t0.elapsed().as_secs_f64();

        let t1 = Instant::now();
        let _ = engine_for_format(ArchiveFormatKind::TarZst)
            .extract(&extract_opts(&out, &ext), &noop_ctx(JobKind::Extract))
            .unwrap();
        let dt_e = t1.elapsed().as_secs_f64();
        println!(
            "[4] TAR.ZST Auto 32MiB      | Create: {:6.1} ms ({:7.1} MB/s) | Extract: {:6.1} ms ({:7.1} MB/s) | Out: {} KB",
            dt_c * 1000.0, mb_per_sec(res.input_bytes, dt_c), dt_e * 1000.0, mb_per_sec(res.input_bytes, dt_e), res.output_bytes / 1024
        );
    }

    // 5. TAR.GZ 32 MiB
    {
        let out = root.join("tar_gz.tar.gz");
        let ext = root.join("ext_tar_gz");
        let t0 = Instant::now();
        let res = engine_for_format(ArchiveFormatKind::TarGz)
            .create(&create_opts(vec![comp_32m.to_string_lossy().into_owned()], &out, ArchiveFormatKind::TarGz, CompressionMethod::Deflate, 5), &noop_ctx(JobKind::Create))
            .unwrap();
        let dt_c = t0.elapsed().as_secs_f64();

        let t1 = Instant::now();
        let _ = engine_for_format(ArchiveFormatKind::TarGz)
            .extract(&extract_opts(&out, &ext), &noop_ctx(JobKind::Extract))
            .unwrap();
        let dt_e = t1.elapsed().as_secs_f64();
        println!(
            "[5] TAR.GZ 32MiB            | Create: {:6.1} ms ({:7.1} MB/s) | Extract: {:6.1} ms ({:7.1} MB/s) | Out: {} KB",
            dt_c * 1000.0, mb_per_sec(res.input_bytes, dt_c), dt_e * 1000.0, mb_per_sec(res.input_bytes, dt_e), res.output_bytes / 1024
        );
    }

    // 6. 7z LZMA2 16 MiB
    {
        let out = root.join("arch_7z.7z");
        let ext = root.join("ext_7z");
        let t0 = Instant::now();
        let res = engine_for_format(ArchiveFormatKind::SevenZ)
            .create(&create_opts(vec![comp_16m.to_string_lossy().into_owned()], &out, ArchiveFormatKind::SevenZ, CompressionMethod::Lzma, 5), &noop_ctx(JobKind::Create))
            .unwrap();
        let dt_c = t0.elapsed().as_secs_f64();

        let t1 = Instant::now();
        let _ = engine_for_format(ArchiveFormatKind::SevenZ)
            .extract(&extract_opts(&out, &ext), &noop_ctx(JobKind::Extract))
            .unwrap();
        let dt_e = t1.elapsed().as_secs_f64();
        println!(
            "[6] 7z LZMA2 16MiB          | Create: {:6.1} ms ({:7.1} MB/s) | Extract: {:6.1} ms ({:7.1} MB/s) | Out: {} KB",
            dt_c * 1000.0, mb_per_sec(res.input_bytes, dt_c), dt_e * 1000.0, mb_per_sec(res.input_bytes, dt_e), res.output_bytes / 1024
        );
    }

    // 7. 2,000 Small Files Tree (Parallel / Dir Cache workload)
    {
        let out = root.join("small_2000.zip");
        let ext = root.join("ext_small_2000");
        let t0 = Instant::now();
        let res = engine_for_format(ArchiveFormatKind::Zip)
            .create(&create_opts(vec![small_dir.to_string_lossy().into_owned()], &out, ArchiveFormatKind::Zip, CompressionMethod::Deflate, 3), &noop_ctx(JobKind::Create))
            .unwrap();
        let dt_c = t0.elapsed().as_secs_f64();

        let t1 = Instant::now();
        let ext_res = engine_for_format(ArchiveFormatKind::Zip)
            .extract(&extract_opts(&out, &ext), &noop_ctx(JobKind::Extract))
            .unwrap();
        let dt_e = t1.elapsed().as_secs_f64();
        println!(
            "[7] ZIP 2,000 Small Files   | Create: {:6.1} ms ({} files) | Extract: {:6.1} ms ({} entries)",
            dt_c * 1000.0, res.entries_written, dt_e * 1000.0, ext_res.entries_extracted
        );
    }

    // 8. 7-Algorithm Checksum Hasher (32 MiB)
    {
        let t0 = Instant::now();
        let cs = compute_file_checksums(&comp_32m, None).unwrap();
        let dt_h = t0.elapsed().as_secs_f64();
        println!(
            "[8] 7-Alg Checksum 32MiB    | Elapsed: {:6.1} ms ({:7.1} MB/s) | blake3={}..",
            dt_h * 1000.0, mb_per_sec(cs.size_bytes, dt_h), &cs.blake3[..12]
        );
    }
}
