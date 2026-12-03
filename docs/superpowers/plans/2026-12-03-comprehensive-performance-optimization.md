# Comprehensive Performance Optimization Plan (ArchivePeak)

> **Methodology:** Measure baseline first via `cargo run --release --example perf_bench --offline`, apply targeted optimizations incrementally without sacrificing security (`Zip Slip`, `BombGuard`, symlink safety, `Zeroizing`) or compatibility, verify tests on every stage, then re-benchmark and document exact Before vs After results in `PERFORMANCE_REPORT.md`.

### Identified Bottlenecks & Target Optimizations
1. **`flate2` Pure-Rust `miniz_oxide` -> SIMD `zlib-rs` (`Cargo.toml`)**: Enable cached `zlib-rs` backend on `flate2` (automatically accelerating `zip` Deflate, `GZIP`, and `TAR.GZ` with AVX2/SSE4.2/PCLMULQDQ). Add `crossbeam-channel` & `parking_lot` (both already cached in `Cargo.lock`).
2. **CPU Feature Detection, Storage Detection & Adaptive Win32 I/O (`src-tauri/src/engine/perf.rs`)**:
   - Runtime CPU SIMD feature detection (`AVX2`, `AVX-512`, `SSE4.2`, `AES-NI`, `PCLMULQDQ`, `SSSE3`, `ARM NEON`) + logical thread budgeting (preventing thread oversubscription).
   - Windows storage detection (`NVMe / SSD` vs `HDD` via `DeviceSeekPenaltyProperty`) + adaptive buffer sizing (`1–4 MiB`), Win32 `FILE_FLAG_SEQUENTIAL_SCAN` sequential read helper, and file preallocation (`File::set_len`) + `parking_lot`/atomic buffer pooling (`BufferPool`).
   - Smart Compression entropy/compressibility detector (`should_store_incompressible`): detects pre-compressed formats by magic bytes AND runs fast compressibility probe on arbitrary data so incompressible payloads use `Store` cleanly.
3. **Lock-Free `JobContext` Fast Path & Pipelined Buffered I/O (`src-tauri/src/jobs/mod.rs`, `io_helpers.rs`)**:
   - Replace per-chunk `Mutex::lock()` inside `check_point()` & `report_progress()` with lock-free `AtomicBool` + `AtomicU64` millisecond throttling, plus `parking_lot::Mutex` for scheduler locks.
   - Upgrade `stream_copy_guarded` from 64 KiB fixed stack buffer to adaptive pooled 256 KiB–1 MiB heap buffer (`BufferPool`), plus `DirCache` eliminating redundant `fs::create_dir_all` / `stat` syscalls on thousands of small files.
4. **Engine-Specific High-Impact Optimizations**:
   - **ZipEngine (`zip_engine.rs`)**:
     - Smart compression auto-Store on incompressible entries + sequential read handles + 1 MiB `BufWriter`/`BufReader` + `DirCache` on extract + preallocation on extracted files.
     - Pipelined parallel entry compression (`rayon` + bounded `crossbeam_channel`) for multi-file uncompressed/Store or Zstd/Deflate pre-compressed entries? Even better: compress entries in parallel (`ZipArchive` raw append OR `zstd`/`flate2` raw compressed payload / `raw_copy_file` via staging/in-memory-bounded or per-worker `ZipWriter` chunks merged cleanly via `raw_copy_file`!) -> wait: **parallel per-worker `ZipWriter` in-memory/temp chunks + sequential zero-recompress `raw_copy_file` merge** gives TRUE multi-core parallel ZIP compression with full Zip standard compliance and bounded RAM!
   - **TarEngine & SingleStreamEngine (`tar_engine.rs`, `single_engine.rs`)**:
     - Fix `threads == 0` ("Auto") bug so `TarZst` and `Zst` automatically use physical/logical multi-threading (`zstdmt`) instead of falling back to 1 thread!
     - Use adaptive 1–4 MiB `BufReader`/`BufWriter` + `open_sequential_read` + `DirCache` + file preallocation on extract.
   - **SevenzEngine (`sevenz_engine.rs`) & Tools (`tools.rs`)**:
     - Wrap `File::open` in `BufReader` (`1 MiB`), use `BufWriter` (`1 MiB`), `DirCache`, and add `Ultra Fast (LZ4)` / `Ultra (LZMA2)` preset support + `perf_profile` IPC telemetry.
5. **Frontend Batching & UI Performance Presets (`useJobStore.ts`, `CreateView.tsx`, `ToolsView.tsx`)**:
   - Batch rapid progress updates cleanly cleanly (~15–20 Hz ceiling / deduplicated terminal updates) and display real CPU SIMD / Storage I/O hardware profile + expanded WinRAR/NanaZip preset tiers (`store`, `ultra_fast`, `fast`, `balanced`, `maximum`, `ultra`) in `CreateView.tsx` cleanly.
6. **Compiler Optimization (`Cargo.toml`)**:
   - Ensure `opt-level = 3`, `lto = "fat"`, `codegen-units = 1`, `strip = true`, `panic = "abort"` while keeping portable baseline + runtime SIMD dispatch.
