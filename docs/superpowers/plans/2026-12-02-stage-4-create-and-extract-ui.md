# ArchivePeak Stage 4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the Create Archive and Extract Archive features in React/TypeScript matching `ArchivePeak UI-project` (`Main.dc.html`), connected to the Stage 3 Rust Tauri backend with 2–3 step novice-friendly workflows, collapsible advanced settings, live progress, and translated structured error guidance.

**Architecture:**
- `src/ipc/dialog.ts`: Typed wrapper around `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs` / path helpers, and Tauri webview drag-drop events with browser fallback.
- `src/stores/useJobStore.ts`: Zustand store tracking active/completed jobs, progress, speed, ETA, and history.
- `src/utils/format.ts` & `src/i18n/errors.ts`: Byte/duration formatting, smart output path derivation, and localized `ErrorCode` messages + recovery hints.
- `src/features/create/CreateView.tsx`: Matches `Main.dc.html` layout with DropZone, reorderable/removable source list, right Settings card, collapsible "Lanjutan", double-confirmation when deleting originals, live size estimate, progress & post-completion quick actions.
- `src/features/extract/ExtractView.tsx`: 2-step extract flow with archive DropZone/picker, mode selector (`Ke folder arsip`, `Ekstrak di sini`, `Custom`), collapsible "Lanjutan", live progress, and quick actions.
- `src/features/shell/AppShell.tsx`: Renders `CreateView` & `ExtractView` for `create`/`extract` nav items, wires global drag-and-drop and live StatusBar speed/ETA.

---

### Task 1: Job Store, Dialog IPC, Formatting, and Error Localization
- [ ] Create `src/utils/format.ts` (bytes, ETA, smart output path & format mapping).
- [ ] Create `src/i18n/errors.ts` (localized messages + recovery hints for all Rust `ErrorCode` variants) and expand `src/i18n/strings.ts`.
- [ ] Create `src/ipc/dialog.ts` (Tauri dialog file/folder/save pickers + shell reveal/copy helpers with browser fallback).
- [ ] Create `src/stores/useJobStore.ts` (tracks active jobs, progress events, pause/resume/cancel).

### Task 2: `CreateView` & `ExtractView` + `AppShell` Integration
- [ ] Write `tests/e2e/test_stage4.py` first (RED) and verify it fails before `CreateView`/`ExtractView` exist.
- [ ] Build `src/features/create/CreateView.tsx` and `CreateView.css` matching `Main.dc.html`.
- [ ] Build `src/features/extract/ExtractView.tsx` and `ExtractView.css`.
- [ ] Wire both into `AppShell.tsx` and update `StatusBar` to display live active job speed/ETA.

### Task 3: Verification & Workflow Review
- [ ] Run `npm run build`, `cargo test`, `check_syntax.py`, and `test_stage1.py`, `test_stage2.py`, `test_stage3.py`, `test_stage4.py` (GREEN).
- [ ] Review novice user workflows (<=3 steps Create, <=2 steps Extract, clear defaults, inline validation) and fix any friction.
