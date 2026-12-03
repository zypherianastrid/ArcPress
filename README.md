<p align="center">
  <img src="src-tauri/icons/icon.svg" width="96" height="96" alt="ArchivePeak Logo" />
</p>

<h1 align="center">ArchivePeak</h1>

<p align="center">
  <strong>Modern, High-Performance, Security-First Archive Manager for Windows x64</strong><br/>
  Built with <strong>Tauri v2 · Rust · React · TypeScript · Custom Design System</strong>
</p>

<p align="center">
  <strong>English</strong> | <a href="README.id.md">Bahasa Indonesia</a>
</p>

<p align="center">
  <a href="https://github.com/zypherianastrid/ArchivePeak/releases/latest">
    <img src="https://img.shields.io/badge/Download-Windows%20x64%20Installer-7C9CFF?style=for-the-badge&logo=windows" alt="Download Windows x64 Setup" />
  </a>
  <img src="https://img.shields.io/badge/Tauri-v2-24C8D8?style=for-the-badge&logo=tauri" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Native%20Engine-DEA584?style=for-the-badge&logo=rust" alt="Rust Core" />
  <img src="https://img.shields.io/badge/GPU-OpenCL%20%2B%20CUDA%20Hybrid-76B900?style=for-the-badge&logo=nvidia" alt="GPU Hybrid" />
</p>

---

## Overview

**ArchivePeak** is a fast, native desktop archive manager designed for Windows x64. All archive I/O, compression, decompression, cryptography, checksums, and GPU acceleration run in a native Rust core while keeping the React UI responsive and decoupled via Tauri IPC.

### Key Highlights

- **WinRAR-Style Quick Mini-Window**: Double-clicking `.zip`, `.rar`, `.7z`, `.7zip`, `.iso`, etc. opens a compact quick-browse & one-click extract window that defaults to extracting into a matching subfolder alongside the original archive.
- **Full `.iso` & `.rar` Support**:
  - **ISO 9660 + Joliet (UTF-16BE)**: Create, convert, merge, browse, preview, integrity-test, and extract `.iso` images natively in pure Rust.
  - **RAR4 / RAR5 & Multi-Volume**: Browse, preview, integrity-test, and extract `.rar`, `.part1.rar`, `.part01.rar`, and legacy `.r00` volumes with DOS-to-Unix timestamp restoration (plus optional `Rar.exe` CLI delegation if WinRAR is installed).
- **Multi-Engine High-Throughput Architecture**:
  - **`zlib-rs` SIMD** (`AVX2`, `SSE4.2`, `PCLMULQDQ` CRC32) for ZIP Deflate, GZIP, and TAR.GZ.
  - **Parallel Pipelined ZIP** (`rayon` / `std::thread::scope` + lock-free work stealing + bounded `crossbeam_channel` backpressure + `raw_copy_file` merge) with **Smart Auto-Store** for pre-compressed media & high-entropy blobs.
  - **Multi-threaded Zstandard (`zstdmt`)**, **LZ4**, **7z LZMA2**, **TAR.***, and **ASAR** inspection/extraction.
  - **Windows Storage Optimizations**: `FILE_FLAG_SEQUENTIAL_SCAN`, `512 KiB – 2 MiB` pooled buffers, `DirCache`, NTFS direct creation + preallocation (`FastExtractFile`), and lock-free `JobContext` atomics.
- **Hybrid CPU + GPU Hardware Acceleration**:
  - Runtime hardware probing for **NVIDIA CUDA Driver (`nvcuda.dll`)**, **OpenCL (`OpenCL.dll`)**, **Vulkan (`vulkan-1.dll`)**, **DXGI (`dxgi.dll`)**, and dynamic **NVIDIA nvCOMP (`nvcomp64*.dll`)** lookup.
  - Live **OpenCL C99 GPU compute kernel** for parallel byte-histogram / Shannon entropy estimation and PCIe/VRAM benchmarking, paired with an **Adaptive CPU+GPU Scheduler**, configurable VRAM budget (`25%–90%`), and **Automatic CPU Fallback**.
- **Security-First Design**:
  - Path traversal & Windows reserved-name sanitization (`sanitize_entry_path`, `resolve_safe_destination`), symlink extraction blocking, `BombGuard` ratio/size/entry limits, AES-256-GCM + Argon2id (`Zeroizing`), **Ed25519 `.apsig` signing**, Dual-Cipher Cascade Vault (`.apvault`), and NTFS **Mark-of-the-Web (`Zone.Identifier`)** propagation.
- **Fluid Motion & Accessibility**:
  - Smooth custom dropdowns (`ap-dropdown-in/out`), spring toggles, focus-trapped overlays, keyboard navigation (`Ctrl+K` command palette), Dark/Light themes, and `prefers-reduced-motion` support.

---

## Screenshots

<table>
  <tr>
    <td align="center"><strong>Create Archive &amp; Presets</strong></td>
    <td align="center"><strong>Smart Extract &amp; Security Guards</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/01-create-archive.png" alt="Create Archive" width="100%"/></td>
    <td><img src="docs/screenshots/02-extract-archive.png" alt="Extract Archive" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Dual-Pane Archive &amp; Local Browser</strong></td>
    <td align="center"><strong>WinRAR-Style Quick Mini-Window</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/03-browse-dual-pane.png" alt="Dual Pane Browse" width="100%"/></td>
    <td><img src="docs/screenshots/08-mini-window.png" alt="Mini Window" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Engine Benchmark &amp; GPU Kernel Test</strong></td>
    <td align="center"><strong>Hybrid CPU + GPU Settings</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/04-tools-benchmark-gpu.png" alt="Benchmark & GPU Kernel" width="100%"/></td>
    <td><img src="docs/screenshots/06-settings-gpu-accel.png" alt="Settings GPU Acceleration" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Ed25519 Signing &amp; Cascade Vault</strong></td>
    <td align="center"><strong>Real-Time Queue &amp; Transfers</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/05-tools-security.png" alt="Security Tools" width="100%"/></td>
    <td><img src="docs/screenshots/07-queue-transfers.png" alt="Transfer Queue" width="100%"/></td>
  </tr>
</table>

---

## Supported Archive Formats

| Format | Browse &amp; Preview | Extract &amp; Test | Create | Convert / Edit | Notes |
|---|:---:|:---:|:---:|:---:|---|
| **`.zip`** | Yes | Yes | Yes | Yes | Parallel SIMD (`zlib-rs` / Zstd / Bzip2 / Store), AES-256, Smart Auto-Store |
| **`.7z` / `.7zip`** | Yes | Yes | Yes | Convert | LZMA2, solid archives, AES-256 + encrypted headers, `.001` split volumes |
| **`.iso`** | Yes | Yes | Yes | Convert target | Pure-Rust ISO 9660 + Joliet (UTF-16BE) reader &amp; writer |
| **`.rar` / `.r00` / `.partN.rar`** | Yes | Yes | Optional CLI | — | Built-in RAR4/RAR5 extraction &amp; multi-volume; creation delegates to WinRAR `Rar.exe` if installed |
| **`.tar`, `.tar.gz`, `.tar.bz2`, `.tar.xz`, `.tar.zst`** | Yes | Yes | Yes | Yes | Multi-threaded `zstdmt` + `zlib-rs` SIMD |
| **`.gz`, `.bz2`, `.xz`, `.zst`, `.lz4`** | Yes | Yes | Yes | — | Single-stream codecs + `.001` split support |
| **`.asar`** | Yes | Yes | — | — | Electron ASAR inspection, integrity check &amp; extraction |

---

## Engine Performance Benchmarks (Before vs After)

Measured in offline Release mode (`opt-level = 3`, `lto = "fat"`, `codegen-units = 1`) via [`perf_bench.rs`](src-tauri/examples/perf_bench.rs) on an 8-logical-CPU Windows machine. Full details in [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md).

| Workload | Baseline Create / Run | Optimized Create / Run | Speedup | Baseline Extract | Optimized Extract | Speedup |
|---|---:|---:|---:|---:|---:|---:|
| **ZIP Deflate 32 MiB** | 472.0 ms (67.8 MB/s) | **205.7 ms (155.5 MB/s)** | **2.29x** | 82.2 ms (389.1 MB/s) | **76.4 ms (419.1 MB/s)** | **1.08x** |
| **ZIP Mixed 48 MiB (Smart Auto-Store)** | 1450.2 ms (33.1 MB/s) | **136.7 ms (351.2 MB/s)** | **10.61x** | 89.4 ms (537.0 MB/s) | **65.1 ms (737.0 MB/s)** | **1.37x** |
| **TAR.ZST Auto 32 MiB** | 515.4 ms (62.1 MB/s) | **140.4 ms (228.0 MB/s)** | **3.67x** | 58.7 ms (545.5 MB/s) | **58.2 ms (549.9 MB/s)** | **1.01x** |
| **TAR.GZ 32 MiB** | 450.8 ms (71.0 MB/s) | **198.6 ms (161.1 MB/s)** | **2.27x** | 65.9 ms (485.8 MB/s) | **56.4 ms (567.6 MB/s)** | **1.17x** |
| **ZIP 2,000 Small Files** | 547.5 ms | **302.0 ms** | **1.81x** | 3174.3 ms | **1062.8 ms** | **2.99x** |
| **7-Algorithm Checksum 32 MiB** | 418.2 ms (76.5 MB/s) | **281.9 ms (113.5 MB/s)** | **1.48x** | — | — | — |

---

## Installation (Windows 64-bit)

Download the latest signed/packaged 64-bit NSIS installer from [**GitHub Releases (`v1.0.0`)**](https://github.com/zypherianastrid/ArchivePeak/releases/latest):

- **`ArchivePeak_1.0.0_x64-setup.exe`** (`Windows 10 / 11 x86_64`)

> Optional GPU Codec Note: CUDA Driver &amp; OpenCL hardware detection, GPU entropy pre-screening/benchmarking, and VRAM budgeting work out of the box when compatible GPU drivers are installed. Full GPU lossless LZ4/Zstd/Deflate stream compression activates automatically if NVIDIA's redistributable `nvcomp64*.dll` is placed beside `archivepeak.exe` or in `%CUDA_PATH%\bin`; otherwise ArchivePeak seamlessly runs its `zlib-rs` AVX2 SIMD + `zstdmt` CPU fallback.

---

## Build From Source

### Prerequisites
- **Node.js 20+** &amp; npm
- **Rust toolchain (stable MSVC)** &amp; Windows 10/11 WebView2
- **Tauri CLI v2** (`@tauri-apps/cli`)

### Commands

```powershell
# 1. Install frontend dependencies
npm install

# 2. Run Rust backend tests (90 tests)
cd src-tauri
cargo test --quiet
cd ..

# 3. Typecheck & build frontend bundle
npm run build

# 4. Build Windows x64 NSIS Installer
npx tauri build --bundles nsis
```
