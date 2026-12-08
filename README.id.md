<p align="center">
  <img src="src-tauri/icons/icon.svg" width="96" height="96" alt="Logo ArcPress" />
</p>

<h1 align="center">ArcPress</h1>

<p align="center">
  <strong>Aplikasi Manajer Arsip Modern, Berkecepatan Tinggi, &amp; Mengutamakan Keamanan untuk Windows x64</strong><br/>
  Dibangun dengan <strong>Tauri v2 · Rust · React · TypeScript · Custom Design System</strong>
</p>

<p align="center">
  <a href="README.md">English</a> | <strong>Bahasa Indonesia</strong>
</p>

<p align="center">
  <a href="https://github.com/zypherianastrid/ArcPress/releases/latest">
    <img src="docs/badges/release-v1.6.0-id.svg" alt="Unduh Installer Windows x64 v1.6.0" />
  </a>
  <img src="docs/badges/tauri-v2.svg" alt="Tauri v2" />
  <img src="docs/badges/rust-engine-id.svg" alt="Rust Core" />
  <img src="docs/badges/gpu-hybrid.svg" alt="GPU Hybrid" />
</p>

---

## Ringkasan

**ArcPress** adalah software pengelola arsip desktop untuk Windows x64 yang dirancang untuk kecepatan tinggi dan UI tetap responsif pada file besar. Seluruh proses I/O file, kompresi, ekstraksi, kriptografi, checksum, serta komputasi GPU berjalan di backend native Rust, sedangkan antarmuka React + TypeScript berkomunikasi secara asinkron melalui Tauri IPC.

### Fitur Utama (v1.6.0)

- **Redesign Total UI/UX — Dark Graphite &amp; Aksen Sky Cyan (v1.6.0)**:
  - **Estetika Dark Graphite Presisi**: Tema default Dark Graphite (`#141415` ruang kerja, `#0F0F10` bilah judul `36px` / sidebar `224px` / statusbar `28px` monospace, `#19191B` kartu, `#232325` kontrol tinggi, border tipis `#2B2B2E`) dipadukan aksen **Sky Cyan** (`#38BDF8`) serta dukungan penuh **Light Mode** adaptif (logo TitleBar beralih otomatis antara Dark &amp; Light).
  - **Tipografi Offline Terintegrasi**: Memuat **Wix Madefor Display**, **Instrument Sans**, dan **Spline Sans Mono** secara lokal melalui Fontsource agar seluruh angka `tabular-nums`, path, dan hash tampil tajam tanpa ketergantungan jaringan.
  - **Alur Kerja Terpadu di Semua Layar**: Layout split 12-kolom di Buat Arsip lengkap dengan estimator ukuran hijau &amp; skala kecepatan, pintasan `Jelajahi isi` di Ekstrak, header panel OS/Arsip berbingkai dengan CRC32 aksen cyan di Dual-Pane, Antrian dengan tombol `Jeda semua` / `Buka folder` &amp; warna status bar progres, kartu Checksum berdivider hairline + tombol `Salin` &amp; `Tempel` Ed25519, indikator `Tersimpan otomatis` &amp; versi `v1.6.0` di Pengaturan, serta tampilan ringkas Mini-Window / Batch (`axe_serious_critical: 0`, lulus 20/20 test E2E).
- **Rebrand Total ArcPress &amp; Ikon Utama Light Adaptif (v1.5.0)**:
  - **Rebrand Menyeluruh**: Nama aplikasi desktop, installer, ekstensi Explorer Windows 11, dan dokumentasi beralih penuh ke **ArcPress** (`ArcPress_1.5.0_x64-setup.exe`).
  - **Ikon Utama Light + Switch Dark di Pengaturan**: Memakai `Arc-Press-Light.svg` sebagai ikon utama aplikasi, `.exe`/installer, favicon, dan tampilan default, sementara ikon gelap hanya dipakai pada TitleBar saat mode **Dark** diaktifkan di tab **Pengaturan**.
- **Redesign UI/UX `/unslop` &amp; Antarmuka Lebih Ringkas (v1.5.0)**:
  - **Bersih &amp; Bebas Tabrakan Layout**: Menghapus subjudul tab di TitleBar, Command Palette, Showcase UI, dropdown Metode kompresi, dan tab Benchmark; menambah scroll internal di panel Ekstrak agar tidak bertabrakan dengan footer; menyusun seluruh 5 format (`7z`, `ZIP`, `RAR`, `TAR.ZST`, `TAR.GZ`) dalam 1 baris sejajar; menyembunyikan meter password saat kosong; memisahkan empty state tenang dari area dropzone; menegaskan satu CTA primer per layar; menerapkan angka monospace `tabular-nums`; serta merapikan layout responsif `800×500`.
- **Eksekusi Otomatis Sekali Klik di Mini-Window dari Klik Kanan Explorer (v1.4.0)**:
  - **Extract Here & Extract Here (Smart) Instan**: Klik kanan satu atau banyak file arsip lalu pilih **Extract Here** atau **Extract Here (Smart / Separate)** kini langsung membuka Mini-Window ringkas (`620×340` tunggal / `660×460` batch) dan **otomatis menjalankan ekstraksi** tanpa perlu klik berulang kali.
  - **Quick Compress Langsung Jalan**: Memilih **Compress to `.zip` / `.7z` / `.rar` / `.tar.zst`** langsung membuka Mini-Window dengan ukuran presisi dan mengeksekusi kompresi secara otomatis.
- **Ekstraksi & Kompresi Batch Halus Tanpa Lag Windows (v1.3.0)**:
  - **Antrean Batch Sekuensial**: `BatchExtractView`, `ExtractView`, dan `QuickCompressView` mengeksekusi antrean batch satu per satu (`extractArchiveJobAndWait` / `createArchiveJobAndWait`) agar CPU/disk/Windows Defender tidak kewalahan bersamaan.
  - **Throttling Worker & Cache Direktori Aman**: Arsip dengan ribuan file kecil (`>= 128` entri, rata-rata `< 64 KiB`) membatasi worker ekstraksi (`2–4` thread) pada prioritas `THREAD_PRIORITY_BELOW_NORMAL`, melewati probe driver GPU yang tidak perlu saat ekstraksi ZIP, serta menggunakan cache direktori terverifikasi (`resolve_safe_destination_cached`), mempercepat ekstraksi `2,000 File Kecil` menjadi **498.4 ms** (`6.37x` vs baseline).
- **Peningkatan Aksesibilitas, Target Klik & Kualitas Kode (v1.3.0)**:
  - Kontras warna WCAG 2 AA penuh (termasuk penyesuaian otomatis warna aksen Windows di tema Dark/Light), struktur ARIA `table -> rowgroup -> row` yang valid, target klik `>= 28px` di semua kontrol, subtitle TitleBar mode compact yang sesuai, lencana versi di tab Pengaturan, serta **0** warning kompilasi maupun `clippy -- -D warnings`.

- **Desain Light-Shell Bersih &amp; Warna Aksen Windows Dinamis**:
  - Latar *soft-slate* (`#F6F7F9`), kartu putih beradius halus (`16px`–`20px`), tombol dan kontrol segmen berbentuk pill, bilah judul `48px` minimalis, serta sinkronisasi **Warna Aksen Windows Otomatis** mengikuti warna wallpaper/DWM (`#2A6F97` *steel-blue* sebagai fallback).
- **Kompresi Batch & Ekstraksi Batch Multi-Seleksi dari Klik-Kanan Explorer**:
  - **Batch Quick Compress (Arsip Terpisah per Item)**: Pilih banyak file atau folder sekaligus di Windows Explorer, klik kanan **ArcPress → Compress each to `.zip` / `.7z` / `.rar` / `.tar.zst`**, lalu kompres masing-masing menjadi arsip terpisah di tempat (atau gabungkan via `Add N items to archive...`).
  - **Ekstraksi Batch**: Pilih banyak arsip lalu jalankan **Batch Extract Here**, **Batch Extract to separate folders**, atau **Batch Extract files...** dengan penggabungan multi-seleksi lintas proses (`MultiSelectModel=Player` > 15 item & `IExplorerCommand` Windows 11).
- **Mini-Window Instan Tanpa Kedipan Putih (Zero White Flash)**: Klik ganda berkas `.zip`, `.rar`, `.7z`, `.7zip`, `.iso`, maupun arsip multi-part langsung menampilkan jendela ringkas yang sudah terukur rapi sebelum tampil di layar, lengkap dengan folder ekstrak otomatis di sebelah berkas asli.
- **Buat `.rar` (RAR5) Native Tanpa WinRAR &amp; Dukungan Penuh `.iso`**:
  - **Penulis &amp; Pembaca RAR5 Bawaan**: Membuat berkas `.rar` (RAR5 Store + CRC32 + stempel waktu Unix) secara native di Rust **tanpa WinRAR (`Rar.exe`), termasuk saat WinRAR terpasang**, beserta jelajah, pratinjau, uji integritas, dan ekstraksi RAR4/RAR5.
  - **ISO 9660 + Joliet (UTF-16BE)**: Membuat, mengonversi, menggabung, menjelajah, pratinjau, uji integritas, dan mengekstrak image `.iso` secara native di Rust.
- **Dukungan Penuh Arsip Multi-Part &amp; 7z ARM64**:
  - **7z Modern (`sevenz-rust2`)**: Mendukung `LZMA2`, filter **ARM64 (`0x0A`)**, `BCJ/BCJ2`, `PPMd`, `BZip2`, `Deflate`, `Zstd`, `LZ4`, `Brotli`, dan AES-256 (termasuk paket seperti WSA Magisk ARM64).
  - **Split Volume Lengkap**: Buka dan ekstrak dari part mana saja (`.001`–`.9999`, PKZIP `.z01`+`.zip`, `.partN.rar`, `.r00`+, byte-split `.rar.001`) serta deteksi format otomatis via magic bytes untuk `.001` tanpa ekstensi.
- **Menu Klik-Kanan Folder Langsung Kompres di Tempat**:
  - Integrasi menu konteks Explorer untuk folder &amp; file dengan aksi cepat **Compress to `.zip`**, **`.7z`**, **`.rar`**, dan **`.tar.zst`** langsung di folder yang sama menggunakan jendela ringkas Quick Compress.
- **Light Mode Default &amp; Warna Aksen Windows Otomatis**:
  - Menggunakan **Light Mode** sebagai default dan sinkronisasi **Warna Aksen Windows Otomatis** dari DWM (`HKCU\Software\Microsoft\Windows\DWM`), mendukung mode Dark/Sistem dan `prefers-reduced-motion`.
- **Arsitektur Engine Multi-Codec Performa Tinggi**:
  - **`zlib-rs` SIMD** (`AVX2`, `SSE4.2`, `PCLMULQDQ` CRC32), **Parallel Pipelined ZIP** dengan **Smart Auto-Store**, `zstdmt`, `FastExtractFile` (prealokasi NTFS), serta `JobContext` lock-free.
- **Akselerasi Hardware Hybrid CPU + GPU**:
  - Deteksi GPU runtime (**NVIDIA CUDA**, **OpenCL**, **Vulkan**, **DXGI**, dan **NVIDIA nvCOMP**), kernel **OpenCL C99 GPU** untuk kalkulasi entropi paralel, **Adaptive CPU+GPU Scheduler**, serta **Automatic CPU Fallback**.
- **Keamanan Berlapis**:
  - Proteksi Zip Slip (`sanitize_entry_path`, `resolve_safe_destination`), pemblokiran symlink, `BombGuard`, AES-256-GCM + Argon2id, **tanda tangan Ed25519 `.apsig`**, Cascade Vault (`.apvault`), serta **Mark-of-the-Web (`Zone.Identifier`)**.

---

## Tangkapan Layar

<table>
  <tr>
    <td align="center"><strong>Buat Arsip (Dark Graphite &amp; RAR5 Native)</strong></td>
    <td align="center"><strong>Ekstrak Arsip &amp; Ekstrak Cerdas</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/01-create-archive.png" alt="Buat Arsip" width="100%"/></td>
    <td><img src="docs/screenshots/02-extract-archive.png" alt="Ekstrak Arsip" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Mini-Window Ekstraksi Cepat</strong></td>
    <td align="center"><strong>Quick Compress dari Klik-Kanan Folder</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/08-mini-window.png" alt="Mini Window" width="100%"/></td>
    <td><img src="docs/screenshots/09-quick-compress.png" alt="Quick Compress Folder" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Batch Quick Compress (Arsip Terpisah per Item)</strong></td>
    <td align="center"><strong>Batch Extract (Ekstrak Banyak Arsip Sekaligus)</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/10-batch-compress.png" alt="Batch Quick Compress" width="100%"/></td>
    <td><img src="docs/screenshots/11-batch-extract.png" alt="Batch Extract" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Browser Arsip Dual-Pane (Arsip ↔ Lokal)</strong></td>
    <td align="center"><strong>Dark Graphite, Sky Cyan &amp; Pengaturan GPU</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/03-browse-dual-pane.png" alt="Browser Dual Pane" width="100%"/></td>
    <td><img src="docs/screenshots/06-settings-gpu-accel.png" alt="Pengaturan Akselerasi GPU" width="100%"/></td>
  </tr>
  <tr>
    <td align="center"><strong>Checksum &amp; Hasher Multi-Algoritma</strong></td>
    <td align="center"><strong>Ed25519 Signing &amp; Cascade Vault</strong></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/04-tools-checksum.png" alt="Checksum & Hasher" width="100%"/></td>
    <td><img src="docs/screenshots/05-tools-security.png" alt="Alat Keamanan" width="100%"/></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><strong>Antrean Transfer Real-Time</strong></td>
  </tr>
  <tr>
    <td align="center" colspan="2"><img src="docs/screenshots/07-queue-transfers.png" alt="Antrean Transfer" width="82%"/></td>
  </tr>
</table>

---

## Format Arsip yang Didukung

| Format | Jelajah &amp; Pratinjau | Ekstrak &amp; Uji | Buat Arsip | Konversi / Edit | Keterangan |
|---|:---:|:---:|:---:|:---:|---|
| **`.zip` / `.z01`** | Ya | Ya | Ya | Ya | SIMD Paralel (`zlib-rs` / Zstd / Bzip2 / Store), AES-256, Smart Auto-Store, split `.z01`+`.zip` |
| **`.7z` / `.7zip`** | Ya | Ya | Ya | Target konversi | `sevenz-rust2` LZMA2, ARM64 `0x0A`/BCJ/PPMd/Brotli, AES-256 + enkripsi nama file, split `.001` |
| **`.rar` / `.r00` / `.partN.rar`** | Ya | Ya | **RAR5 Native** | — | **Selalu memakai RAR5 native tanpa WinRAR**, mendukung RAR4/5 &amp; split `.rar.001` |
| **`.iso`** | Ya | Ya | Ya | Target konversi | Pembaca &amp; penulis ISO 9660 + Joliet (UTF-16BE) murni Rust |
| **`.tar`, `.tar.gz`, `.tar.bz2`, `.tar.xz`, `.tar.zst`** | Ya | Ya | Ya | Ya | Multi-thread `zstdmt` + `zlib-rs` SIMD |
| **`.gz`, `.bz2`, `.xz`, `.zst`, `.lz4`** | Ya | Ya | Ya | — | Kompresi berkas tunggal + split `.001` &amp; deteksi magic bytes |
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
| **ZIP 2,000 File Kecil** | 547.5 ms | **302.0 ms** | **1.81x** | 3174.3 ms | **498.4 ms** | **6.37x** |
| **Checksum 7-Algoritma 32 MiB** | 418.2 ms (76.5 MB/s) | **281.9 ms (113.5 MB/s)** | **1.48x** | — | — | — |

---

## Unduh Installer (Windows 64-bit)

Unduh installer resmi 64-bit (NSIS) berikon ArcPress beserta registrasi menu klik-kanan Explorer dari [**GitHub Releases (`v1.6.0`)**](https://github.com/zypherianastrid/ArcPress/releases/tag/v1.6.0):

- **`ArcPress_1.6.0_x64-setup.exe`** (`Windows 10 / 11 x86_64`)

> Catatan Akselerasi GPU: Deteksi CUDA Driver &amp; OpenCL, pre-screening/benchmark entropi di GPU, dan manajemen batas VRAM berjalan otomatis pada GPU yang mendukung. Kompresi stream lossless penuh di GPU via NVIDIA nvCOMP aktif otomatis apabila `nvcomp64*.dll` diletakkan di sebelah `arcpress.exe` atau di `%CUDA_PATH%\bin`; bila belum terpasang, ArcPress beralih mulus ke CPU SIMD (`zlib-rs` AVX2 + `zstdmt`).

---

## Build dari Source Code

```powershell
# 1. Instal dependensi frontend
npm install

# 2. Build shell extension DLL Windows 11
cd src-tauri\shell-ext
cargo build --release
cd ..\..

# 3. Jalankan seluruh uji backend Rust (108 test)
cd src-tauri
cargo test --lib
cd ..

# 4. Typecheck & build frontend
npm run build

# 5. Build Installer Windows 64-bit (.exe)
npx tauri build --bundles nsis
```
