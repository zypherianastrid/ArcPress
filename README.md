<p align="center">
  <img src="src-tauri/icons/icon.svg" width="96" height="96" alt="ArcPress Logo" />
</p>

<h1 align="center">ArcPress</h1>

<p align="center">
  <strong>Modern, High-Performance, Security-First Archive Manager for Windows x64</strong><br/>
  Built with <strong>Tauri v2 · Rust · React · TypeScript · Custom Design System</strong>
</p>

<p align="center">
  <strong>English</strong> | <a href="README.id.md">Bahasa Indonesia</a>
</p>

<p align="center">
  <a href="https://github.com/zypherianastrid/ArcPress/releases/latest">
    <img src="docs/badges/release-v1.6.0-en.svg" alt="Download Windows x64 Setup v1.6.0" />
  </a>
  <img src="docs/badges/tauri-v2.svg" alt="Tauri v2" />
  <img src="docs/badges/rust-core.svg" alt="Rust Core" />
  <img src="docs/badges/gpu-hybrid.svg" alt="GPU Hybrid" />
</p>

---

## Overview

**ArcPress** is a fast, native desktop archive manager designed for Windows x64. All archive I/O, compression, decompression, cryptography, checksums, and GPU acceleration run in a native Rust core while keeping the React UI responsive and decoupled via Tauri IPC.

### Key Highlights (v1.6.0)

- **Complete UI/UX Redesign — Dark Graphite & Sky Cyan Hardware Aesthetic (v1.6.0)**:
  - **Precision Dark Graphite Theme**: Default dark graphite surfaces (`#141415` workspace, `#0F0F10` compact `36px` TitleBar / `224px` Sidebar / `28px` mono StatusBar, `#19191B` cards, `#232325` elevated controls, `#2B2B2E` hairline borders) paired with electric **Sky Cyan** (`#38BDF8`) CTAs and a full high-contrast **Light Mode** switch (with automatic Light/Dark TitleBar logo switching).
  - **Offline Typography Suite**: Bundled **Wix Madefor Display**, **Instrument Sans**, and **Spline Sans Mono** locally via Fontsource for sharp technical clarity and `tabular-nums` alignment with zero CDN requests.
  - **Upgraded Workflows Across All Views**: Split 12-column Create view with slider speed ticks & savings estimator, direct `Browse Contents` shortcut on Extract, framed Dual-Pane Browser headers with cyan CRC32, status-colored Transfer Queue bars with `Pause all` / `Open folder`, recessed Checksum table + Ed25519 `Paste`, `Auto-saved` & `v1.6.0` indicator in Settings, and compact Mini-Window / Batch progress bars (`axe_serious_critical: 0`, 20/20 E2E pass).
- **ArcPress Rebrand & Light-First Adaptive Brand Icon (v1.5.0)**:
  - **Rebranded End-to-End**: Renamed desktop app, installer, Windows 11 Explorer shell extension, deep links, and documentation cleanly to **ArcPress** (`ArcPress_1.5.0_x64-setup.exe`).
  - **Light-Primary Icon + Dark Setting Switch**: Uses `Arc-Press-Light.svg` across the main app, Windows `.exe`/installer icon, favicon, and Explorer UI by default, switching the TitleBar logo to the dark emblem only when **Dark** mode is selected in **Settings**.
- **Precision `/unslop` UI/UX Redesign & Streamlined Workspace (v1.5.0)**:
  - **Focused Chrome & Zero Layout Collisions**: Removed TitleBar tab subtitles, Command Palette, UI Showcase, redundant method dropdown, and Benchmark tab; wrapped populated Extract options in an internal scroll area (eliminating footer overlap), aligned all 5 primary format chips (`7z`, `ZIP`, `RAR`, `TAR.ZST`, `TAR.GZ`) on a single row, hid empty password-strength noise, separated dropzones from quiet empty states, enforced single primary CTA dominance, applied `tabular-nums` monospace alignment for metrics/checksums, and improved `800×500` responsive settings wrapping.
- **One-Click Mini Window Auto-Execution for Explorer Context Menu (v1.4.0)**:
  - **Instant Extract Here & Extract Smart**: Right-clicking a single archive (or multiple archives) and selecting **Extract Here** or **Extract Here (Smart / Separate)** now opens the compact Mini Window (`620×340` single / `660×460` batch) and **automatically starts extraction** with zero extra clicks.
  - **Instant Quick Compress**: Selecting **Compress to `.zip` / `.7z` / `.rar` / `.tar.zst`** opens the right-sized compact Mini Window and executes compression immediately.
- **Smooth Small-File Batch Operations & Zero OS Freeze (v1.3.0)**:
  - **Sequential Batch Processing**: `BatchExtractView`, `ExtractView`, and `QuickCompressView` drain batch queues sequentially (`extractArchiveJobAndWait` / `createArchiveJobAndWait`), preventing concurrent disk/CPU/Defender floods.
  - **OS-Friendly Worker Throttling & Priority**: Small-file trees (`>= 128` entries, `< 64 KiB` avg) cap extraction workers (`2–4` threads), run at `THREAD_PRIORITY_BELOW_NORMAL`, skip redundant GPU driver probing during ZIP extraction, and cache verified parent directories (`resolve_safe_destination_cached`), keeping Windows DWM/UI smooth (`2,000 Small Files` extract: **498.4 ms**, `6.37x` vs baseline).
- **Accessibility, Hit-Target & Polish Upgrade (v1.3.0)**:
  - Full WCAG 2 AA color contrast (including dynamic Windows DWM accent normalization across Light/Dark themes), compliant ARIA 1.2 `table -> rowgroup -> row` structure, `>= 28px` click targets across sliders/switches/headers/icon buttons, accurate compact TitleBar subtitles, Settings tab version badge, and **0** Rust `clippy -- -D warnings` issues.

- **Clean Light-Shell Design & Automatic Windows DWM Accent**:
  - Soft-slate surfaces (`#F6F7F9`), crisp white cards (`16px`–`20px` radius), pill segmented controls & navigation, unified `48px` frameless titlebar, and live **Automatic Windows Accent** synchronization from your Windows wallpaper/DWM (`#2A6F97` steel-blue fallback).
- **Multi-Select Batch Compression & Batch Extraction (Explorer Context Menu)**:
  - **Batch Quick Compress (Option A)**: Select multiple files/folders in Windows Explorer, right-click **ArcPress → Compress each to `.zip` / `.7z` / `.rar` / `.tar.zst`**, and create separate archives for each item in place (or combine them via `Add N items to archive...`).
  - **Batch Extraction**: Select multiple archives and run **Batch Extract Here**, **Batch Extract to separate folders**, or **Batch Extract files...** with cross-process Explorer selection coalescing and Windows 11 `IExplorerCommand` + `MultiSelectModel=Player` (`> 15` items supported).
- **Instant WinRAR-Style Mini-Window (Zero White Flash)**: Double-clicking `.zip`, `.rar`, `.7z`, `.7zip`, `.iso`, or split volumes opens a pre-sized compact quick-browse & one-click extract window with hidden-until-ready rendering (no white flash) and automatic same-folder extraction.
- **Native `.rar` (RAR5) Creation Without WinRAR & Full `.iso` Support**:
  - **Built-in RAR5 Writer & Reader**: Create `.rar` (RAR5 Store with CRC32 & Unix timestamps) natively in pure Rust **without WinRAR (`Rar.exe`), even when WinRAR is installed**, plus full RAR4/RAR5 browsing, integrity testing, preview, and extraction.
  - **ISO 9660 + Joliet (UTF-16BE)**: Create, convert, merge, browse, preview, integrity-test, and extract `.iso` images natively in pure Rust.
- **Complete Multi-Part & Modern 7z Support**:
  - **7z ARM64 & Full Codec Coverage**: Powered by `sevenz-rust2` (`LZMA2`, `ARM64 0x0A BCJ`, `BCJ/BCJ2`, `PPMd`, `BZip2`, `Deflate`, `Zstd`, `LZ4`, `Brotli`, AES-256).
  - **Split Volumes**: Open & extract seamlessly from any split part (`.001`–`.9999`, PKZIP `.z01`+`.zip`, `.partN.rar`, `.r00`+, byte-split `.rar.001`) plus magic-byte detection for extensionless `.001` parts.
- **Direct Folder Right-Click Quick Compress**:
  - Windows Explorer context menu for folders & files featuring one-click **Compress to `.zip`**, **`.7z`**, **`.rar`**, and **`.tar.zst`** in-place via a compact Quick Compress window, alongside `Add to archive...` and `CRC SHA / Hash`.
- **Windows-Native Light Theme & Automatic DWM Accent**:
  - Clean **Light Mode** default with live **Automatic Windows Accent** synchronization from DWM (`HKCU\Software\Microsoft\Windows\DWM`), Dark/System modes, and `prefers-reduced-motion` support.
- **Multi-Engine High-Throughput Architecture**:
  - **`zlib-rs` SIMD** (`AVX2`, `SSE4.2`, `PCLMULQDQ` CRC32) for ZIP Deflate, GZIP, and TAR.GZ.
  - **Parallel Pipelined ZIP** (`std::thread::scope` + lock-free work stealing + bounded `crossbeam_channel` backpressure + `raw_copy_file` merge) with **Smart Auto-Store** for pre-compressed media & high-entropy blobs.
  - **Windows Storage Optimizations**: `FILE_FLAG_SEQUENTIAL_SCAN`, pooled buffers, `DirCache`, NTFS preallocation (`FastExtractFile`), and lock-free `JobContext` atomics.
- **Hybrid CPU + GPU Hardware Acceleration**:
  - Runtime hardware probing for **NVIDIA CUDA Driver (`nvcuda.dll`)**, **OpenCL (`OpenCL.dll`)**, **Vulkan (`vulkan-1.dll`)**, **DXGI (`dxgi.dll`)**, and dynamic **NVIDIA nvCOMP (`nvcomp64*.dll`)**.
  - Live **OpenCL C99 GPU compute kernel** for parallel byte-histogram & Shannon entropy estimation, paired with an **Adaptive CPU+GPU Scheduler** and **Automatic CPU Fallback**.
- **Security-First Design**:
  - Path traversal & Windows reserved-name sanitization (`sanitize_entry_path`, `resolve_safe_destination`), symlink blocking, `BombGuard` limits, AES-256-GCM + Argon2id (`Zeroizing`), **Ed25519 `.apsig` signing**, Dual-Cipher Cascade Vault (`.apvault`), and NTFS **Mark-of-the-Web (`Zone.Identifier`)** propagation.

---

## Screenshots

<table>
  <tr>
    <td align="center"><strong>Create Archive (Dark Graphite &amp; Native RAR5)</strong></td>
    <td align="center"><strong>Extract Archive &amp; Smart Extract</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/01-create-archive.png" alt="Create Archive" width="100%"/></td>
    <td><img src="docs/screenshots/02-extract-archive.png" alt="Extract Archive" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>WinRAR-Style Quick Mini-Window</strong></td>
    <td align="center"><strong>Folder Context Menu Quick Compress</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/08-mini-window.png" alt="Mini Window" width="100%"/></td>
    <td><img src="docs/screenshots/09-quick-compress.png" alt="Quick Compress Window" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Batch Quick Compress (Separate Archives)</strong></td>
    <td align="center"><strong>Batch Extract (Multi-Select Archives)</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/10-batch-compress.png" alt="Batch Quick Compress" width="100%"/></td>
    <td><img src="docs/screenshots/11-batch-extract.png" alt="Batch Extract" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Dual-Pane Archive &amp; Local Browser</strong></td>
    <td align="center"><strong>Dark Graphite, Sky Cyan &amp; Hybrid GPU Settings</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/03-browse-dual-pane.png" alt="Dual Pane Browse" width="100%"/></td>
    <td><img src="docs/screenshots/06-settings-gpu-accel.png" alt="Settings GPU Acceleration" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Checksums &amp; Multi-Algorithm Hasher</strong></td>
    <td align="center"><strong>Ed25519 Signing &amp; Cascade Vault</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/04-tools-checksum.png" alt="Checksums and Multi-Algorithm Hasher" width="100%"/></td>
    <td><img src="docs/screenshots/05-tools-security.png" alt="Security Tools" width="100%"/></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><strong>Real-Time Queue &amp; Transfers</strong></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><img src="docs/screenshots/07-queue-transfers.png" alt="Transfer Queue" width="82%"/></td>
  </tr>
</table>

---

## Supported Archive Formats

| Format | Browse &amp; Preview | Extract &amp; Test | Create | Convert / Edit | Notes |
|---|:---:|:---:|:---:|:---:|---|
| **`.zip` / `.z01`** | Yes | Yes | Yes | Yes | Parallel SIMD (`zlib-rs` / Zstd / Bzip2 / Store), AES-256, Smart Auto-Store, PKZIP `.z01`+`.zip` split |
| **`.7z` / `.7zip`** | Yes | Yes | Yes | Convert | `sevenz-rust2` LZMA2, ARM64 `0x0A`/BCJ/PPMd/Brotli, AES-256 + encrypted headers, `.001` split volumes |
| **`.rar` / `.r00` / `.partN.rar`** | Yes | Yes | **Native RAR5** | — | **Always uses built-in native RAR5 creation without WinRAR**, RAR4/5 &amp; `.rar.001` split |
| **`.iso`** | Yes | Yes | Yes | Convert target | Pure-Rust ISO 9660 + Joliet (UTF-16BE) reader &amp; writer |
| **`.tar`, `.tar.gz`, `.tar.bz2`, `.tar.xz`, `.tar.zst`** | Yes | Yes | Yes | Yes | Multi-thread `zstdmt` + `zlib-rs` SIMD |
| **`.gz`, `.bz2`, `.xz`, `.zst`, `.lz4`** | Yes | Yes | Yes | — | Single-stream codecs + `.001` split &amp; magic-byte inference |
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
| **ZIP 2,000 Small Files** | 547.5 ms | **302.0 ms** | **1.81x** | 3174.3 ms | **498.4 ms** | **6.37x** |
| **7-Algorithm Checksum 32 MiB** | 418.2 ms (76.5 MB/s) | **281.9 ms (113.5 MB/s)** | **1.48x** | — | — | — |

---

## Installation (Windows 64-bit)

Download the latest packaged 64-bit NSIS installer (with custom ArcPress branding & automatic Explorer context menu registration) from [**GitHub Releases (`v1.6.0`)**](https://github.com/zypherianastrid/ArcPress/releases/tag/v1.6.0):

- **`ArcPress_1.6.0_x64-setup.exe`** (`Windows 10 / 11 x86_64`)

> Optional GPU Codec Note: CUDA Driver &amp; OpenCL hardware detection, GPU entropy pre-screening/benchmarking, and VRAM budgeting work out of the box when compatible GPU drivers are installed. Full GPU lossless LZ4/Zstd/Deflate stream compression activates automatically if NVIDIA's redistributable `nvcomp64*.dll` is placed beside `arcpress.exe` or in `%CUDA_PATH%\bin`; otherwise ArcPress seamlessly runs its `zlib-rs` AVX2 SIMD + `zstdmt` CPU fallback.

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

# 2. Build Windows 11 Explorer shell extension DLL
cd src-tauri\shell-ext
cargo build --release
cd ..\..

# 3. Run Rust backend tests (108 tests)
cd src-tauri
cargo test --lib
cd ..

# 4. Typecheck & build frontend bundle
npm run build

# 5. Build Windows x64 NSIS Installer
npx tauri build --bundles nsis
```
