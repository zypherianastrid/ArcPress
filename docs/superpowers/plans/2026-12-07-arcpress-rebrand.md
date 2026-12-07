# ArcPress Total Rebrand Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebrand every visual icon, UI string, identifier, Rust crate, Windows Explorer shell extension, installer hook, documentation file, and test suite from ArchivePeak to ArcPress using `Arc-Press.svg`.

**Architecture:** Replace the SVG/PNG/ICO brand assets first from `Arc-Press.svg`, update the frontend TitleBar/HTML/stores/i18n/IPC with `archivepeak.*` -> `arcpress.*` localStorage fallback migration, update the Rust backend + shell extension + NSIS hooks + Cargo lockfiles offline, then update active documentation, QA fixtures, and Playwright E2E tests before verifying builds and tests.

**Tech Stack:** Tauri v2, React 18, TypeScript, Rust (MSVC), Windows `IExplorerCommand` COM DLL, NSIS, Python + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-arcpress-rebrand-design.md`

## Global Constraints

- Source logo is strictly `Arc-Press.svg` at repo root.
- Preserve existing UI layout, spacing, and `.ap-*` / `.apsig` / `.apvault` conventions.
- Offline Rust compilation (`CARGO_NET_OFFLINE=true`) must continue to succeed via updated `Cargo.lock` entries.
- Zero syntax errors (`py_compile`), zero TypeScript errors (`tsc --noEmit`), passing Rust tests (`cargo test --lib`), passing shell-ext release build, and passing Python Playwright E2E suite.

## Review Focus

- `Arc-Press.svg` uses `<feGaussianBlur>` and radial gradients; rasterizing via Chromium before `npx tauri icon` ensures the glow and gradients are preserved identically in `.png` and `.ico`.
- `TitleBar.tsx` `.ap-titlebar-logo` must not paint a conflicting `--accent` background behind the rounded tile of `Arc-Press.svg`, and `<img>` must have `aria-hidden="true"` or `alt=""` to avoid `dom_scanner.py` `missingAlt` failures.
- Existing `localStorage` settings/presets/backupProfiles/history under `archivepeak.*` should migrate cleanly when `arcpress.*` keys are missing.
- `src-tauri/shell-ext` release build produces `arcpress_shell.dll`, matching `tauri.conf.json`, `AppxManifest.xml`, `installer-hooks.nsh`, and `src-tauri/src/system/mod.rs`.
- `qa/fixtures/sample.zip` regenerated via `qa/tools/create_fixtures.py` so fixture bytes/comments/checksums stay consistent.

---

### Task 1: Regenerate App Icons and SVG Assets from `Arc-Press.svg`

**Files:**
- Read: `Arc-Press.svg`
- Create: `public/arcpress-icon.svg`
- Delete: `public/archivepeak-icon.svg`
- Modify: `src-tauri/icons/icon.svg`, `src-tauri/icons/32x32.png`, `src-tauri/icons/128x128.png`, `src-tauri/icons/128x128@2x.png`, `src-tauri/icons/icon.ico`

- [ ] **Step 1:** Copy `Arc-Press.svg` to `public/arcpress-icon.svg` and `src-tauri/icons/icon.svg`; remove `public/archivepeak-icon.svg`.
- [ ] **Step 2:** Render `Arc-Press.svg` at `1024x1024` transparent PNG in headless Chromium via Playwright, then run `npx tauri icon` against that PNG to generate `32x32.png`, `128x128.png`, `128x128@2x.png`, and multi-size `icon.ico` (16/32/48/128/256), and clean up temporary PNGs.
- [ ] **Step 3:** Inspect generated `128x128@2x.png` and `icon.ico` entry table to verify all resolutions exist and look crisp.

### Task 2: Rebrand Frontend UI, Stores, IPC, and i18n

**Files:**
- Modify: `index.html`, `package.json`, `package-lock.json`
- Modify: `src/ui/shell/TitleBar.tsx`, `src/ui/shell/TitleBar.css`
- Modify: `src/i18n/strings.ts`, `src/ipc/dialog.ts`, `src/ipc/system.ts`
- Modify: `src/stores/useAppStore.ts`, `src/stores/useJobStore.ts`
- Modify: `src/features/history/HistoryView.tsx`, `src/features/tools/ToolsView.tsx`, `src/features/showcase/ShowcaseView.tsx`
- Modify: `src/theme/tokens.css`, `src/ui/feedback/Feedback.css`, `src/ui/inputs/Choices.css`

- [ ] **Step 1:** Update `index.html` favicon (`/arcpress-icon.svg`) and `<title>ArcPress</title>`, plus `package.json` / `package-lock.json` name (`arcpress`).
- [ ] **Step 2:** Update `TitleBar.tsx` and `TitleBar.css` so `.ap-titlebar-logo` renders `<img src="/arcpress-icon.svg" alt="" width={24} height={24} data-tauri-drag-region="" />` (or crisp SVG) with transparent background and no clipping.
- [ ] **Step 3:** Update `strings.ts`, `dialog.ts`, `system.ts`, `HistoryView.tsx`, `ToolsView.tsx`, `ShowcaseView.tsx`, and CSS comments (`ArchivePeak` -> `ArcPress`).
- [ ] **Step 4:** Update `useAppStore.ts` and `useJobStore.ts` storage keys (`arcpress.*` with fallback read from `archivepeak.*`) and notification titles (`ArcPress ✓` / `ArcPress !`).
- [ ] **Step 5:** Run `npm run build` to verify TypeScript typecheck and Vite bundle succeed.

### Task 3: Rebrand Rust Backend, Tauri Config, Shell Extension, and NSIS Hooks

**Files:**
- Modify: `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`, `src-tauri/gen/schemas/capabilities.json`
- Modify: `src-tauri/installer-hooks.nsh`
- Modify: `src-tauri/shell-ext/Cargo.toml`, `src-tauri/shell-ext/Cargo.lock`, `src-tauri/shell-ext/AppxManifest.xml`, `src-tauri/shell-ext/src/lib.rs`
- Modify: `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/e2e.rs`, `src-tauri/src/system/mod.rs`
- Modify: `src-tauri/src/engine/asar_engine.rs`, `src-tauri/src/engine/iso_engine.rs`, `src-tauri/src/engine/rar_engine.rs`, `src-tauri/src/engine/tar_engine.rs`, `src-tauri/src/engine/tools.rs`, `src-tauri/src/engine/zip_engine.rs`, `src-tauri/src/security/crypto.rs`, `src-tauri/examples/perf_bench.rs`

- [ ] **Step 1:** Update `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, capabilities, and `installer-hooks.nsh`.
- [ ] **Step 2:** Update `src-tauri/shell-ext/*` (`arcpress_shell`, `ArcPress`, `arcpress.exe`, `arcpress.ico`) and build `cargo build --release --offline` in `src-tauri/shell-ext`.
- [ ] **Step 3:** Update all Rust source files and tests (`main.rs`, `lib.rs`, `e2e.rs`, `system/mod.rs`, `engine/*`, `security/crypto.rs`, `examples/perf_bench.rs`).
- [ ] **Step 4:** Run `cargo test --lib --offline` and `cargo check --examples --offline` in `src-tauri`.

### Task 4: Update Documentation, QA Tools/Fixtures, and E2E Tests

**Files:**
- Modify: `README.md`, `README.id.md`, `OPTIMIZATION_REPORT.md`, `PERFORMANCE_REPORT.md`
- Modify: `qa/QA_REPORT.md`, `qa/SCENARIOS.md`, `qa/run_qa_audit.py`, `qa/tools/connect_cdp.py`, `qa/tools/console_collector.py`, `qa/tools/create_fixtures.py`, `qa/tools/dom_scanner.py`, `qa/tools/screenshot_helper.py`
- Regenerate: `qa/fixtures/*` via `python qa/tools/create_fixtures.py`
- Modify: `tests/e2e/test_nanazip_parity.py`, `tests/e2e/test_stage1.py` .. `tests/e2e/test_stage8.py`

- [ ] **Step 1:** Update active docs, QA scripts/docs, and regenerate QA fixtures.
- [ ] **Step 2:** Update all `tests/e2e/test_*.py` docstrings and assertions (including `.ap-titlebar-logo` check for `arcpress-icon.svg` and `"ArcPress"` in `TitleBar`).
- [ ] **Step 3:** Run `python -m py_compile` on all modified Python files.

### Task 5: End-to-End Verification

- [ ] **Step 1:** Run global scan to confirm zero unintended `ArchivePeak` references remain outside `docs/superpowers/plans/2026-12-02..03-*` historical archives.
- [ ] **Step 2:** Run `npm run build`, `cargo test --lib --offline`, `cargo build --release --offline` (shell-ext), and Python Playwright tests (`tests/e2e/test_stage1.py`, `tests/e2e/test_nanazip_parity.py`, `qa/run_qa_audit.py --mode ui-fallback`), and inspect rendered screenshot visually.
