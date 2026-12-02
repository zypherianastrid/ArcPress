# ArchivePeak Stage 5 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement the Browse Archive feature (Table & Tree views, search/filter, breadcrumb folder navigation, inline preview for text/code/JSON/images, atomic ZIP entry add/rename/delete, integrity test, and selected-entry extraction) matching `Browse.dc.html`.

**Architecture:**
- `src-tauri/src/engine/zip_engine.rs` & `engine/mod.rs`: Add `preview_entry`, `add_entries`, `rename_entry`, `delete_entries` (atomic copy via `AtomicOutputFile` + `raw_copy_file` + `sanitize_entry_path` + `BombGuard`).
- `src-tauri/src/commands/archive.rs`: Expose `preview_archive_entry`, `add_archive_entries`, `rename_archive_entry`, `delete_archive_entries` with `ts-rs` bindings.
- `src/features/browse/BrowseView.tsx`: Matches `Browse.dc.html` with Breadcrumb, `Tambah`, `Uji integritas`, `Ekstrak terpilih`, `SearchField`, `Tabel`/`Tree` `SegmentedControl`, `DataTable` + `TreeView`, custom `ContextMenu`, collapsible 300px right detail/preview panel, Rename `Modal`, and Delete `ConfirmDialog`.

---

### Task 1: Rust Preview & Atomic ZIP Edit Operations (TDD)
- [ ] Write failing Rust tests in `zip_engine.rs` for `preview_entry` (text, JSON, binary cap) and atomic `add`/`rename`/`delete` (plus Zip Slip rejection on rename).
- [ ] Implement `PreviewKind`, `EntryPreview`, `preview_entry`, and atomic ZIP edit helpers in `zip_engine.rs` & `engine/mod.rs`.
- [ ] Expose Tauri commands in `commands/archive.rs` & `lib.rs`, regenerate `ts-rs` bindings, and update `src/ipc/archive.ts`.

### Task 2: `BrowseView` UI & Playwright E2E Verification (TDD)
- [ ] Write `tests/e2e/test_stage5.py` (RED) covering `Browse.dc.html` parity, search/filter, Table/Tree toggle, detail panel toggle & preview (JSON/text/image), ContextMenu (`Pratinjau`, `Ekstrak ke…`, `Ganti nama`, `Salin path`, `Hapus`), Rename modal (`F2`), and Delete confirm (`Del`).
- [ ] Implement `src/features/browse/BrowseView.tsx`, `BrowseView.css`, and wire into `AppShell.tsx` + `src/i18n/strings.ts`.
- [ ] Run `cargo test`, `npm run build`, `check_syntax.py`, and Playwright E2E tests for Stages 1–5 (GREEN).
