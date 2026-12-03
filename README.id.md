<p align="center">
  <img src="src-tauri/icons/icon.svg" width="96" height="96" alt="Logo ArchivePeak" />
</p>

<h1 align="center">ArchivePeak</h1>

<p align="center">
  <strong>Aplikasi Manajer Arsip Modern, Berkecepatan Tinggi, &amp; Mengutamakan Keamanan untuk Windows x64</strong><br/>
  Dibangun dengan <strong>Tauri v2 · Rust · React · TypeScript · Custom Design System</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <strong>Bahasa Indonesia</strong>
</p>

<p align="center">
  <a href="https://github.com/zypherianastrid/ArchivePeak/releases/latest">
    <img src="https://img.shields.io/badge/Unduh-Installer%20Windows%20x64-7C9CFF?style=for-the-badge&logo=windows" alt="Unduh Installer Windows x64" />
  </a>
  <img src="https://img.shields.io/badge/Tauri-v2-24C8D8?style=for-the-badge&logo=tauri" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Rust-Engine%20Native-DEA584?style=for-the-badge&logo=rust" alt="Rust Core" />
  <img src="https://img.shields.io/badge/GPU-OpenCL%20%2B%20CUDA%20Hybrid-76B900?style=for-the-badge&logo=nvidia" alt="GPU Hybrid" />
</p>

---

## Ringkasan

**ArchivePeak** adalah software pengelola arsip desktop untuk Windows x64 yang dirancang untuk kecepatan tinggi dan UI tetap responsif pada file besar. Seluruh proses I/O file, kompresi, ekstraksi, kriptografi, checksum, serta komputasi GPU berjalan di backend native Rust, sedangkan antarmuka React + TypeScript hanya menerima path, konfigurasi, dan progres melalui Tauri IPC.

### Fitur Utama

- **Mini-Window Cepat Ala WinRAR**: Klik ganda berkas `.zip`, `.rar`, `.7z`, `.7zip`, `.iso`, dan arsip lain langsung membuka jendela ringkas dengan ekstraksi otomatis ke folder bernama sama di sebelah file aslinya.
- **Dukungan Penuh `.iso` &amp; `.rar`**:
  - **ISO 9660 + Joliet (UTF-16BE)**: Membuat, mengonversi, menggabung, menjelajah, pratinjau, uji integritas, dan mengekstrak image `.iso` secara native di Rust.
  - **RAR4 / RAR5 &amp; Multi-Volume**: Jelajah, pratinjau, uji integritas, dan ekstrak `.rar`, `.part1.rar`, `.part01.rar`, serta volume `.r00` lengkap dengan restorasi stempel waktu MS-DOS (plus opsi `Rar.exe` jika WinRAR terpasang).
- **Arsitektur Engine Multi-Codec Performa Tinggi**:
  - **`zlib-rs` SIMD** (`AVX2`, `SSE4.2`, `PCLMULQDQ` CRC32) untuk ZIP Deflate, GZIP, dan TAR.GZ.
  - **Parallel Pipelined ZIP** (`std::thread::scope` + lock-free work stealing + antrean bounded `crossbeam_channel` + `raw_copy_file`) dilengkapi **Smart Auto-Store** berbasis magic bytes &amp; probe entropi Zstd.
  - **Zstandard Multi-thread (`zstdmt`)**, **LZ4**, **7z LZMA2**, **TAR.***, dan **ASAR**.
  - **Optimalisasi Storage Windows**: `FILE_FLAG_SEQUENTIAL_SCAN`, pooling buffer `512 KiB – 2 MiB`, `DirCache`, pembuatan file langsung berprealokasi NTFS (`FastExtractFile`), serta `JobContext` lock-free.
- **Akselerasi Hardware Hybrid CPU + GPU**:
  - Deteksi GPU runtime untuk **NVIDIA CUDA Driver (`nvcuda.dll`)**, **OpenCL (`OpenCL.dll`)**, **Vulkan (`vulkan-1.dll`)**, **DXGI (`dxgi.dll`)**, dan loader dinamis **NVIDIA nvCOMP (`nvcomp64*.dll`)**.
  - Kernel komputasi **OpenCL C99 GPU** untuk kalkulasi histogram byte &amp; entropi paralel langsung di GPU beserta benchmark PCIe/VRAM, dipadukan dengan **Adaptive CPU+GPU Scheduler**, pengatur batas VRAM (`25%–90%`), serta **Automatic CPU Fallback**.
- **Keamanan Berlapis**:
  - Proteksi Zip Slip (`sanitize_entry_path`, `resolve_safe_destination`), pemblokiran symlink keluar folder, `BombGuard`, enkripsi AES-256-GCM + Argon2id (`Zeroizing`), **tanda tangan Ed25519 `.apsig`**, Cascade Vault (`.apvault`), dan propagasi **Mark-of-the-Web (`Zone.Identifier`)**.
- **Animasi Halus &amp; Aksesibel**:
  - Transisi dropdown lembut (`ap-dropdown-in/out`), toggle spring, kontrol keyboard penuh (`Ctrl+K`), tema Dark/Light, dan dukungan `prefers-reduced-motion`.

---

## Tangkapan Layar

<table>
  <tr>
    <td align="center"><strong>Buat Arsip &amp; Preset Performa</strong></td>
    <td align="center"><strong>Ekstrak Cerdas &amp; Proteksi Keamanan</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/01-create-archive.png" alt="Buat Arsip" width="100%"/></td>
    <td><img src="docs/screenshots/02-extract-archive.png" alt="Ekstrak Arsip" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Browser Arsip Dual-Pane (Arsip ↔ Lokal)</strong></td>
    <td align="center"><strong>Mini-Window Ekstraksi Cepat</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/03-browse-dual-pane.png" alt="Browser Dual Pane" width="100%"/></td>
    <td><img src="docs/screenshots/08-mini-window.png" alt="Mini Window" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Benchmark Engine &amp; Uji Kernel GPU</strong></td>
    <td align="center"><strong>Pengaturan Hybrid CPU + GPU</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/04-tools-benchmark-gpu.png" alt="Benchmark & Kernel GPU" width="100%"/></td>
    <td><img src="docs/screenshots/06-settings-gpu-accel.png" alt="Pengaturan Akselerasi GPU" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Ed25519 Signing &amp; Cascade Vault</strong></td>
    <td align="center"><strong>Antrean Transfer Real-Time</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/05-tools-security.png" alt="Alat Keamanan" width="100%"/></td>
    <td><img src="docs/screenshots/07-queue-transfers.png" alt="Antrean Transfer" width="100%"/></td>
  </tr>
</table>

---

## Format Arsip yang Didukung

| Format | Jelajah &amp; Pratinjau | Ekstrak &amp; Uji | Buat Arsip | Konversi / Edit | Keterangan |
|---|:---:|:---:|:---:|:---:|---|
| **`.zip`** | Ya | Ya | Ya | Ya | SIMD Paralel (`zlib-rs` / Zstd / Bzip2 / Store), AES-256, Smart Auto-Store |
| **`.7z` / `.7zip`** | Ya | Ya | Ya | Target konversi | LZMA2, solid archive, AES-256 + enkripsi nama file, split `.001` |
| **`.iso`** | Ya | Ya | Ya | Target konversi | Pembaca &amp; penulis ISO 9660 + Joliet (UTF-16BE) murni Rust |
| **`.rar` / `.r00` / `.partN.rar`** | Ya | Ya | CLI Opsional | — | Ekstraksi &amp; multi-volume RAR4/RAR5 bawaan; pembuatan delegasi ke `Rar.exe` bila terpasang |
| **`.tar`, `.tar.gz`, `.tar.bz2`, `.tar.xz`, `.tar.zst`** | Ya | Ya | Ya | Ya | Multi-thread `zstdmt` + `zlib-rs` SIMD |
| **`.gz`, `.bz2`, `.xz`, `.zst`, `.lz4`** | Ya | Ya | Ya | — | Kompresi berkas tunggal + split `.001` |
| **`.asar`** | Ya | Ya | — | — | Inspeksi, uji integritas, dan ekstraksi paket Electron ASAR |

---

## Hasil Benchmark Engine (Before vs After)

Diukur pada build Release (`opt-level = 3`, `lto = "fat"`, `codegen-units = 1`) menggunakan [`perf_bench.rs`](src-tauri/examples/perf_bench.rs) pada Windows x64 (8 Logical CPU). Rincian lengkap tersedia di [`PERFORMANCE_REPORT.md`](PERFORMANCE_REPORT.md).

| Beban Kerja | Baseline Buat / Proses | Setelah Optimasi Buat / Proses | Peningkatan | Baseline Ekstrak | Setelah Optimasi Ekstrak | Peningkatan |
|---|---:|---:|---:|---:|---:|---:|
| **ZIP Deflate 32 MiB** | 472.0 ms (67.8 MB/s) | **205.7 ms (155.5 MB/s)** | **2.29x** | 82.2 ms (389.1 MB/s) | **76.4 ms (419.1 MB/s)** | **1.08x** |
| **ZIP Mixed 48 MiB (Smart Auto-Store)** | 1450.2 ms (33.1 MB/s) | **136.7 ms (351.2 MB/s)** | **10.61x** | 89.4 ms (537.0 MB/s) | **65.1 ms (737.0 MB/s)** | **1.37x** |
| **TAR.ZST Auto 32 MiB** | 515.4 ms (62.1 MB/s) | **140.4 ms (228.0 MB/s)** | **3.67x** | 58.7 ms (545.5 MB/s) | **58.2 ms (549.9 MB/s)** | **1.01x** |
| **TAR.GZ 32 MiB** | 450.8 ms (71.0 MB/s) | **198.6 ms (161.1 MB/s)** | **2.27x** | 65.9 ms (485.8 MB/s) | **56.4 ms (567.6 MB/s)** | **1.17x** |
| **ZIP 2,000 File Kecil** | 547.5 ms | **302.0 ms** | **1.81x** | 3174.3 ms | **1062.8 ms** | **2.99x** |
| **Checksum 7-Algoritma 32 MiB** | 418.2 ms (76.5 MB/s) | **281.9 ms (113.5 MB/s)** | **1.48x** | — | — | — |

---

## Unduh Installer (Windows 64-bit)

Unduh installer resmi 64-bit (NSIS) dari [**GitHub Releases (`v1.0.0`)**](https://github.com/zypherianastrid/ArchivePeak/releases/latest):

- **`ArchivePeak_1.0.0_x64-setup.exe`** (`Windows 10 / 11 x86_64`)

> Catatan Akselerasi GPU: Deteksi CUDA Driver &amp; OpenCL, pre-screening/benchmark entropi di GPU, dan manajemen batas VRAM berjalan otomatis pada GPU yang mendukung. Kompresi stream lossless penuh di GPU via NVIDIA nvCOMP aktif otomatis apabila `nvcomp64*.dll` diletakkan di sebelah `archivepeak.exe` atau di `%CUDA_PATH%\bin`; bila belum terpasang, ArchivePeak beralih mulus ke CPU SIMD (`zlib-rs` AVX2 + `zstdmt`).

---

## Build dari Source Code

```powershell
# 1. Instal dependensi frontend
npm install

# 2. Jalankan seluruh uji backend Rust (90 test)
cd src-tauri
cargo test --quiet
cd ..

# 3. Typecheck & build frontend
npm run build

# 4. Build Installer Windows 64-bit (.exe)
npx tauri build --bundles nsis
```
