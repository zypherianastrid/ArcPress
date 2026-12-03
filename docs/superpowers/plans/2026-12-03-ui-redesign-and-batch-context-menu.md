# UI Redesign (`UI ArchivePeak Baru`) & Multi-Select Batch Context Menu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the entire ArchivePeak UI to match `UI ArchivePeak Baru` (`Main.dc.html`, `Ekstrak.dc.html`, `Jelajah.dc.html`, `Antrian.dc.html`, `Riwayat.dc.html`, `Pengaturan.dc.html`) with Light Mode + dynamic Automatic Windows DWM accent, and add full right-click multi-select **Batch Extraction** and **Batch Compression (Option A: separate archive per selected item)** across Windows Explorer COM (`archivepeak_shell.dll`), HKCU registry, Rust single-instance batch coalescing, and React UI.

**Architecture:**
- **Backend & Shell Extension (`src-tauri/shell-ext`, `src-tauri/src/system/mod.rs`, `src-tauri/installer-hooks.nsh`)**:
  - Enable `ExtractHere`, `ExtractSmart`, `ExtractTo` for multi-archive selections (`count > 1 && archive_count >= 1`) and dynamic multi-item labels (`Compress each to .zip (N items)`, `Extract each to separate folder (N)`) in `archivepeak_shell.dll`.
  - Add `MultiSelectModel = "Player"` on HKCU Explorer context-menu keys/verbs (and clean `*\shell\ArchivePeak` / `Directory\shell\ArchivePeak`) + add `--extract-here` verb cleanly.
  - Add a thread-safe `BatchCoalescer` in `system/mod.rs` inside `handle_second_instance` so when classic Explorer launches N processes in a rapid burst for multi-selected items (`"%1"`), all N paths are coalesced for the same batch mode cleanly instead of overwriting `StartupActionState`.
- **UI Design System (`src/theme/tokens.css`, `src/ui/**`, `src/features/**`)**:
  - Exact visual fidelity to `UI ArchivePeak Baru`: `#F6F7F9` canvas, `#FFFFFF` `20px`-radius cards (`.c`, `.ft`), `#E8EBF0` 1px borders, `#FAFBFC` dashed `16px`-radius `.dz` dropzones & empty states, pill buttons (`999px`, `#EEF1F5` / accent / soft red `#FDECEC`), pill search bar (`340px`, `999px`, `#F1F3F6`), borderless `208px` sidebar with soft dynamic accent tint pills (`#E3EEF6` / `--accent-nav-bg`), pill `SegmentedControl` with floating white indicator, `40px` `Select`/`TextField` inputs, `38×22px` switches, `48px` white `TitleBar`, borderless `32px` `StatusBar`, and steel-blue `#2A6F97` fallback while keeping `Automatic (Windows)` DWM accent dynamic.
- **Batch Flows (`QuickCompressView.tsx`, `BatchExtractView.tsx`, `ExtractView.tsx`, `AppShell.tsx`)**:
  - Multi-item `QuickCompress*` runs separate `createArchiveJob` per selected item (Option A) with per-item progress rows + incremental append if more paths arrive.
  - Multi-archive `ExtractSmart` / `ExtractHere` / `ExtractTo` supports both compact `BatchExtractView` (context menu rapid batch) and multi-archive queue inside `ExtractView`.

---

### Task 1: Multi-Select Context Menu & Backend Batch Coalescer (TDD)
- Add unit tests in `src-tauri/src/system/mod.rs` testing `coalesce_batch_action` (merging rapid same-mode multi-instance invocations, preserving distinct paths, and separating different modes).
- Update `StartupMode`, `parse_startup_args` (distinguish `ExtractHere` properly), `BatchCoalescer`, `win_reg::set_explorer_context_menu` (`MultiSelectModel = "Player"`, `02ExtractHere`), and `installer-hooks.nsh`.
- Update `src-tauri/shell-ext/src/lib.rs` to show Extract verbs when multiple archives are selected (`count >= 1`) and dynamic multi-item labels (`Compress each to .<ext> (<N> items)`), then rebuild `archivepeak_shell.dll` release.

### Task 2: Design System Tokens & UI Primitives (`tokens.css`, `Button`, `Choices`, `Inputs`, `Toggles`, `DropZone`, `Feedback`, `TitleBar`, `AppShell`)
- Update `src/theme/tokens.css`, `index.html`, `src/ui/shell/TitleBar.{tsx,css}`, `src/features/shell/AppShell.{tsx,css}`, `Button.css`, `Choices.css`, `Inputs.css`, `Toggles.css`, `DropZone.css`, `Feedback.{tsx,css}`, `Text.tsx`, `Data.css`, `Overlay.css` to match `UI ArchivePeak Baru` geometry and dynamic Windows accent (`--accent-nav-bg`, `--accent-nav-fg`, `--bg-dropzone`).

### Task 3: Redesign All Views & Add Batch Extract / Batch Compress Flows
- Redesign `CreateView.tsx` (`Main.dc.html`), `ExtractView.tsx` (`Ekstrak.dc.html` + multi-archive batch list), `BrowseView.tsx` (`Jelajah.dc.html`), `QueueView.tsx` (`Antrian.dc.html`), `HistoryView.tsx` (`Riwayat.dc.html`), `SettingsView.tsx` (`Pengaturan.dc.html`), plus restyle `ToolsView.tsx`, `MiniArchiveView.tsx`.
- Upgrade `QuickCompressView.tsx` for Option A multi-item separate archives (`Batch Compress (N item) -> .ext`), create `BatchExtractView.tsx` for rapid right-click multi-archive extraction, and wire incremental path appending in `AppShell.tsx`.

### Task 4: Verification, Tests, Local Installer, Git & Release
- Update `tests/e2e/test_stage1.py`, `test_mini_window.py`, add batch compression & batch extraction Playwright E2E checks, syntax-check all Python files (`py_compile`), run all Rust tests + Playwright E2E + `npm run build`.
- Re-capture screenshots cleanly, inspect them, rebuild `ArchivePeak_1.1.0_x64-setup.exe` (or bump to `v1.2.0` if user wants; check latest git version & update cleanly).
