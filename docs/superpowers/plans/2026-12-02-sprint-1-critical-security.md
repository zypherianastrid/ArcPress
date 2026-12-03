# Sprint 1 Plan — Kritis & Keamanan (ArchivePeak)

## Sasaran Sprint 1
1. **RAR Streaming & Pre-Commit Safety (`rar_engine.rs`, `io_helpers.rs`)**:
   - Ganti `header_guard.read()` (yang memuat seluruh file ke RAM `Vec<u8>`) dengan `header_guard.extract_to(...)` langsung ke path sementara staging/atomic.
   - Verifikasi `fs::symlink_metadata` pada file hasil ekstrak sebelum `atomic.commit()` untuk memblokir symlink/reparse point RAR, serta hitung ukuran aktual terhadap `BombGuard`.
   - Terapkan hal yang sama pada `RarEngine::preview_entry` melalui `TempDir` agar file teks/biner multi-GB di RAR tidak memicu OOM.
2. **Peringatan Visual File Eksekusi (`engine/mod.rs`, `ExtractView.tsx`, `BrowseView.tsx`)**:
   - Tambahkan helper deteksi ekstensi eksekusi/skrip berisiko (`.exe`, `.msi`, `.bat`, `.cmd`, `.ps1`, `.vbs`, `.js`, `.jse`, `.wsf`, `.wsh`, `.scr`, `.com`, `.pif`, `.hta`, `.lnk`, `.reg`, `.dll`) + properti `is_executable` di `ArchiveEntryInfo`.
   - Tampilkan banner peringatan Mark-of-the-Web (`Zone.Identifier`) dan badge eksekusi saat arsip atau entri yang dipilih berisi berkas yang dapat dieksekusi.
3. **Hardening Path Windows & `Zeroizing` Password End-to-End (`path_guard.rs`, `commands/archive.rs`, `commands/tools.rs`, `engine/tools.rs`)**:
   - Blokir nama perangkat reserved Windows (`CON`, `PRN`, `AUX`, `NUL`, `COM1..9`, `LPT1..9`) serta trailing space/dot di `sanitize_entry_path`.
   - Validasi input path lebih awal di `extract_archive_job`, `convert_archive_job`, `merge_archives_job`; bungkus password dengan `Zeroizing` di seluruh alur.
