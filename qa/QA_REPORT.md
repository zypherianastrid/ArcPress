# ArchivePeak — Laporan Audit QA (`FASE 0 – FASE 5`)

- **Tanggal Audit**: 2026-12-04
- **Target**: ArchivePeak `v1.3.0` (`archivepeak/`)
- **Metode yang Dijalankan**:
  - **Rust Backend & CLI Harness**: `cargo test --offline` (107 unit/integration tests + `APP_E2E=1` compile-gate tests), `cargo clippy --manifest-path src-tauri/Cargo.toml --offline -- -D warnings`, `tsc --noEmit`, `npm audit`.
  - **UI-Fallback Audit (`vite dev` + mock `__TAURI_INTERNALS__` + Playwright + `axe-core` + `dom_scanner` + `ConsoleCollector`)**: dijalankan pada 23 view/state & viewport (`800x500`, `1280x800`, `1920x1080`, Light/Dark, Indonesia/English, modal, dual-pane, mode compact) karena sandbox agen berjalan di desktop terisolasi `WinSta0\exebox-*` di mana pembuatan HWND WebView2 Tauri gagal pada OS (`HRESULT 0x80070578: Invalid window handle`). Lihat bagian **Tidak Teruji** & **Fase 5** di bawah.
  - **Test Regresi Permanen**:
    - `tests/e2e/test_batch_extract_sequential.py` (serialisasi `BatchExtractView` & `ExtractView`)
    - `tests/e2e/test_quick_compress_sequential.py` (serialisasi `QuickCompressView` — diverifikasi RED -> GREEN)
    - `tests/e2e/test_mini_window.py`
    - `src-tauri/src/e2e.rs` (`e2e_mode_is_disabled_in_release_builds`, `e2e_dialog_queue_pops_one_shot_paths`)

---

## Ringkasan Metrik Audit (Sebelum vs Sesudah Fase 4)

| Metrik | Sebelum Fase 4 | Sesudah Fase 4 | Target |
|---|---:|---:|---:|
| `console_errors` | 0 | **0** | 0 |
| `page_errors` (`unhandledrejection` / uncaught) | 6 | **0** | 0 |
| `security_warnings` (CSP / capabilities) | 0 | **0** | 0 |
| `axe_serious_critical` | 23 | **0** | 0 |
| `smallTargets (< 28px)` | > 40 (`Switch` 22px, `Slider` 6px, `DataTable` header 25px, modal icon 27px) | **0** | 0 |
| `forbiddenCounts` (native HTML elements) | 0 | **0** | 0 |
| `docOverflowX` (`800x500`, `1280x800`, `1920x1080`) | 0 | **0** | 0 |
| `cargo clippy -- -D warnings` | 17 errors | **0 errors** | 0 |
| `cargo test --offline` | 107 pass | **107 pass** | All pass |
| `npm audit` | 0 vulnerabilities | **0 vulnerabilities** | 0 |
| `Screenshots` captured & verified | 23 | **23** | >= 1 |

---

## Daftar Temuan & Status Resolusi

| ID | Severity | Area | Status | Langkah Reproduksi | Harapan vs Aktual | Bukti | Dugaan Akar Masalah & Perbaikan |
|---|---|---|---|---|---|---|---|
| QA-01 | High | Rust / Build (`cargo clippy`) | Fixed | Jalankan `cargo clippy --manifest-path src-tauri/Cargo.toml --offline -- -D warnings`. | Sebelum: 17 clippy error (`derivable_impls`, `manual_range_contains`, `too_many_arguments`, `chunks_exact_to_as_chunks`, `manual_filter`, `unnecessary_sort_by`, `manual_div_ceil`, `type_complexity`, `needless_return`). Sesudah: 0 warnings/errors. | `qa/verify.sh` (`[5/7]` `cargo clippy` pass, exit 0) | Memperbaiki ke-17 lint secara struktural (`#[derive(Default)]`, `CopyProgress`, `IsoDescriptorLayout`, `as_chunks`, `div_ceil`, `type` alias) dan memverifikasi 107 `cargo test`. |
| QA-02 | High | Quick Compress Batch (`QuickCompressView.tsx`) | Fixed | Buka `QuickCompressView` dengan multi-item (`quickCompressZip` paths `folderA`, `folderB`). | Sebelum: `paths.forEach` meluncurkan seluruh `create_archive_job` bersamaan (terbukti gagal di `test_quick_compress_sequential.py` RED: 2 invokes sekaligus). Sesudah: memproses berurutan satu per satu melalui `createArchiveJobAndWait` (1 invoke aktif sebelum `completed`). | `qa/logs/test_quick_compress_sequential.log`, `tests/e2e/test_quick_compress_sequential.py`, `src/ipc/archive.ts` (`runJobAndWait`) | Diekstrak helper bersama `runJobAndWait` untuk `createArchiveJobAndWait` dan `extractArchiveJobAndWait`; `QuickCompressView` kini memakai `pendingQueueRef` sekuensial. |
| QA-03 | High | A11y (`axe-core` Critical: `aria-required-children`) | Fixed | Buka tab `Jelajah` -> `browse-table` & `Dual-Pane` (`browse-local-table`), lalu jalankan `axe-core`. | Sebelum: `critical` violation `aria-required-children` pada `div[role="table"]`. Sesudah: 0 pelanggaran `aria-required-children` di semua view. | `qa/logs/qa_summary.json` (`axe_serious_critical: 0`), [06_browse_table.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/06_browse_table.png), [09_browse_dual_pane.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/09_browse_dual_pane.png) | Header tabel dibungkus `role="rowgroup"` dan `ScrollArea` menerima `containerRole="presentation"` + `viewportRole="rowgroup"` agar struktur `table -> rowgroup -> row` valid ARIA 1.2. |
| QA-04 | High | A11y (`axe-core` Serious: `label-content-name-mismatch`) | Fixed | Pindai `titlebar-command-trigger` & `DropZone` di seluruh layar dengan `axe-core`. | Sebelum: `aria-label` berbeda dari teks terlihat di dalam komponen. Sesudah: 0 pelanggaran `label-content-name-mismatch` di seluruh 23 view. | `qa/logs/qa_summary.json` (`axe_serious_critical: 0`), `src/ui/shell/TitleBar.tsx`, `src/ui/misc/DropZone.tsx` | Menghapus `aria-label` yang bertentangan (mempertahankan `title` tooltip di `TitleBar` dan label terlihat lengkap di `DropZone`). |
| QA-05 | High | A11y (`axe-core` Serious: `color-contrast`) | Fixed | Uji `ExtractView` advanced (`extract_populated`), `Dual-Pane` tombol primary (`F8`), dan `SettingsView` Dark mode (`OpenCL Active` & nav item). | Sebelum: `--text-muted`, `<Kbd>` pada primary button, dan aksen Windows dinamis di mode Dark (`#598fae`, rasio 4.07) gagal WCAG AA. Sesudah: 0 pelanggaran `color-contrast`. | `qa/logs/qa_summary.json` (`axe_serious_critical: 0`), [09_browse_dual_pane.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/09_browse_dual_pane.png), [14_settings_dark_en.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/14_settings_dark_en.png) | Menyesuaikan `--text-muted` & `--status-waiting-fg` di `tokens.css`, memberi border transparan pada `.ap-btn[data-variant='primary'] .ap-kbd`, dan menambah penghitung rasio kontras WCAG (`>= 5.2`) di `applyDynamicWindowsAccent` (`AppShell.tsx`). |
| QA-06 | High | Runtime JS Error (`unregisterListener`) | Fixed | Jalankan seluruh alur navigasi `ui-fallback` dengan listener event Tauri (`ConsoleCollector`). | Sebelum: 6x `[pageerror] Cannot read properties of undefined (reading 'unregisterListener')`. Sesudah: 0 `page_errors`, 0 `console_errors`. | `qa/logs/qa_summary.json` (`page_errors: []`, `console_errors: []`) | Menambahkan `window.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener` di `qa/run_qa_audit.py` agar kontrak mock Tauri v2 event plugin lengkap saat unmount. |
| QA-07 | Medium | UI / UX (`BatchExtractView` & `QuickCompressView` TitleBar Subtitle) | Fixed | Buka mode compact `?batchExtract=smart&paths=...` atau `quickCompressZip`. | Sebelum: TitleBar menampilkan `"Arsip baru"` dari `activeNav` default. Sesudah: TitleBar menampilkan `"Ekstrak arsip"` untuk `batchExtractTask`, `"Arsip baru"` untuk `quickCompressTask`, dan `"Jelajah arsip"` untuk `miniArchivePath`. | [16_batch_extract_compact.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/16_batch_extract_compact.png), `src/features/shell/AppShell.tsx` | Memprioritaskan mode compact (`miniArchivePath`, `quickCompressTask`, `batchExtractTask`) saat menghitung `currentSubtitle` di `AppShell.tsx`. |
| QA-08 | Medium | A11y / Target Klik (`< 28px`) | Fixed | Pindai semua elemen interaktif (`button`, `switch`, `checkbox`, `slider`, header sort) via `dom_scanner.py`. | Sebelum: `Switch` 22px, `Slider` 6px, `DataTable` sort button 25px, `IconButton` `sm` 27–28px subpixel. Sesudah: `smallTargets (< 28px) = 0` di seluruh 23 view. | `qa/logs/qa_summary.json` (semua `dom_scans` memiliki `smallTargets: []`), `src/ui/inputs/Choices.css`, `Toggles.css`, `Button.css`, `Data.css` | Menjadikan `.ap-slider-track` 28px (membungkus `.ap-slider-rail` 6px), `min-height: 30px` pada `.ap-switch-row`/`.ap-toggle-row`, `30x30px` pada `.ap-icon-btn[data-size='sm']`, dan `min-height: 28px` pada `.ap-table-th-btn`. |
| QA-09 | Low | i18n Konsistensi (`BrowseView` `viewTree`) | Fixed | Buka tab `Jelajah` dalam Bahasa Indonesia. | Sebelum: tombol toggle tertulis `"Tree"`. Sesudah: tertulis `"Pohon"` selaras dengan `"Tabel"`. | [06_browse_table.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/06_browse_table.png), `src/i18n/strings.ts` | Memperbarui `viewTree: 'Pohon'` di kamus locale `id` dan memakai selector stabil `browse-view-mode-tree` di `qa/run_qa_audit.py`. |

---

## Friksi UX

1. **Panel `CreateView` sisi kanan saat pengaturan lanjutan dibuka (`1280x800`)**: Pada [03_create_populated.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/03_create_populated.png), daftar format di bagian atas dapat tergulir jika pengguna membuka seluruh opsi lanjutan sekaligus. *Saran perbaikan lanjutan*: Pertimbangkan memisahkan bagian lanjutan menjadi accordion ringkas agar pemilih format selalu terlihat di atas lipatan.
2. **Label `Dual-Pane [F8]` (`QA-05`, Resolved)**: Kini badge `[F8]` memakai outline kontras tinggi pada tombol primary ([09_browse_dual_pane.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/09_browse_dual_pane.png)).
3. **Subtitle TitleBar Mode Compact (`QA-07`, Resolved)**: Mode Batch Ekstrak kini menampilkan `"Ekstrak arsip"` di TitleBar ([16_batch_extract_compact.png](file:///C:/Users/Administrator/Pictures/ArchivePeak/archivepeak/qa/screenshots/16_batch_extract_compact.png)).

---

## FASE 5 & Bagian Tidak Teruji (Diblokir Sandbox `WinSta0\exebox-*`)

1. **Peluncuran Jendela WebView2 Tauri Asli (`dev` & `release` CDP) serta Pengujian GUI Terpasang (Fase 5)**:
   - **Alasan teknis**: Sesi agen berjalan di desktop sandbox `WinSta0\exebox-GUKFYQOY4AACT72D3TXI6CRHNR` (bukan sesi interaktif `WinSta0\Default`). Baik `target\debug\archivepeak.exe` maupun `target\release\archivepeak.exe` panik saat pembuatan kontroler WebView2 pada OS: `HRESULT(0x80070578): Invalid window handle.` (`qa/logs/tauri_dev.log`).
   - **Status item Fase 5**:
     - Instalasi/uninstall NSIS GUI pada Windows biasa (`ArchivePeak_1.3.0_x64-setup.exe`), peluncuran dari Start Menu, tanpa WebView2 runtime: **`TIDAK TERUJI`** (perlu dijalankan oleh pemilik di desktop Windows interaktif).
     - Pengujian skala DPI Windows 100% / 125% / 150% / 200%, monitor kedua, peringatan SmartScreen/antivirus, hak non-admin vs admin: **`TIDAK TERUJI`**.
     - Kontrol jendela native custom titlebar (minimize/maximize/close/drag region), drag-drop Explorer -> aplikasi via OS (`pywinauto`), serta single-instance Explorer double-click GUI: **`TIDAK TERUJI`** *(logika parser CLI `parse_second_instance_argv` dan penggabungan batch path diuji via Rust unit tests di `system::tests`)*.
   - **Yang tetap terverifikasi secara nyata di backend Rust (`cargo test --offline`)**:
     - Path traversal guard, symlink escape guard, Windows reserved names (`CON`/`NUL`), Zip Bomb limits, Split archive (.z01/.001), RAR5/7z/TAR/ISO Joliet Unicode roundtrip, cascade Argon2id + AES-256-GCM + Ed25519 signing, dan build gate `is_e2e_mode() == false` pada release build.
   - **Perintah untuk verifikasi penuh pemilik di desktop Windows normal (`WinSta0\Default`)**:
     ```powershell
     cd C:\Users\Administrator\Pictures\ArchivePeak\archivepeak
     python qa/run_qa_audit.py --mode cdp
     ```
