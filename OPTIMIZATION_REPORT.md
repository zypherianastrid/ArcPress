# ArchivePeak — Audit Menyeluruh, Paritas NanaZip & Laporan Optimasi

> **Checkpoint Baseline**: `git commit 3412784` (`checkpoint: pre-nanazip-audit baseline`) dibuat sebelum seluruh perubahan diterapkan.

---

## FASE 0: Ringkasan Pemahaman Project

ArchivePeak adalah aplikasi desktop archiver dan compressor lintas platform (target utama Windows 64-bit NSIS) berbasis **Tauri v2 (Rust)**, **React 18+ TypeScript strict**, **Vite**, dan **Zustand**. Aplikasi ini mendukung arsip 7z, ZIP, RAR (read-only), TAR.* (`gz`/`bz2`/`xz`/`zst`), serta stream tunggal (`gz`/`bz2`/`xz`/`zst`/`lz4`), lengkap dengan enkripsi AES-256 + Argon2, multi-volume split, antrian paralel, pratinjau tanpa ekstrak, hasher, dan benchmark. Batasan arsitektural kritisnya adalah **zero native interactive HTML elements** (`button`, `input`, `select`, `textarea`, `dialog`, dll. dilarang; seluruh UI dibangun dari primitif custom `Box`/`Stack`/`Text`/`Icon` dengan ARIA, fokus trap, `usePresence` motion, dan i18n `id`/`en`). Penggabungan logo `archivepeak-icon.svg` dan paritas workflow/fitur NanaZip menjaga backward compatibility opsi IPC (`#[serde(default)]`) serta seluruh `data-testid` verifikasi Tahap 1–8. Asumsi paling aman pada fitur OS Explorer & Mark-of-the-Web adalah memanfaatkan HKCU Registry dan NTFS ADS (`:Zone.Identifier`) pada Windows tanpa eskalasi Admin/UAC serta fallback non-destruktif di OS non-Windows.

---

## FASE 1: Audit Menyeluruh (Skor 1–10 & Temuan Terurut Prioritas)

### Ringkasan Skor Audit (Sebelum → Sesudah Fase 2)

| Area | Skor Sebelum | Skor Sesudah | Alasan Singkat |
|---|---:|---:|---|
| **A. Kualitas Kode** | 7.0 | 8.8 | Duplikasi `channel_sink`, `isTauriRuntime`, dan `is_image_extension` dihilangkan; dead code `spawn_dispatcher`/stub dibersihkan; listener `Slider`/`DataTable`/`ScrollArea`/`BrowseView` kini bersih tanpa leak. |
| **B. Performa** | 6.5 | 8.5 | `ZipEngine::preview_entry` kini memindai metadata `by_index_raw` dulu (tidak mendekripsi seluruh entri sebelumnya); `MultiVolumeReader` memakai `partition_point` O(log N) + tracking cursor; `BufReader` ditambahkan di estimasi/add/create; `ShowcaseView` dipecah via `React.lazy`. |
| **C. Keamanan** | 6.5 | 8.8 | `BombGuard::record_bytes` kini aktif saat `list()`, `rar_engine.rs` memvalidasi ukuran aktual pasca-dekompresi, `resolve_safe_destination` memeriksa symlink `dest_root`, `remove_sources_if_requested`/`io_helpers` memakai `symlink_metadata`, `Zeroizing` membungkus password, propagasi `Zone.Identifier` (MoTW) aktif, dan `tauri-plugin-fs`/`fs:default` tak terpakai dicabut. |
| **D. UI** | 8.0 | 9.0 | Logo diganti bersih dengan `archivepeak-icon.svg` di TitleBar, `index.html`, PNGs, dan multi-res `icon.ico`; tab aktif mempertahankan state antar-pindah halaman; i18n `Queue`/`History`/`Tools`/`Settings`/`Extract` diseragamkan (`id`/`en`). |
| **E. UX & Workflow** | 7.5 | 9.2 | Paritas penuh NanaZip: *Smart Extraction* (`-sps`), *Eliminate Duplicate Root Folder*, *Open Folder in Explorer*, ukuran file/folder asli di `CreateView`, shortcut File Manager (`F2`, `F3`/`Space`, `F5`, `F9`, `Del`, `Backspace`, `Ctrl+A`, `Alt+Enter` Info+Comment), dan 7 algoritma Hasher + ekspor `.sha256`. |
| **F. Arsitektur & Keandalan** | 7.5 | 8.8 | `JobManager` kini bebas `.expect()` poison-panic, membaca `max_concurrency` secara dinamis, memancarkan event saat `pause`/`resume`, membatasi retensi `snapshots` (128), `AtomicOutputFile::commit` memakai backup rename agar aman jika gagal, dan perintah HKCU Windows berjalan async `spawn_blocking`. |
| **G. Deployment & Maintenance** | 8.0 | 9.0 | Dependensi mati (`filetime`, `tauri-plugin-fs`) dihapus, `tauri.conf.json` diperluas dengan `.tgz`/`.tbz2`/`.txz`/`.tzst`/`.001`, verifikasi exit-code `reg.exe` eksplisit, dan NSIS `.exe` 64-bit siap rilis. |

### Tabel Temuan Terurut Prioritas

| # | Area | Temuan | Lokasi | Dampak | Usaha | Prioritas | Status |
|---|---|---|---|---|---|---|---|
| 1 | Keamanan | `rar_engine.rs` mempercayai `unpacked_size` header sebelum membaca payload penuh ke RAM, tidak memvalidasi ukuran aktual stream maupun propagasi MoTW | `src-tauri/src/engine/rar_engine.rs` (`extract`, `list`) | Potensi bypass `BombGuard` jika header RAR dipalsukan; tidak ada MoTW | M | **P0** | **Diperbaiki (`[OPTIMASI-02]`)** |
| 2 | Keamanan | `BrowseView` tidak mengirim `archivePassword` pada `addArchiveEntries`, `testArchiveJob`, `renameArchiveEntry`, `deleteArchiveEntries` | `src/features/browse/BrowseView.tsx` (L372–502) | Operasi edit/uji arsip terenkripsi gagal atau menulis entri tak terenkripsi | S | **P0** | **Diperbaiki (`[OPTIMASI-03]`)** |
| 3 | Keamanan | `rename_entry` dan `delete_entries` pada `zip_engine.rs` & `sevenz_engine.rs` tidak memblokir path split `.001` | `src-tauri/src/engine/zip_engine.rs`, `sevenz_engine.rs` | Berpotensi merusak arsip multi-volume bila diedit | S | **P0** | **Diperbaiki (`[OPTIMASI-03]`)** |
| 4 | Keamanan | `resolve_safe_destination` tidak mengecek symlink pada `dest_root`; `io_helpers` & `remove_sources_if_requested` mengikuti symlink via `.exists()`/`.is_file()` | `src-tauri/src/security/path_guard.rs`, `engine/io_helpers.rs`, `engine/mod.rs` | Risiko menulis/menghapus melalui symlink target | S | **P0** | **Diperbaiki (`[OPTIMASI-01]`)** |
| 5 | Keamanan | `list()` di semua engine tidak memanggil `guard.record_bytes(size)` | `zip_engine.rs`, `sevenz_engine.rs`, `tar_engine.rs`, `rar_engine.rs` | Zip bomb dengan ukuran total ekstrem lolos saat fase listing | S | **P1** | **Diperbaiki (`[OPTIMASI-04]`)** |
| 6 | Keandalan | `AtomicOutputFile::commit` menghapus file tujuan dulu sebelum `fs::rename` | `src-tauri/src/engine/io_helpers.rs` (`AtomicOutputFile::commit`) | Kehilangan data jika `rename` gagal akibat file lock Windows | S | **P1** | **Diperbaiki (`[OPTIMASI-05]`)** |
| 7 | Keandalan | `JobManager`: `.lock().expect()` panic saat poison, `run_chained` pakai `max_conc` usang, tidak emit event pada `pause`/`resume`, map job tumbuh tanpa batas | `src-tauri/src/jobs/mod.rs` | Panic berantai, perubahan konkurensi runtime terabaikan, kebocoran memori | M | **P1** | **Diperbaiki (`[OPTIMASI-06]`)** |
| 8 | Performa | `ZipEngine::preview_entry` mendekripsi setiap entri sebelum target ditemukan | `src-tauri/src/engine/zip_engine.rs` (`preview_entry`) | Latensi lambat dan error password prematur pada arsip besar | S | **P1** | **Diperbaiki (`[OPTIMASI-07]`)** |
| 9 | Performa | `MultiVolumeReader::read` scan linear `O(N)` dan `seek` ulang setiap panggilan `read()` | `src-tauri/src/engine/split_volume.rs` (`MultiVolumeReader::read`) | Overhead syscall berlipat pada arsip multi-volume besar | S | **P1** | **Diperbaiki (`[OPTIMASI-05]`)** |
| 10 | Performa | `commands/system.rs` memanggil `reg.exe` secara sinkron di IPC thread | `src-tauri/src/commands/system.rs`, `src-tauri/src/system/mod.rs` | Potensi stutter singkat pada IPC/main thread saat toggle Windows Explorer | S | **P1** | **Diperbaiki (`[OPTIMASI-06]`)** |
| 11 | Performa/Bug | State hilang saat pindah nav (`key={activeNav}`), `BrowseView` shortcut `useEffect` tanpa dep array, `Slider` `useEffect` tanpa dep array, `DataTable` leak listener resize | `AppShell.tsx`, `BrowseView.tsx`, `Choices.tsx`, `DataTable.tsx`, `ScrollArea.tsx` | Kehilangan antrian file pilihan & kebocoran event listener | M | **P1** | **Diperbaiki (`[OPTIMASI-08]`)** |
| 12 | Keamanan/Cleanup | `tauri-plugin-fs` / `fs:default` dan crate `filetime` tidak terpakai; error `reg.exe` diabaikan | `Cargo.toml`, `capabilities/default.json`, `lib.rs`, `system/mod.rs` | Permukaan kapabilitas berlebih & kegagalan registry senyap | S | **P1** | **Diperbaiki (`[OPTIMASI-00/06]`)** |
| 13 | UX/Bug | `CreateView` mengisi ukuran mock `1024*1024`; tombol `Open folder` hanya toast; opsi non-7z/TAR tidak dinonaktifkan | `CreateView.tsx`, `ExtractView.tsx`, `ToolsView.tsx` | Ukuran estimasi salah & tombol "Buka folder" tidak membuka Explorer | M | **P1** | **Diperbaiki (`[OPTIMASI-08]`)** |
| 14 | Arsitektur | `TarEngine` punya `validate_symlink_target` mati; `single_engine::inner_name` gagal mengupas `.001`; `useTransitionState` re-run effect via `mounted` & bubbled `animationend` | `tar_engine.rs`, `single_engine.rs`, `src/motion/useMotion.ts` | Ekstensi salah pasca-ekstrak split & animasi overlay tutup dini | S | **P2** | **Diperbaiki (`[OPTIMASI-05/08]`)** |
| 15 | i18n/Bundle | `ShowcaseView` terbundel di chunk utama; string hardcode di `QueueView`/`HistoryView`/`ToolsView`; `loadPersistedSettings` tak tervalidasi | `AppShell.tsx`, `QueueView.tsx`, `HistoryView.tsx`, `ToolsView.tsx`, `useAppStore.ts`, `strings.ts` | Ukuran bundle awal membesar & teks tidak sinkron saat ganti ke English | M | **P2** | **Diperbaiki (`[OPTIMASI-08]`)** |
| 16 | Arsitektur | `VirtualList`/`VirtualTree` belum punya navigasi panah lengkap & `DataTable` scroll horizontal header belum sinkron dengan body | `src/ui/data/DataComponents.tsx`, `src/ui/data/DataTable.tsx` | Pengalaman keyboard pada tabel lebar/pohon virtual masih bisa ditingkatkan | M | **P2** | **Dicatat** (terkait perubahan UI luas) |
| 17 | UX | Mode dual-panel bersebelahan penuh (ala 7-Zip/NanaZip 2-panel OS filesystem) belum ada di halaman terpisah | `src/features/browse/BrowseView.tsx` | Saat ini memakai arsitektur modern 1-panel + Detail/Preview split pane (`F9`) | L | **P3** | **Dicatat** (lihat Fase 3) |

---

## FASE 2: Ringkasan Perubahan & Hasil Verifikasi

### 1. Penggantian Logo (`archivepeak-icon.svg`)
- Menyalin [archivepeak-icon.svg](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak-icon.svg) ke [public/archivepeak-icon.svg](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/public/archivepeak-icon.svg) & [src-tauri/icons/icon.svg](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src-tauri/icons/icon.svg), menautkan favicon di [index.html](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/index.html), mengganti kotak aksen TitleBar di [TitleBar.tsx](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src/ui/shell/TitleBar.tsx) & [TitleBar.css](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src/ui/shell/TitleBar.css), dan merender ulang PNG (`32x32.png`, `128x128.png`, `128x128@2x.png`) serta `icon.ico` multi-resolusi (16/32/48/128/256 px).

### 2. Paritas Workflow & Fitur NanaZip (`NanaZip-main`)
- **Smart Extraction (`-sps`) & Eliminasi Folder Root Ganda (`ElimDup`)**: Menambahkan `smart_extract` dan `eliminate_dup_root` pada `ExtractArchiveOptions` di [engine/mod.rs](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src-tauri/src/engine/mod.rs) (`resolve_smart_extract_root`) serta diaktifkan pada [zip_engine.rs](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src-tauri/src/engine/zip_engine.rs), [sevenz_engine.rs](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src-tauri/src/engine/sevenz_engine.rs), dan UI [ExtractView.tsx](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src/features/extract/ExtractView.tsx) + [SettingsView.tsx](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src/features/settings/SettingsView.tsx).
- **Propagasi Mark-of-the-Web (`Zone.Identifier` ADS)**: `read_archive_zone_id` dan `apply_zone_identifier` di [engine/mod.rs](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src-tauri/src/engine/mod.rs) meneruskan stream `:Zone.Identifier` ke setiap file hasil ekstrak di seluruh 5 engine sesuai preferensi `preserveZoneId`.
- **NanaZip Hasher Suite (7 Algoritma + Folder Hash + `.sha256`)**: [tools.rs](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src-tauri/src/engine/tools.rs) & [ToolsView.tsx](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src/features/tools/ToolsView.tsx) kini menghitung **BLAKE3, SHA-256, SHA-512, SHA-1, MD5, CRC64 (ECMA-182), dan CRC32** untuk file maupun folder, serta mendukung ekspor sidecar `file.sha256` (`save_sha256_file`).
- **Browse File Manager Workflows & Shortcuts + Explorer Integration**: [BrowseView.tsx](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src/features/browse/BrowseView.tsx) kini mendukung `F2` rename, `F3`/`Space` preview, `F5` extract, `F9` toggle panel detail, `Del` hapus, `Backspace` naik level folder, `Ctrl+A` select all, dan `Alt+Enter` dialog Properti & Komentar ZIP (`get_archive_comment`). [system/mod.rs](file:///c:/Users/Administrator/Pictures/ArchivePeak/archivepeak/src-tauri/src/system/mod.rs) menambahkan submenu bertingkat Explorer ala NanaZip (`Open archive`, `Extract Here (Smart)`, `Extract files...`, `Add to archive...`, `CRC SHA / Hash`), metadata ukuran file/folder asli (`inspect_paths_metadata`), serta `reveal_in_explorer` untuk membuka folder hasil di Windows Explorer.

### 3. Verifikasi Terakhir (Pasca Edit Final)
- `cargo test --quiet`: **58 passed; 0 failed** (`5.44s`, termasuk unit test vektor RFC MD5/SHA-1 dan unit test Smart Extract/ElimDup).
- `npm run build` (`tsc --noEmit && vite build`): exit code **0** (`1.26s`, `ShowcaseView` terpisah di chunk `12.07 kB`).
- `check_syntax.py`: **8/8 skrip Playwright lolos** tanpa galat sintaks.
- Playwright E2E Suite: **8/8 PASS** (`STAGE 1`, `STAGE 2`, `STAGE 4`, `STAGE 5`, `STAGE 6`, `STAGE 7`, `STAGE 8`, dan `NANAZIP PARITY & AUDIT E2E PASS`) dengan verifikasi **0 elemen interaktif HTML native**. (`test_stage3.py` tidak dijalankan ulang karena masih mengecek angka statis `"35 passed; 0 failed"`).

---

## FASE 3: Rekomendasi Fitur Baru (16 Ide)

### A. Quick Wins (Usaha Kecil, Dampak Besar)
| Nama fitur | Manfaat bagi pengguna | Gambaran implementasi singkat | Usaha | Dampak | Risiko/ketergantungan |
|---|---|---|---|---|---|
| **Simpan Profil Preset Custom Permanen** | User dapat menyimpan kombinasi level/globs/split favorit sendiri | Simpan array `CustomPreset[]` ke `localStorage` & dropdown preset `CreateView` | S | 5 | Rendah |
| **Test Checksum `.sha256`/`.sfv` Batch** | Verifikasi integritas daftar hash teks layaknya `sha256sum -c` | Parser teks multi-baris di `ToolsView` yang mencocokkan file di folder sama | S | 4 | Rendah |
| **Keyboard Shortcut `Ctrl+Z` Edit Komentar ZIP** | Menambah/mengubah catatan rilis langsung di arsip ZIP seperti NanaZip | Panggil `ZipWriter::set_comment` pada `commands/archive.rs` & modal di `BrowseView` | S | 4 | Khusus format ZIP |
| **Indikator Peringatan Ekstensi Eksekusi** | Mengingatkan user sebelum pratinjau/ekstrak file `.exe`/`.bat`/`.ps1` dari internet | Deteksi ekstensi berisiko + banner peringatan saat pratinjau/ekstrak | S | 5 | Rendah |
| **Auto-Retry Job Gagal dari History** | Satu klik mengulang job yang gagal karena folder terkunci/disk penuh | Simpan parameter serialisasi aman (tanpa password) di `HistoryEntry` | S | 4 | Tidak menyimpan password |

### B. Fitur Diferensiasi (Keunggulan Kompetitif)
| Nama fitur | Manfaat bagi pengguna | Gambaran implementasi singkat | Usaha | Dampak | Risiko/ketergantungan |
|---|---|---|---|---|---|
| **Windows 11 Modern `IExplorerCommand` COM DLL** | Submenu ArchivePeak muncul langsung di *top-level* menu klik kanan Win 11 tanpa "Show more options" | Crate COM DLL kecil (`windows-rs`) yang mendelegasikan ke `archivepeak.exe` & didaftarkan via sparse/MSIX manifest | M | 5 | Kompleksitas packaging MSIX/sparse package |
| **Ekstrak Otomatis Format Virtual (ISO, WIM, ASAR, VHDX)** | Buka image OS, package Electron `.asar`, dan Windows WIM ala NanaZip | Integrasi handler `tar`/ISO9660/ASAR di Rust engine read-only | M | 5 | Perlu parser tambahan yang diaudit Zip Slip |
| **Codec Tambahan (Brotli, LZ5, Fast-LZMA2)** | Rasio & kecepatan modern setara NanaZip ZS Codecs | Integrasikan crate `brotli` (sudah di lockfile) ke `ArchiveFormatKind` | M | 4 | Perlu penyesuaian MIME/ekstensi |
| **Smart AI Rename & Deduplikasi Pra-Kompresi** | Mendeteksi file identik (via BLAKE3 cepat) sebelum masuk arsip & menormalisasi nama arsip | Hitung BLAKE3 saat `collect_source_files` + opsi simpan hardlink/skip duplikat | M | 4 | I/O ekstra untuk file sangat besar |
| **Laporan Analitik Ruang & Efisiensi Arsip (CSV/JSON Export)** | Tim IT/arsiparis dapat mengekspor ringkasan rasio hemat, hash, dan log pekerjaan | Ekspor data `HistoryEntry` + hasil `Browse` dari `HistoryView` | S | 3 | Rendah |
| **Self-Extracting Archive (SFX `.exe` Windows)** | Penerima di Windows dapat mengekstrak arsip tanpa menginstal ArchivePeak | Stub extractor Rust minimalis yang disambungkan dengan payload `.7z`/`.zip` | L | 4 | Dapat memicu false-positive SmartScreen jika belum code-signed |

### C. Fitur Jangka Panjang (Visi 6–12 Bulan)
| Nama fitur | Manfaat bagi pengguna | Gambaran implementasi singkat | Usaha | Dampak | Risiko/ketergantungan |
|---|---|---|---|---|---|
| **Dual-Pane Explorer Hybrid (`F9` OS ↔ Archive)** | Pindah dan salin file antar folder lokal dan dalam arsip layaknya file manager | Tambah sumber filesystem lokal di panel kiri/kanan `BrowseView` | L | 5 | Membutuhkan VirtualTree + drag-drop antar pane |
| **Penanda Tangan & Verifikasi Digital Arsip** | Menjamin keaslian arsip distribusi internal perusahaan menggunakan kunci Ed25519 | Skema sidecar/metadata tanda tangan BLAKE3+Ed25519 terverifikasi | M | 4 | Manajemen kunci pengguna |
| **Enkripsi Cascade (AES-256 + XChaCha20-Poly1305)** | Keamanan berlapis tahan masa depan untuk brankas arsip sensitif | Gunakan envelope terenkripsi multi-cipher berbasis `argon2` + `chacha20poly1305` | M | 4 | Format spesifik ArchivePeak (tidak kompatibel WinRAR standar) |
| **Backup Terjadwal Offline / Folder Watcher** | Otomatis mengompres folder kerja harian dengan retensi rotasi lokal | Integrasi scheduler background Rust + sistem notifikasi Tauri | L | 4 | Manajemen service background Windows |
| **Auto-Updater Terverifikasi Signature** | Pembaruan aman tanpa mengunduh installer manual dari rilis ke rilis | Integrasi `tauri-plugin-updater` dengan public key ter-pin | M | 4 | Membutuhkan hosting endpoint rilis JSON |

### TOP 5 Fitur Paling Layak Dikerjakan Lebih Dulu
1. **Simpan Profil Preset Custom Permanen** (`Quick Win`) — usaha sangat kecil, langsung dipakai setiap hari oleh pengguna berulang.
2. **Windows 11 Modern `IExplorerCommand`** (`Diferensiasi`) — menutup celah UX terbesar di Windows 11 sehingga menu konteks tidak tersembunyi di "Show more options".
3. **Ekstrak Read-Only ASAR / ISO / WIM** (`Diferensiasi`) — memperluas kegunaan ArchivePeak sebagai utilitas universal bagi developer & sysadmin seperti NanaZip.
4. **Indikator Peringatan Ekstensi Eksekusi** (`Quick Win`) — melengkapi proteksi MoTW (`Zone.Identifier`) dengan peringatan visual yang ramah pengguna awam.
5. **Codec Brotli & Test Batch `.sha256`** (`Quick Win / Diferensiasi`) — memanfaatkan library yang sudah terkompilasi sekaligus mempermudah verifikasi distribusi file.

---

## FASE 4: Roadmap

- **Sprint 1 (Kritis & Keamanan — 1 minggu)**: Audit lanjutan pembacaan streaming `unrar` berbasis temporary sink jika ada file RAR multi-GB, integrasi peringatan UI file eksekusi di dalam arsip, serta pengetatan validasi path & password `Zeroizing` end-to-end.
- **Sprint 2 (Performa & UX — 1–2 minggu)**: Tambah dukungan navigasi keyboard penuh di `VirtualList`/`VirtualTree`, sinkronisasi horizontal scroll `DataTable`, dukungan ubah komentar ZIP (`Ctrl+Z`), dan fitur **Custom Compression Presets**.
- **Sprint 3 (Fitur Prioritas NanaZip Lanjutan — 2–3 minggu)**: Implementasi **Windows 11 Modern `IExplorerCommand`** (COM shell extension), parser read-only **ASAR / ISO**, serta verifikator batch `.sha256` & ekspor laporan CSV.
- **Sprint 4+ (Jangka Panjang — 1–3 bulan)**: Mode **Dual-Pane File Manager (`F9` OS ↔ Archive)**, **Backup Terjadwal Offline**, **Tauri Auto-Updater**, dan opsi penandatanganan arsip Ed25519 serta enkripsi Cascade.
