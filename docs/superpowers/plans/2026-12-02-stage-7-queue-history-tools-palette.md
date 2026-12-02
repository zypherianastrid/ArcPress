# ArchivePeak Stage 7 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement the Queue view (matching `Queue.dc.html`), persistent History view, Archive Tools (BLAKE3/SHA-256/CRC32 Checksum + Compare, Integrity Test, Format Convert, Merge Archives, Compression Benchmark with Ratio vs Speed chart), system notifications, and expanded `Ctrl+K` Command Palette.

**Architecture:**
- `src-tauri/src/engine/tools.rs` & `commands/tools.rs`: Streaming multi-hash checksum (`blake3`, `sha2`, `crc32fast`), atomic archive convert & merge via `tempfile::TempDir` + `ArchiveFormat` engines, and compression benchmark runner.
- `src/stores/useJobStore.ts`: Add priority, retry metadata, persistent local `history` (`localStorage`), and Tauri notification dispatch on terminal job states.
- `src/features/queue/QueueView.tsx`: Matches `Queue.dc.html` with status filter `SegmentedControl`, concurrency `Select`, job cards with Pause/Resume/Retry/Cancel/Priority controls, and `ProgressBar`.
- `src/features/history/HistoryView.tsx`: Searchable, filterable persistent job history with quick actions (`Open in Browse`, `Copy path`, `Clear`).
- `src/features/tools/ToolsView.tsx`: Tabbed custom UI for Checksum & Compare, Integrity Test, Convert Format, Merge Archives, and Benchmark Ratio-vs-Speed SVG chart.

---

### Task 1: Rust Tools Engine & IPC (`blake3`, `sha2`, `tempfile`)
- [ ] Move `tempfile = "3"` to `[dependencies]` and add `blake3 = "1"`, `sha2 = "0.10"` in `Cargo.toml`.
- [ ] Write unit tests in `engine/tools.rs` for `compute_checksum`, `convert_archive`, `merge_archives`, and `run_benchmark`.
- [ ] Implement `engine/tools.rs`, `commands/tools.rs`, register in `lib.rs`, export `ts-rs` bindings, and update `src/ipc/archive.ts`.

### Task 2: Queue, History, Tools UI, and Command Palette + TDD E2E
- [ ] Write `tests/e2e/test_stage7.py` (RED) covering QueueView (`Queue.dc.html` parity, filters, concurrency, pause/resume/retry), HistoryView persistence/filtering, ToolsView (Checksum match/mismatch, Convert, Merge, Benchmark chart), and expanded `Ctrl+K` CommandPalette.
- [ ] Update `useJobStore.ts` + implement `QueueView.tsx`, `HistoryView.tsx`, `ToolsView.tsx`, and wire into `AppShell.tsx` + `strings.ts`.
- [ ] Run `cargo test`, `npm run build`, `check_syntax.py`, and Playwright E2E tests (GREEN).
