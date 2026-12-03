# Sprint 3 Implementation Plan (NanaZip Advanced Features)

> **For agent:** Execute cleanly step-by-step in native session (no subagents). Follow TDD (RED -> GREEN) and verify with `check_syntax.py`, `cargo test`, `npm run build`, and full Playwright E2E regression.

**Goal:** Implement Sprint 3 deliverables from `OPTIMIZATION_REPORT.md`:
1. **Read-Only ASAR (`.asar`) & ISO9660/Joliet (`.iso`) Engines** — full `list`, `extract` (with Zip Slip, `BombGuard`, streaming writes, and Zone.Identifier MoTW propagation), `test_integrity`, and `preview_entry` support across Rust backend, TypeScript types, UI helpers, DropZones, and Windows file associations.
2. **Batch `.sha256` / `.sfv` Manifest Verifier & History CSV Export** — multi-line manifest parser + path-traversal-guarded file verifier in `tools.rs` & `ToolsView.tsx`; RFC-4180 + formula-injection-safe CSV analytics export in `HistoryView.tsx` + `commands/tools.rs`.
3. **Windows 11 Modern `IExplorerCommand` COM Shell Extension (`src-tauri/shell-ext/`)** — dedicated Rust `cdylib` (`archivepeak_shell.dll`) implementing `IExplorerCommand` + `IEnumExplorerCommand` + `IClassFactory`, sparse package `AppxManifest.xml`, and automatic HKCU `CLSID` / `ExplorerCommandHandler` registration when `archivepeak_shell.dll` sits alongside `archivepeak.exe` (with transparent graceful fallback to cascaded HKCU `SubCommands` when absent) + Settings status UI.

---

### Task 1: Sprint 3 Plan & RED Tests
- **Files:**
  - Create `tests/e2e/test_sprint3.py` (Playwright E2E on port `1439`).
  - Verify RED failure via `check_syntax.py` + `python tests/e2e/test_sprint3.py`.

### Task 2: Read-Only ASAR & ISO9660/Joliet Archive Engines (`[OPTIMASI-16]`)
- **Files:**
  - Create `src-tauri/src/engine/asar_engine.rs` (Electron ASAR Chromium Pickle + JSON tree parser, symlink/`..` rejection, `BombGuard`, streaming `extract`, `preview_entry`, unit tests including path-traversal rejection).
  - Create `src-tauri/src/engine/iso_engine.rs` (ISO9660 PVD ASCII + Joliet SVD UTF-16BE parser, cycle/depth guard, `BombGuard`, streaming sector copy `extract`, `preview_entry`, unit tests with PVD + Joliet in-memory `.iso` builders).
  - Modify `src-tauri/src/engine/mod.rs` (register `Asar`, `Iso` in `ArchiveFormatKind` + `engine_for_format` + export bindings cleanly).
  - Modify `src-tauri/src/system/mod.rs` & `src-tauri/tauri.conf.json` (include `"asar"`, `"iso"` in `ARCHIVE_EXTENSIONS` and `fileAssociations`).
  - Modify `src/ipc/bindings/ArchiveFormatKind.ts`, `src/utils/format.ts`, `src/features/browse/BrowseView.tsx`, `src/features/extract/ExtractView.tsx` (recognize `.asar`/`.iso`, demo listings in browser preview, read-only edit indicator).

### Task 3: Batch `.sha256` / `.sfv` Verifier & History CSV Export (`[OPTIMASI-17]`)
- **Files:**
  - Modify `src-tauri/src/engine/tools.rs` (`BatchChecksumEntry`, `verify_checksum_manifest` supporting GNU `.sha256`/`.sha512`/`.blake3`/`.md5` and `.sfv`, traversal check inside `base_dir`, unit tests).
  - Modify `src-tauri/src/commands/tools.rs`, `src-tauri/src/lib.rs`, `src/ipc/archive.ts` (`verify_checksum_manifest`, `save_history_csv`).
  - Modify `src/features/tools/ToolsView.tsx` (Batch `.sha256`/`.sfv` verifier section inside Checksum tab).
  - Modify `src/features/history/HistoryView.tsx` & `src/i18n/strings.ts` (RFC-4180 + formula-safe CSV export button `history-export-csv`).

### Task 4: Windows 11 `IExplorerCommand` COM Shell Extension (`[OPTIMASI-18]`)
- **Files:**
  - Create `src-tauri/shell-ext/Cargo.toml` (`cdylib` using cached `windows` `0.62` crate).
  - Create `src-tauri/shell-ext/src/lib.rs` (`DllGetClassObject`, `DllCanUnloadNow`, `IClassFactory`, `IExplorerCommand`, `IEnumExplorerCommand`, launching sibling `archivepeak.exe`).
  - Create `src-tauri/shell-ext/AppxManifest.xml` (Win11 sparse package manifest declaring `desktop4:FileExplorerContextMenus` + COM server).
  - Modify `src-tauri/src/system/mod.rs` & `src/ipc/system.ts` & `src/features/settings/SettingsView.tsx` (`shellExtensionAvailable` field on `OsIntegrationStatus`, COM `CLSID` + `ExplorerCommandHandler` HKCU registration when `archivepeak_shell.dll` is present, Settings Win11 badge `settings-win11-shell-info`).

### Task 5: GREEN Verification
- Build `src-tauri/shell-ext` (`cargo build --release --manifest-path src-tauri/shell-ext/Cargo.toml`).
- Run `cargo test --quiet` in `src-tauri`.
- Run `npm run build` (`tsc --noEmit && vite build`).
- Run `check_syntax.py` on all 11 `.py` E2E scripts.
- Run all 11 Playwright E2E scripts (`test_stage1,2,4,5,6,7,8`, `test_nanazip_parity`, `test_sprint1`, `test_sprint2`, `test_sprint3`).
