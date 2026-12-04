# ArchivePeak — QA Audit Inventory & Test Scenarios (`FASE 0`)

> Dokumen ini diturunkan langsung dari inspeksi codebase (`README.md`, `package.json`, `Cargo.toml`, `tauri.conf.json`, `capabilities/default.json`, `src/`, `src-tauri/src/`, dan `shell-ext/`) tanpa mengubah kode aplikasi terlebih dahulu.

---

## 1. Inventaris Proyek

### 1.1 Fitur yang Dijanjikan
1. **Multi-Format Archive Engine**:
   - Create, Browse, Preview, Extract, Test Integrity: `.zip` (`Deflate`/`zlib-rs`, `Zstd`, `Bzip2`, `Store`, AES-256, PKZIP `.z01` split), `.7z`/`.7zip` (LZMA2, AES-256 + header encryption, `.001` split), `.tar` & `.tar.gz`/`.tar.bz2`/`.tar.xz`/`.tar.zst`, `.iso` (ISO 9660 + Joliet UTF-16BE), dan native `.rar` (RAR5 Store writer tanpa WinRAR + RAR4/RAR5/split reader).
   - Single-stream codecs: `.gz`, `.bz2`, `.xz`, `.zst`, `.lz4` (termasuk `.001` split & magic-byte detection).
   - Read-only `.asar` inspection, integrity check, dan extraction.
2. **Create Archive (`CreateView`) & Quick Compress (`QuickCompressView`)**:
   - Tambah file/folder via picker atau drag-drop, deteksi ukuran nyata (`inspect_paths_metadata`), estimasi ukuran output (`estimate_archive`), preset bawaan (`Store`, `Ultra Cepat`, `Cepat`, `Seimbang`, `Maksimal`, `Ultra`) + **Custom Compression Presets** tersimpan di `localStorage`, filter include/exclude glob, ignore hidden, solid archive, dictionary size, split volume, enkripsi password + encrypt filenames, delete source after, pause/resume/cancel, open/copy output.
   - Quick Compress compact mini-window (single & batch separate archives).
3. **Extract & Batch Extract (`ExtractView`, `BatchExtractView`)**:
   - Mode `smart`, `archiveFolder`, `here`, `custom`; Smart Extraction (`-sps`), Eliminate Duplicate Root Folder, Mark-of-the-Web (`Zone.Identifier`) propagation, conflict policy (`rename`, `overwrite`, `skip`, `ask`), preserve timestamps, Zip Bomb ratio/entries/bytes limit, encrypted archive password modal.
   - Batch extraction berurutan (sequential) agar tidak terjadi saturasi CPU/disk/Defender pada arsip pohon file kecil besar (seperti `ladybird-master.zip` 56.645 entri).
4. **Browse & Dual-Pane File Manager (`BrowseView`, `MiniArchiveView`)**:
   - Tree view & Table view (sortable), breadcrumb, search, Detail/Preview split pane (`F9` — teks, JSON formatted, gambar base64, peringatan ekstensi eksekusi), Dual-Pane OS <-> Archive (`F8`), add/rename/delete entri (ZIP/7z), Info & Edit Komentar ZIP (`Alt+Enter` / `Ctrl+Z`), Test Integrity, Extract All / Extract Selected, context menu.
   - WinRAR-style compact `MiniArchiveView` saat membuka arsip via CLI.
5. **Queue (`QueueView`) & History (`HistoryView`)**:
   - Monitoring transfer real-time, filter (`all`/`active`/`done`), concurrency selector (`1`/`2`/`4`/`8`), priority toggle, pause/resume/cancel/retry/remove, clear completed.
   - Persistent history, search & filter, copy path, open in Browse, delete item, clear history dengan konfirmasi, export RFC-4180 CSV (`save_history_csv`).
6. **Tools Suite (`ToolsView`)**:
   - **Hasher**: 7 algoritma (`BLAKE3`, `SHA-256`, `SHA-512`, `SHA-1`, `MD5`, `CRC64`, `CRC32`), expected hash comparator, export `.sha256` sidecar, batch manifest verifier (`.sha256`/`.sfv`).
   - **Integrity Test**: uji arsip dengan progress & banner hasil.
   - **Convert**: konversi antar format arsip (`zip`, `7z`, `tar.*`, `iso`).
   - **Merge**: gabung >= 2 arsip menjadi satu arsip target.
   - **Benchmark**: Hardware Acceleration Profile (`PerfHardwareProfile`), CPU compression benchmark chart, dan real **OpenCL GPU Compute Kernel** benchmark (`run_gpu_compute_benchmark`).
   - **Security**: Ed25519 keygen, sign (`.apsig`), verify; Dual-Cipher Cascade Vault (`.apvault`) encrypt/decrypt.
7. **Settings (`SettingsView`)**:
   - Theme (`dark`/`light`/`system`), Accent (`windows` DWM live sync / `blue`/`emerald`/`violet`/`amber`/`rose`), Density (`comfortable`/`compact`), Motion (`standard`/`reduced`), Language (`id`/`en`).
   - Compression/Extract defaults, Hardware Acceleration (Hybrid CPU+GPU mode, backend, VRAM slider, fallback/adaptive/multi-GPU), Safety & NanaZip parity toggles, Windows Explorer context menu & file associations (HKCU + `IExplorerCommand` COM DLL), Scheduled Offline Backup profiles, Offline Ed25519 Signed Update Verifier, Reset to Default, Developer Showcase.
8. **Window Shell, CLI, Single-Instance, & Security**:
   - Custom frameless titlebar (`48px`), minimize/maximize/close, Command Palette (`Ctrl+K`), Toast notifications, Zero native HTML interactive elements (`button`, `input`, `select`, `textarea`, `option`, `dialog`, `details`, `progress`, `meter`, `datalist`).
   - Zip-Slip / reserved Windows device name sanitization, symlink blocking, `BombGuard`, `Zeroizing` password handling.

---

## 2. Daftar Tauri Commands (`#[tauri::command]`) — 45 Command

- **App / Meta (`commands/mod.rs`)**: `get_app_meta`
- **Archive & Jobs (`commands/archive.rs`)**: `create_archive_job`, `extract_archive_job`, `test_archive_job`, `list_archive`, `estimate_archive`, `pause_job`, `resume_job`, `cancel_job`, `list_jobs`, `set_max_concurrency`, `preview_archive_entry`, `add_archive_entries`, `rename_archive_entry`, `delete_archive_entries`, `get_archive_comment`, `set_archive_comment`
- **Tools & GPU & Security (`commands/tools.rs`)**: `compute_checksum`, `save_sha256_checksum_file`, `verify_checksum_manifest_cmd`, `save_history_csv`, `convert_archive_job`, `merge_archives_job`, `benchmark_compression`, `get_perf_hardware_profile`, `get_gpu_capabilities`, `run_gpu_compute_benchmark`, `set_gpu_acceleration_policy`, `get_gpu_acceleration_policy`, `generate_ed25519_keypair`, `sign_archive_ed25519`, `verify_archive_ed25519`, `cascade_vault_encrypt`, `cascade_vault_decrypt`, `run_backup_profile`, `verify_update_manifest`
- **System & Window (`commands/system.rs`)**: `take_startup_action`, `get_os_integration_status`, `set_explorer_context_menu`, `set_file_associations`, `reveal_in_explorer`, `inspect_paths_metadata`, `list_local_directory`, `get_windows_accent_color`, `show_main_window`

---

## 3. Rute, Layar, Panel, Modal, dan Shortcut UI

- **Sidebar Views (`activeNav`)**: `create`, `extract`, `browse`, `queue`, `history`, `settings`, `tools` (6 tab: `checksum`, `test`, `convert`, `merge`, `benchmark`, `security`), `showcase`.
- **Compact Window Modes**: `MiniArchiveView` (`?mini=1&archive=...`), `QuickCompressView` (`?quick=...&path=...` / `paths=...`), `BatchExtractView` (`?batchExtract=smart|here&paths=...`).
- **Modals / Dialogs**:
  - `CommandPalette` (`Ctrl+K` / tombol TitleBar, `Esc` tutup, panah atas/bawah + `Enter`)
  - `CreateView`: Confirm delete original (`ConfirmDialog`)
  - `ExtractView`: Password prompt (`Modal`)
  - `BrowseView`: Rename entry (`Modal`), Delete entry (`ConfirmDialog`), Archive password (`Modal`), Info & ZIP Comment (`Modal`), Context Menu (`ContextMenu`)
  - `MiniArchiveView`: Password prompt (`Modal`)
  - `HistoryView`: Confirm clear history (`ConfirmDialog`)
  - `SettingsView`: Confirm reset (`ConfirmDialog`)
- **Keyboard Shortcuts**:
  - Global: `Ctrl+K` / `Cmd+K` (Command Palette), Arrow Up/Down/Home/End/Enter/Space di sidebar nav.
  - `CreateView`: `Ctrl+Enter` / `Cmd+Enter` mulai kompresi.
  - `ExtractView`: `Ctrl+Enter` / `Cmd+Enter` mulai ekstrak.
  - `BrowseView`: `F2` (rename), `F3` / `Space` (preview/buka panel detail), `F5` / `Ctrl+E` (ekstrak terpilih), `F8` (toggle Dual-Pane), `F9` (toggle Detail Pane), `Del` (hapus), `Backspace` (naik folder), `Ctrl+A` (select all), `Alt+Enter` / `Ctrl+Z` (Info & Komentar ZIP).

---

## 4. Skenario Uji (`SC-01` s.d. `SC-22`)

- **SC-01 — App Boot, Tauri IPC, Zero White Flash & Custom Chrome**: Verifikasi `window.__TAURI_INTERNALS__`, `get_app_meta`, 0 console error/CSP violation, 0 elemen HTML native terlarang, titlebar/statusbar tampil rapi.
- **SC-02 — Create Archive Happy Path (`.zip` & `.7z` via Real Backend)**: Buat arsip nyata dari `qa/fixtures/sample_tree/` ke folder temp, verifikasi file output terbentuk di disk, progress selesai, dan riwayat tercatat.
- **SC-03 — Create Archive Error Paths & Validation**: Output path kosong / source tidak ada / ekstensi atau karakter tidak valid -> banner/toast error jelas tanpa crash/dead-end.
- **SC-04 — Create Archive Advanced (Encryption, Filters, Custom Preset, Split Volume)**: Simpan custom preset, terapkan filter exclude `*.log`, buat `.zip` terenkripsi AES-256, verifikasi reload mempertahankan custom preset.
- **SC-05 — Extract Archive Happy Path & Disk Verification**: Ekstrak `.zip` yang dibuat pada SC-02, verifikasi isi byte-per-byte file di disk sama persis, Smart Extract & Eliminate Duplicate Root berjalan benar.
- **SC-06 — Extract Encrypted Archive & Wrong Password Flow**: Buka/ekstrak arsip terenkripsi tanpa password -> modal password muncul -> password salah menampilkan error -> password benar berhasil mengekstrak.
- **SC-07 — [KELUHAN PEMILIK] Batch Extraction `script_test_en.zip` + `ladybird-master.zip` (56.645 Entri)**: Jalankan batch extraction berurutan pada dua arsip nyata (jika tersedia di `Downloads`, plus fixture multi-arsip di `qa/fixtures/`), verifikasi eksekusi berurutan, UI/CDP tetap responsif (latensi input tetap rendah, tidak hang/blank screen), status selesai baru muncul setelah semua arsip tuntas, dan file hasil di disk lengkap.
- **SC-08 — Browse Archive (Table, Tree, Search, Preview, Breadcrumb)**: Buka arsip di `BrowseView`, switch Table/Tree, cari file, buka preview teks/JSON/gambar, cek peringatan file `.exe` bila ada, navigasi breadcrumb & `Backspace`.
- **SC-09 — Browse Edit Operations (Add, Rename, Delete, ZIP Comment, `Alt+Enter` / `Ctrl+Z`)**: Ubah komentar ZIP, rename entri via `F2`, hapus entri via `Del` -> reload arsip -> verifikasi perubahan persisten di disk.
- **SC-10 — Dual-Pane OS <-> Archive (`F8`)**: Toggle `F8`, navigasi direktori lokal (`list_local_directory`), tambah file lokal ke arsip ZIP nyata.
- **SC-11 — Mini-Window Modes (`MiniArchiveView`, `QuickCompressView`, `BatchExtractView`)**: Uji mode compact via URL/startup, verifikasi tombol `Full Window` mengembalikan ukuran jendela normal dengan mulus.
- **SC-12 — Queue & Job Control (Pause/Resume/Cancel & Concurrency)**: Uji ubah concurrency (`1`/`2`/`4`/`8`), pause/resume/cancel job aktif, clear completed.
- **SC-13 — History & Export CSV**: Verifikasi riwayat tersimpan di `localStorage`, filter `all`/`completed`/`failed`, search, ekspor CSV ke disk (`save_history_csv`) dengan sanitasi formula injection (`=`, `+`, `-`, `@`).
- **SC-14 — Tools: Hasher 7-Algoritma, `.sha256` Sidecar, & Batch Manifest Verifier**: Hitung hash file fixture, verifikasi cocok/tidak cocok, simpan `.sha256`, uji `verify_checksum_manifest_cmd`.
- **SC-15 — Tools: Integrity Test, Convert (`.zip` -> `.7z`), & Merge Archives**: Uji arsip valid dan arsip korup (error path), konversi `.zip` ke `.7z`, gabungkan 2 `.zip` di disk dan verifikasi hasilnya.
- **SC-16 — Tools: Hardware Profile, Compression Benchmark, & OpenCL GPU Kernel**: Buka tab Benchmark, pastikan `PerfHardwareProfile` tampil, jalankan CPU benchmark & GPU OpenCL kernel benchmark, cek hasil terverifikasi.
- **SC-17 — Tools: Ed25519 Signing & Dual-Cipher Cascade Vault**: Generate keypair, tanda tangani arsip (`.apsig`), verifikasi sukses & gagal jika tampered; enkripsi & dekripsi file lewat Cascade Vault (`.apvault`) dengan password benar vs salah.
- **SC-18 — Settings, Themes (Dark/Light/System), Accent, Density, Locale (`id`/`en`), & Reset**: Ganti semua tema, bahasa `id` <-> `en`, kepadatan, simpan & reload app untuk verifikasi persistensi, uji `Reset` dengan `ConfirmDialog`.
- **SC-19 — Settings: Scheduled Backup & Signed Update Verifier**: Tambah profil backup, jalankan `Run Now` ke folder temp, verifikasi arsip `.7z` terbentuk di disk; uji `verify_update_manifest` dengan JSON valid/invalid.
- **SC-20 — Keyboard Navigation, Command Palette (`Ctrl+K`), & Accessibility (`axe-core` + DOM Scan)**: Jalankan pemindai DOM (0 native interactive HTML elements, 0 duplicate ID, 0 control tanpa role/label), jalankan `axe-core` di semua layar utama (0 serious/critical), uji navigasi Tab/Enter/Esc penuh.
- **SC-21 — Responsive Window Sizes (`800x500`, `1280x800`, `1920x1080`) & Visual Baseline**: Cek overflow horizontal, teks terpotong, overlap, target klik >= 28px di seluruh layar pada ketiga ukuran jendela, simpan baseline screenshot.
- **SC-22 — Release Build & Windows Installed Audit (Fase 2 Release + Fase 5)**: Jalankan skenario inti pada binary rilis (`tauri build`) & installer terpasang (`ArchivePeak_1.3.0_x64-setup.exe`), uji path spasi/Unicode/CRLF/locked/read-only/single-instance, serta verifikasi `APP_E2E=1` nonaktif di build produksi.
