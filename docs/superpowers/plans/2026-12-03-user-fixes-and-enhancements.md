# ArchivePeak Fixes & Enhancements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve all 8 user-reported bugs and feature requests: extract modern 7z archives (including ARM64 `0x0A` filter in `WSA_2407...7z`), support native `.rar` creation without WinRAR, expand multi-part archive extraction (`.001`/`.002`, `.z01`+`.zip`, `.part1.rar`/`.r00`), remove executable/script warning banners, default to Light mode and Windows Automatic accent color, eliminate the white flash before the mini-window opens, use the ArchivePeak icon on the NSIS setup installer, and add right-click folder compression options (`.zip`, `.7z`, `.rar`, `.tar.zst`, *Add to archive...*).

**Architecture:** Rust backend updates in `src-tauri` (upgrading `sevenz-rust` to `sevenz-rust2`, adding a native RAR5 Store writer in `rar_engine.rs`, extending `split_volume.rs` + `zip_engine.rs` for PKZIP `.z01`+`.zip` and arbitrary split parts, adding Windows DWM accent color reading and instant `--compress-*` startup modes in `system/mod.rs`, updating `shell-ext/src/lib.rs` and NSIS installer hooks, and pre-sizing/hiding the window until first React paint) paired with React frontend updates in `src/` (removing warning banners, defaulting to `light` + `windows` accent, handling quick-compress jobs, and exposing `.rar` in `CreateView`).

**Tech Stack:** Tauri v2, Rust (`sevenz-rust2 0.27`, `zip 2`, `unrar 0.5`), React 18, Zustand, TypeScript, Vite, NSIS, Python + Playwright E2E.

## Global Constraints
- Preserve existing comments/docstrings unrelated to changed lines.
- All frontend primitives must remain compliant with `FORBIDDEN_NATIVE_TAGS` (`test_mini_window.py` enforces zero native `<button>`, `<input>`, `<select>`, etc.).
- Every Python test/script must pass `python -m py_compile` before running.
- Verify `WSA_2407.40000.4.0_x64_Release-Nightly-with-magisk-30.6.30600.-stable-GApps-13.0.7z` real extraction via `SevenzEngine` before claiming completion.

## Review Focus
- Real-world `.7z` with ARM64 `0x0A` + `BCJ` + `LZMA2` solid blocks (`WSA_2407...7z`): must list all 313 files and extract cleanly without `UnsupportedCompressionMethod`.
- PKZIP multi-volume `.z01` + `.zip` opened via either `.z01` OR `.zip`: central directory disk numbers and offsets must be normalized to the concatenated stream.
- Double-click launch of a `.002` or `.z01` or `.part2.rar` file: must infer format, resolve part 1, pre-size mini-window while hidden, and show without a white flash.
- Folder right-click `--compress-rar` without `WinRAR` installed: must create a valid RAR5 archive natively that both `RarEngine` (`unrar`) and `7z.exe` verify/extract.
- Settings reset & persisted localStorage edge cases: `theme: 'light'` and `accent: 'windows'` must work in both Tauri and headless browser/Playwright previews.

---

### Task 1: Upgrade to `sevenz-rust2` & Verify `WSA_2407...7z` Extraction

**Files:**
- Modify: `archivepeak/src-tauri/Cargo.toml`
- Modify: `archivepeak/src-tauri/src/engine/sevenz_engine.rs`

**Interfaces:**
- Produces: `SevenzEngine` supporting `0x0A` ARM64 BCJ, PPMd, Brotli, Deflate, Zstd, LZMA, LZMA2, AES-256.

- [ ] **Step 1: Write a failing test reproducing the `WSA_2407...7z` failure**
  Add a test `extracts_real_wsa_arm64_7z_when_present` in `sevenz_engine.rs` (skipping cleanly only if the path doesn't exist in CI, failing loudly when it does exist on this machine) that calls `SevenzEngine.list(...)` and `SevenzEngine.extract(...)` on `C:\Users\Administrator\Downloads\Compressed\WSA_2407.40000.4.0_x64_Release-Nightly-with-magisk-30.6.30600.-stable-GApps-13.0.7z` into a `TempDir`.
- [ ] **Step 2: Run the test to confirm RED (`UnsupportedCompressionMethod`)**
  Run: `cargo test --lib extracts_real_wsa_arm64_7z_when_present -- --nocapture`
  Expected: FAIL with `UnsupportedCompressionMethod` (`[10]`).
- [ ] **Step 3: Migrate `Cargo.toml` and `sevenz_engine.rs` to `sevenz-rust2`**
  Replace `sevenz-rust = { version = "0.6", features = ["aes256"] }` with `sevenz-rust2 = { version = "0.27", features = ["aes256", "bzip2", "compress", "ppmd", "deflate", "zstd", "lz4", "brotli"] }` and update `sevenz_engine.rs` imports/API calls (`sevenz_rust2::*`, `EncoderConfiguration`, `Lzma2Options`, `ArchiveEntry`, etc.).
- [ ] **Step 4: Run `cargo test --lib sevenz` to verify GREEN**
  Expected: All `sevenz_engine` tests including `extracts_real_wsa_arm64_7z_when_present` PASS (313 files, 36 dirs extracted).

---

### Task 2: Native RAR5 Archive Creation Without WinRAR

**Files:**
- Modify: `archivepeak/src-tauri/src/engine/rar_engine.rs`
- Modify: `archivepeak/src/features/create/CreateView.tsx`

**Interfaces:**
- Produces: Native RAR5 (`Rar!\x1a\x07\x01\x00`) Store writer inside `RarEngine::create` used automatically whenever `Rar.exe` is unavailable (or when `level == 0`).

- [ ] **Step 1: Write failing test `creates_and_verifies_rar_without_winrar`**
  Test `create_native_rar5` writing files + nested directories + timestamps, then verifying with `RarEngine.list`, `RarEngine.test_integrity`, `RarEngine.extract`, and `7z.exe t` if available.
- [ ] **Step 2: Run test to verify RED**
  Expected: FAIL (`UnsupportedFormat` when `Rar.exe` is missing).
- [ ] **Step 3: Implement spec-compliant `write_native_rar5` in `rar_engine.rs`**
  Encode RAR5 signature, Main Archive Header, File/Directory Headers (LEB128 vint, CRC32 of header + data, DOS/Unix time, UTF-8 relative path, Store method), End-of-Archive Header, and optional split-volume splitting + `remove_sources_if_requested`. Expose `'rar'` option in `CreateView.tsx`.
- [ ] **Step 4: Run `cargo test --lib rar_engine` to verify GREEN**
  Expected: PASS.

---

### Task 3: Comprehensive Multi-Part / Split Archive Extraction Support

**Files:**
- Modify: `archivepeak/src-tauri/src/engine/split_volume.rs`
- Modify: `archivepeak/src-tauri/src/engine/mod.rs`
- Modify: `archivepeak/src-tauri/src/engine/zip_engine.rs`
- Modify: `archivepeak/src-tauri/src/engine/rar_engine.rs`
- Modify: `archivepeak/src-tauri/src/system/mod.rs`
- Modify: `archivepeak/src-tauri/tauri.conf.json`
- Modify: `archivepeak/src/utils/format.ts`
- Modify: `archivepeak/src/features/extract/ExtractView.tsx`
- Modify: `archivepeak/src/features/browse/BrowseView.tsx`

- [ ] **Step 1: Write failing tests in `split_volume.rs` and `zip_engine.rs` and `mod.rs`**
  - Opening `.002` part resolves `.001`, `.002`, ... in order.
  - Opening extensionless `payload.001` detects inner format from magic bytes (`7z`, `zip`, `rar`, `gz`, `xz`, `zst`).
  - Opening PKZIP split archive (`.z01` + `.z02` + `.zip`) from either `.z01` or `.zip` lists and extracts all entries via `ZipEngine`.
  - `ArchiveFormatKind::from_path` handles `.z01`, `.z02`, `.001`, `.002`, `.part02.rar`, `.r00`.
- [ ] **Step 2: Run tests to verify RED**
- [ ] **Step 3: Implement multi-part discovery, magic-byte sniffing, PKZIP split normalization, and extension/UI filter updates**
  Update `split_volume.rs`, `zip_engine.rs` (PKZIP split header normalization), `rar_engine.rs` (handle `.rar.001` / `.001` RAR parts), `system/mod.rs` (`ARCHIVE_EXTENSIONS` & `is_archive_extension`), `tauri.conf.json` `fileAssociations`, `src/utils/format.ts`, and file picker dialogs.
- [ ] **Step 4: Run `cargo test --lib` to verify GREEN**

---

### Task 4: Remove Executable/Script Warning Banner

**Files:**
- Modify: `archivepeak/src/features/extract/ExtractView.tsx`
- Modify: `archivepeak/src/features/browse/BrowseView.tsx`
- Modify: `archivepeak/src/features/browse/MiniArchiveView.tsx`
- Modify: `archivepeak/tests/e2e/test_sprint1.py`

- [ ] **Step 1: Update `tests/e2e/test_sprint1.py` to assert warning banners are NOT rendered (RED)**
- [ ] **Step 2: Remove the `executableWarning` `<Banner>` blocks from `ExtractView.tsx`, `BrowseView.tsx`, and `MiniArchiveView.tsx` (and unused imports)**
- [ ] **Step 3: Run `python tests/e2e/test_sprint1.py` to verify GREEN**

---

### Task 5: Default Light Mode & Default Windows Automatic Accent Color

**Files:**
- Modify: `archivepeak/index.html`
- Modify: `archivepeak/src/theme/tokens.css`
- Modify: `archivepeak/src/stores/useAppStore.ts`
- Modify: `archivepeak/src/features/settings/SettingsView.tsx`
- Modify: `archivepeak/src/features/shell/AppShell.tsx`
- Modify: `archivepeak/src/ipc/system.ts`
- Modify: `archivepeak/src-tauri/src/system/mod.rs`
- Modify: `archivepeak/src-tauri/src/commands/system.rs`
- Modify: `archivepeak/src-tauri/src/lib.rs`
- Modify: `archivepeak/tests/e2e/test_stage1.py`
- Modify: `archivepeak/tests/e2e/test_stage8.py`

- [ ] **Step 1: Add Rust unit test for parsing Windows DWM `AccentColor` DWORD -> `#RRGGBB` + contrast/hover/subtle derivation**
- [ ] **Step 2: Implement `get_windows_accent_color` Tauri command (`HKCU\Software\Microsoft\Windows\DWM` `AccentColor` / `ColorizationColor`), add `'windows'` to `AccentPreset` as default, set `theme: 'light'` as default in `useAppStore.ts` + `index.html` + `tokens.css`, apply dynamic `--accent*` CSS variables in `AppShell.tsx`, and add `"Otomatis (Windows)"` / `"Automatic (Windows)"` chip in `SettingsView.tsx`.**
- [ ] **Step 3: Update `test_stage1.py` & `test_stage8.py` for Light + Windows accent defaults & run them (GREEN)**

---

### Task 6: Eliminate White Flash on Double-Click Before Mini Window Appears

**Files:**
- Modify: `archivepeak/src-tauri/tauri.conf.json`
- Modify: `archivepeak/src-tauri/src/lib.rs`
- Modify: `archivepeak/src-tauri/src/system/mod.rs`
- Modify: `archivepeak/src-tauri/src/commands/system.rs`
- Modify: `archivepeak/index.html`
- Modify: `archivepeak/src/ipc/window.ts`
- Modify: `archivepeak/src/features/shell/AppShell.tsx`

- [ ] **Step 1: Set `"visible": false` and `"backgroundColor": "#F6F7F9"` on `main` window in `tauri.conf.json`, exclude `StateFlags::VISIBLE` (and skip restoring saved full-window bounds when launching in mini-window mode) in `lib.rs`.**
- [ ] **Step 2: In `configure_main_window` (`system/mod.rs`), apply mini-window geometry (`780x560`, min `620x440`, centered) BEFORE showing, add `show_main_window` command (plus a 1.5s fallback timer in Rust `setup`), and call `showMainWindow()` in `AppShell.tsx` right after `takeStartupAction()` resolves and React commits its frame.**
- [ ] **Step 3: Add inline theme/background `<style>` in `index.html` so WebView2 never flashes white during script parse.**

---

### Task 7: Set ArchivePeak Logo on NSIS Setup Installer Icon

**Files:**
- Modify: `archivepeak/src-tauri/tauri.conf.json`

- [ ] **Step 1: Add `"installerIcon": "icons/icon.ico"` and `"uninstallerIcon": "icons/icon.ico"` under `bundle.windows.nsis` in `tauri.conf.json`.**

---

### Task 8: Right-Click Folder Compress Menu (`.zip`, `.7z`, `.rar`, `.tar.zst`, *Add to archive...*) & NSIS Auto-Registration

**Files:**
- Modify: `archivepeak/src-tauri/src/system/mod.rs`
- Modify: `archivepeak/src-tauri/shell-ext/src/lib.rs`
- Modify: `archivepeak/src/ipc/system.ts`
- Modify: `archivepeak/src/features/shell/AppShell.tsx`
- Create: `archivepeak/src-tauri/installer-hooks.nsh`
- Modify: `archivepeak/src-tauri/tauri.conf.json`

- [ ] **Step 1: Write unit tests in `system/mod.rs` for `--compress-zip`, `--compress-7z`, `--compress-rar`, `--compress-tar-zst` CLI parsing (`StartupMode::QuickCompress`) and folder-vs-archive menu subcommand structure.**
- [ ] **Step 2: Implement `QuickCompress` startup mode in `system/mod.rs` + `AppShell.tsx` (compact mini-progress execution compressing the target folder/files directly in place to `.zip` / `.7z` / `.rar` / `.tar.zst` without overwriting existing files).**
- [ ] **Step 3: Fix `win_reg::set_explorer_context_menu` so `Directory\shell\ArchivePeak` uses clean `MUIVerb` + `SubCommands` (`01AddToArchive`, `02CompressZip`, `03Compress7z`, `04CompressRar`, `05CompressTarZst`, `06Hash`) without `ExplorerCommandHandler` clobbering it, AND update `shell-ext/src/lib.rs` to inspect `IShellItemArray` (folders vs archive files vs regular files) so COM menu shows matching folder compress commands too (and rebuild `archivepeak_shell.dll`).**
- [ ] **Step 4: Add `installer-hooks.nsh` (`NSIS_HOOK_POSTINSTALL` & `NSIS_HOOK_PREUNINSTALL`) to automatically register/clean HKCU Explorer context menu and file associations during NSIS setup.**

---

### Task 9: Full End-to-End & Build Verification

- [ ] **Step 1: Run `cargo test` in `archivepeak/src-tauri`**
- [ ] **Step 2: Run `npm run build` and `cargo tauri build` (to build updated `archivepeak_shell.dll`, `archivepeak.exe`, and NSIS installer, and verify NSIS installer icon + hooks)**
- [ ] **Step 3: Run `python -m py_compile` and execute Playwright E2E test suite (`tests/e2e/*.py`) + register/verify local Explorer context menu**
