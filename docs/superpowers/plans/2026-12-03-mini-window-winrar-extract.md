# WinRAR-Style Mini-Window on Archive Double-Click Plan

> **For agent:** Execute cleanly in native session (no subagents). Follow TDD (RED -> GREEN) and verify with `check_syntax.py`, `cargo test`, `npm run build`, and full Playwright E2E regression.

**Goal:** When the user double-clicks any supported archive file (`.zip`, `.rar`, `.7z`, `.7zip`, `.iso`, `.tar.*`, `.asar`, etc.) to open it with ArchivePeak:
1. Open in a **compact WinRAR-style Mini-Window** (`780x560` centered, `minSize 620x440`, zero full-app sidebar navigation clutter) while offering a 1-click **"Tampilan Penuh" / "Full Window"** button to expand back to `1280x800`.
2. Extracting from the Mini-Window (or `BrowseView` **"Ekstrak Semua"**) **extracts ALL files inside the archive** (`selectedEntries: null`) by default.
3. Default extract destination is **automatically set inside the same directory as the original archive inside a subfolder named after the archive** (e.g. `D:\Downloads\Game.zip` -> `D:\Downloads\Game`), with automatic duplicate-root elimination (`eliminateDupRoot: true`) so archives containing a single matching top folder don't double-nest (`Game\Game`).

---

### Task 1: RED Test
- Create `tests/e2e/test_mini_window.py` (port `1441`) testing:
  - Opening `?mini=1&archive=D%3A%5CDownloads%5CProjectBundle.zip`, `.rar`, `.7z`, `.7zip`, `.iso`
  - Sidebar hidden; `[data-testid="mini-archive-window"]` visible
  - Default extract destination (`[data-testid="mini-dest-path"]`) auto-resolves to `D:\Downloads\<ArchiveStem>`
  - Clicking `[data-testid="mini-extract-all-btn"]` extracts all entries cleanly into `D:\Downloads\ProjectBundle` (`mini-done-banner`)
  - Clicking `[data-testid="mini-expand-btn"]` expands to full BrowseView (`browse-table`)
  - Full `BrowseView` exposes `browse-extract-all-btn`
  - Zero forbidden native HTML elements & zero uncaught page errors.

### Task 2: Rust Backend Support
- `src-tauri/src/system/mod.rs`: resize + center window to `780x560` (`minSize 620x440`) on `StartupMode::OpenBrowse` in `configure_main_window` & `handle_second_instance`; add `"7zip"` to `ARCHIVE_EXTENSIONS`.
- `src-tauri/src/engine/mod.rs` & `src-tauri/tauri.conf.json`: accept `.7zip` as `ArchiveFormatKind::SevenZ`.

### Task 3: Frontend Mini-Window & Extract-All UX
- `src/ipc/window.ts`: add `enterMiniWindowMode()` / `exitMiniWindowMode()`.
- `src/utils/format.ts`: accept `.7zip` cleanly in `isArchiveFileName` & `stripArchiveExtension`.
- Create `src/features/browse/MiniArchiveView.tsx` & `MiniArchiveView.css`: compact WinRAR-style archive viewer + inline editable destination path (`proposeExtractFolder(archivePath, 'archiveFolder', '')`) + **"Ekstrak Semua"** (extracts all entries with `selectedEntries: null`, `eliminateDupRoot: true`) + integrity test + info modal + password prompt + **"Tampilan Penuh"** toggle.
- `src/features/shell/AppShell.tsx`: track `miniMode`, enter mini-window automatically on `StartupMode::OpenBrowse` (or `?mini=1&archive=...`), render compact header + `MiniArchiveView`, allow switching seamlessly to full window.
- `src/features/browse/BrowseView.tsx`: add **"Ekstrak Semua"** (`browse-extract-all-btn`) defaulting directly to `proposeExtractFolder(archivePath, 'archiveFolder', '')`.
