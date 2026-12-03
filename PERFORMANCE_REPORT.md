# ArchivePeak — Performance Optimization Report (Before vs After)

**Environment Tested**: Windows x86_64 · 8 Logical CPUs · Offline Release Build (`opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `panic = "abort"`, `strip = true`)  
**Benchmark Harness**: [`perf_bench.rs`](src-tauri/examples/perf_bench.rs) (`cargo run --release --example perf_bench --offline`)  
**Integrity Verification**: `blake3=ab0c5dc61cf5..` bit-identical before & after; `79 passed; 0 failed` (`cargo test --offline`).

---

## 1. Benchmark Comparison: Baseline vs Optimized (Observed Release Output)

| Workload | Baseline Create / Run | Optimized Create / Run | Speedup | Baseline Extract | Optimized Extract | Speedup | Output Size |
|---|---:|---:|---:|---:|---:|---:|---:|
| **[1] ZIP Deflate 32 MiB** | 472.0 ms (67.8 MB/s) | **205.7 ms (155.5 MB/s)** | **2.29x** | 82.2 ms (389.1 MB/s) | **76.4 ms (419.1 MB/s)** | **1.08x** | 4844 KB -> **4550 KB** |
| **[2] ZIP Mixed 48 MiB (Smart)** | 1450.2 ms (33.1 MB/s) | **136.7 ms (351.2 MB/s)** | **10.61x** | 89.4 ms (537.0 MB/s) | **65.1 ms (737.0 MB/s)** | **1.37x** | 35206 KB -> **35053 KB** |
| **[3] ZIP Zstd 32 MiB** | 239.8 ms (133.4 MB/s) | 266.3 ms (120.2 MB/s) | 0.90x | 81.1 ms (394.5 MB/s) | **52.8 ms (606.4 MB/s)** | **1.54x** | 4617 KB |
| **[4] TAR.ZST Auto 32 MiB** | 515.4 ms (62.1 MB/s) | **140.4 ms (228.0 MB/s)** | **3.67x** | 58.7 ms (545.5 MB/s) | **58.2 ms (549.9 MB/s)** | **1.01x** | 4598 KB -> **4575 KB** |
| **[5] TAR.GZ 32 MiB** | 450.8 ms (71.0 MB/s) | **198.6 ms (161.1 MB/s)** | **2.27x** | 65.9 ms (485.8 MB/s) | **56.4 ms (567.6 MB/s)** | **1.17x** | 4844 KB -> **4550 KB** |
| **[6] 7z LZMA2 16 MiB** | 6170.6 ms (2.6 MB/s) | **5227.1 ms (3.1 MB/s)** | **1.18x** | 248.8 ms (64.3 MB/s) | **204.8 ms (78.1 MB/s)** | **1.21x** | 1769 KB |
| **[7] ZIP 2,000 Small Files** | 547.5 ms | **302.0 ms** | **1.81x** | 3174.3 ms | **1062.8 ms** | **2.99x** | 2021 entries |
| **[8] 7-Alg Checksum 32 MiB** | 418.2 ms (76.5 MB/s) | **281.9 ms (113.5 MB/s)** | **1.48x** | — | — | — | `ab0c5dc61cf5..` |

---

## 2. Implemented Architecture & Optimizations

1. **Multi-Engine Native Codecs & SIMD Backend ([`Cargo.toml`](src-tauri/Cargo.toml), [`perf.rs`](src-tauri/src/engine/perf.rs))**:
   - Switched `flate2` (backing ZIP Deflate, GZIP, and TAR.GZ) from pure-Rust `miniz_oxide` to **`zlib-rs`**, activating runtime SIMD (`AVX2`, `SSE4.2`, `PCLMULQDQ` CRC32) with zero external C compiler requirements.
   - Kept specialized native/pure-Rust codecs per format: `zstd` (`zstdmt`), `lz4_flex`, `sevenz-rust` (LZMA2 + AES-256), `xz2`, `bzip2`, `unrar`, plus ISO 9660 & ASAR streaming parsers.
   - Enabled `[profile.release]` cross-module **`lto = "fat"`**, **`codegen-units = 1`**, `opt-level = 3`, `panic = "abort"`, `strip = true`.
   - Runtime CPU feature & storage detection (`PerfHardwareProfile`) via `is_x86_feature_detected!` / `is_aarch64_feature_detected!` and Windows `FILE_FLAG_SEQUENTIAL_SCAN` + storage-class heuristics (`NVMe/SSD` vs `HDD`).

2. **Adaptive Parallel Processing & Pipelined ZIP Compression ([`zip_engine.rs`](src-tauri/src/engine/zip_engine.rs), [`tar_engine.rs`](src-tauri/src/engine/tar_engine.rs), [`single_engine.rs`](src-tauri/src/engine/single_engine.rs))**:
   - Resolved thread oversubscription cleanly via `perf::resolve_worker_threads(requested)` (reserves UI/OS headroom on multi-core CPUs when set to Auto `0`).
   - Added **bounded pipeline parallel ZIP compression** using `std::thread::scope`, lock-free `AtomicUsize` work stealing, bounded `crossbeam_channel::bounded(workers * 2)` backpressure, 4 MiB RAM vs `tempfile::tempfile()` spill boundary for giant entries, and zero-recompression `ZipWriter::raw_copy_file` merging.
   - Fixed `threads == 0` (Auto) in `TarEngine` (`TarZst`) and `SingleStreamEngine` (`Zst`) so **Zstd multi-threading (`enc.multithread(...)`) is always active** when Auto is selected.

3. **Windows Storage I/O, Preallocation, Memory Pooling & Directory Caching ([`perf.rs`](src-tauri/src/engine/perf.rs), [`io_helpers.rs`](src-tauri/src/engine/io_helpers.rs), [`sevenz_engine.rs`](src-tauri/src/engine/sevenz_engine.rs), [`asar_engine.rs`](src-tauri/src/engine/asar_engine.rs), [`iso_engine.rs`](src-tauri/src/engine/iso_engine.rs))**:
   - Opened read handles with Windows `FILE_FLAG_SEQUENTIAL_SCAN` (`open_sequential_read`) and enlarged buffered readers/writers from default `8 KiB` to **`512 KiB – 2 MiB`** (`BufReader::with_capacity`, `BufWriter::with_capacity`).
   - Eliminated per-call `64 KiB` stack buffer copies in `stream_copy_guarded` using thread-local **`512 KiB` pooled heap buffers** + `BufferPool` + `stream_copy_guarded_with_buf`.
   - Implemented **`DirCache`** (avoids redundant `fs::create_dir_all` metadata syscalls across thousands of files) and **`FastExtractFile`** (single-MFT `create_new(true)` direct write with `>= 64 KiB` NTFS preallocation and exact-length truncation `ensure_final_len` for new destinations, while preserving full backup-and-rename **`AtomicOutputFile`** safety whenever overwriting existing files). **All Zip-Slip (`sanitize_entry_path`, `resolve_safe_destination`), Symlink-block, `BombGuard`, CRC32, and `Zeroizing` security checks remain 100% enforced.**

4. **Smart Adaptive Incompressible Auto-Store ([`perf.rs`](src-tauri/src/engine/perf.rs), [`zip_engine.rs`](src-tauri/src/engine/zip_engine.rs))**:
   - Detects pre-compressed extensions, binary magic bytes (`PK`, `GZIP`, `ZSTD`, `PNG`, `JPEG`, `7z`, `Rar!`, `XZ`, `BZh`, `MP4 ftyp`), and performs a **fast 24 KiB Zstd entropy probe** (`should_store_incompressible`) so incompressible media/archives automatically switch to `Store` instead of wasting CPU time (yielding **10.61x** speedup on `[2] ZIP Mixed 48 MiB`).

5. **Fast Checksums & Lock-Free Job Scheduler ([`tools.rs`](src-tauri/src/engine/tools.rs), [`jobs/mod.rs`](src-tauri/src/jobs/mod.rs))**:
   - Replaced bit-by-bit CRC-64/ECMA-182 loop with compile-time **Slicing-by-8** table lookup (`CRC64_ECMA_TABLES`).
   - Enabled **Rayon multi-threaded BLAKE3 hashing** (`blake3::Hasher::update_rayon`) backed by a `1 MiB` sequential buffer.
   - Replaced hot-path `std::sync::Mutex` locks in `JobContext::check_point()` and `report_progress()` with **lock-free atomics** (`paused_flag: AtomicBool`, `last_emit_ms: AtomicU64` CAS) and migrated `JobManager` locks to `parking_lot::{Mutex, Condvar}`.

6. **React UI Responsiveness, Preset Tiers & Hardware UI ([`useJobStore.ts`](src/stores/useJobStore.ts), [`CreateView.tsx`](src/features/create/CreateView.tsx), [`ToolsView.tsx`](src/features/tools/ToolsView.tsx), [`commands/tools.rs`](src-tauri/src/commands/tools.rs))**:
   - Coalesced rapid non-terminal Zustand progress updates at `~15 Hz` (`66 ms` window) while keeping state/terminal transitions instantaneous.
   - Expanded Create Archive presets (`Store`, `Ultra Fast (Zstd L1)`, `Fast`, `Balanced`, `Maximum`, `Ultra`, plus `Custom`).
   - Exposed `get_perf_hardware_profile` IPC and rendered detected CPU architecture, worker threads, SIMD instruction badges, and adaptive buffer info in the Tools -> Benchmark tab (`tools-perf-profile`).
