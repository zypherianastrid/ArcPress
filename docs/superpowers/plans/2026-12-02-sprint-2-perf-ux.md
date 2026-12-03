# Sprint 2 Implementation Plan (Performance & UX)

> **For agent:** Execute cleanly step-by-step in native session (no subagents). Follow TDD (RED -> GREEN -> Refactor) and run `check_syntax.py`, `cargo test`, `npm run build`, and all Playwright E2E scripts before completion.

**Goal:** Deliver Sprint 2 optimizations from `OPTIMIZATION_REPORT.md`: full keyboard & virtualized scroll-into-view navigation + synced header scroll on data components (`VirtualList`, `VirtualTree`, `TreeView`, `DataTable`), interactive ZIP Archive Comment editor (`Ctrl+Z` + Properties modal + Rust `set_archive_comment` command), and persistent Custom Compression Presets (`CreateView` + `useAppStore`).

---

### Task 1: RED Tests (Playwright E2E + Rust Unit Test)
- **Files:**
  - Create `tests/e2e/test_sprint2.py`
  - Modify `src-tauri/src/engine/zip_engine.rs` (unit test `zip_sets_and_reads_comment`)
- **Checks:**
  1. Showcase -> Data & Feedback tab:
     - `VirtualTree` (`[data-testid="sc-virtualtree"]`) exposes `[role="treeitem"]`, supports `ArrowDown`/`ArrowRight`/`ArrowLeft`/`Home`/`End` with `aria-expanded` toggle.
     - `DataTable` (`[data-testid="sc-table"]`) supports `Home`, `End`, and cross-row `ArrowDown` moving selection & focus cleanly.
  2. `BrowseView` (`Ctrl+Z` ZIP comment editor):
     - Drop demo ZIP `sprint2-notes.zip`, press `Control+z`, `[data-testid="browse-info-modal"]` opens, type comment in `[data-testid="browse-comment-input"]`, click `[data-testid="browse-comment-save"]`, `[data-testid="browse-comment-saved"]` / comment display reflects the saved comment.
  3. `CreateView` Custom Presets:
     - Open Create -> expand Advanced (`[data-testid="create-advanced-toggle"]`), adjust level/method, open/enter name in `[data-testid="create-preset-name-input"]`, click `[data-testid="create-preset-save-btn"]`, reload page (`page.reload()`), reopen Create -> Advanced -> verify custom preset remains persisted in `[data-testid="create-preset-select"]` options and can be deleted cleanly with `[data-testid="create-preset-delete-btn"]`.
  4. Zero forbidden native tags (`<button>`, `<input>`, `<select>`, `<textarea>`, etc.).
- **Verify RED:** Run `check_syntax.py` + `cargo test` + `python tests/e2e/test_sprint2.py` and confirm failure.

---

### Task 2: Data Components Keyboard Nav, Virtual Scroll-Into-View & Table Synced Horizontal Scroll (`[OPTIMASI-13]`)
- **Files:**
  - Modify `src/ui/data/DataComponents.tsx`
  - Modify `src/ui/data/DataTable.tsx`
  - Modify `src/ui/data/Data.css`
- **Changes:**
  - `VirtualList`: add `viewportRef`, scroll focused/selected index into viewport when moving outside visible bounds, handle `ArrowDown`/`ArrowUp`/`Home`/`End` and focus target row via `requestAnimationFrame` on `[data-virtual-index]`.
  - `TreeView`: add `Home`/`End` navigation across visible `[role="treeitem"]` nodes alongside existing `ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`.
  - `VirtualTree`: upgrade from `VirtualList` wrapper to native `role="tree"` + `role="treeitem"`, `aria-level`, `aria-expanded`, indent levels, `ArrowDown`/`ArrowUp`/`ArrowRight`/`ArrowLeft`/`Home`/`End` (including jumping to parent node on `ArrowLeft` when collapsed/leaf and virtual scroll-into-view).
  - `DataTable`: sync `headerRef.current.scrollLeft = scrollLeft` via `ScrollArea` `onScrollViewport`, support `Home`/`End`/cross-slice `ArrowDown`/`ArrowUp` using `[data-table-index]` + programmatic viewport scrolling.

---

### Task 3: ZIP Archive Comment Editor (`Ctrl+Z`, `[OPTIMASI-14]`)
- **Files:**
  - Modify `src-tauri/src/engine/zip_engine.rs` (`pub fn set_zip_comment`)
  - Modify `src-tauri/src/commands/archive.rs` (`pub async fn set_archive_comment`)
  - Modify `src-tauri/src/lib.rs` (register `set_archive_comment`)
  - Modify `src/ipc/archive.ts` (`export async function setArchiveComment`)
  - Modify `src/features/browse/BrowseView.tsx` (`Ctrl+Z` opens `browse-info-modal` & focuses `[data-testid="browse-comment-input"]`; editable `TextField` + Save button wired to `setArchiveComment` in Tauri runtime and local state in browser preview)
  - Modify `src/i18n/strings.ts` (bilingual labels)

---

### Task 4: Persistent Custom Compression Presets (`[OPTIMASI-15]`)
- **Files:**
  - Modify `src/stores/useAppStore.ts` (add `CustomCompressionPreset`, `customPresets` persisted under `archivepeak.customPresets.v1`, `saveCustomPreset`, `deleteCustomPreset`)
  - Modify `src/features/create/CreateView.tsx` (`Select` with `data-testid="create-preset-select"`, `TextField` `data-testid="create-preset-name-input"`, Save `Button` `data-testid="create-preset-save-btn"`, Delete `Button` `data-testid="create-preset-delete-btn"`)
  - Modify `src/i18n/strings.ts`

---

### Task 5: GREEN Verification
- Run `cargo test --quiet` (`src-tauri`)
- Run `npm run build`
- Run `python "C:\Users\Administrator\.gemini\config\scripts\check_syntax.py"` on all `tests/e2e/*.py`
- Run all Playwright E2E scripts (`test_stage1,2,4,5,6,7,8`, `test_nanazip_parity`, `test_sprint1`, `test_sprint2`).
