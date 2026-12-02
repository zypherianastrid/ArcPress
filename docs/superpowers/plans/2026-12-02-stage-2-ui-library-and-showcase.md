# ArchivePeak Stage 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the complete custom UI component library (Layout, Input, Feedback, Overlay, Data, Misc) with compositor-friendly animations/transitions, full ARIA + keyboard navigation, zero native interactive elements, and an internal Component Showcase page to interactively test every component.

**Architecture:**
- `src/ui/primitives/`: `Box`, `Stack`, `Grid`, `Divider`, `Spacer`, `ScrollArea`, `SplitPane`, `Icon`, `Kbd`, `Avatar`, `Text`.
- `src/ui/inputs/`: `Button`, `IconButton`, `TextField`, `PasswordField`, `NumberField`, `Checkbox`, `Radio`, `Switch`, `Select`, `Slider`, `SegmentedControl`, `Tabs`, `SearchField`, `PathField`, `TagInput`.
- `src/ui/feedback/`: `ProgressBar`, `CircularProgress`, `Toast`, `Tooltip`, `Badge`, `Skeleton`, `EmptyState`, `Banner`.
- `src/ui/overlay/`: `Modal`, `Drawer`, `ContextMenu`, `Popover`, `CommandPalette`, `ConfirmDialog`, `focusTrap.ts`.
- `src/ui/data/`: `VirtualList`, `VirtualTree`, `DataTable`, `Breadcrumb`, `TreeView`.
- `src/ui/misc/`: `DropZone`.
- `src/ui/index.ts`: Barrel export of all custom components.
- `src/features/showcase/ShowcaseView.tsx`: Internal UI Showcase reachable from Sidebar/CommandPalette (`Ctrl+K`) to inspect and test every component, state, animation, and keyboard flow.

## Global Constraints
- Zero forbidden native HTML elements (`button`, `input`, `select`, `textarea`, `option`, `dialog`, `details`, `progress`, `meter`, `datalist`, `a` as button).
- Zero third-party UI or animation libraries.
- Visual parity with `ArchivePeak UI-project`.
- Every overlay uses `usePresence` and waits for exit animation before unmount.

---

### Task 1: Layout & Misc Primitives (`Grid`, `Divider`, `Spacer`, `ScrollArea`, `SplitPane`, `Avatar`, `DropZone`, expanded `Icon`)
- [ ] Expand `Icon.tsx` with full icon set needed across all views & components.
- [ ] Implement `Grid`, `Divider`, `Spacer`, `ScrollArea` (custom non-native scrollbar), `SplitPane` (pointer + keyboard Arrow resizing), `Avatar`, `DropZone` (drag highlight + animated item list).

### Task 2: Input Components (15 components)
- [ ] Implement `Button`, `IconButton`, `TextField` (`contentEditable` single-line accessible textbox without `<input>`), `PasswordField` (show/hide toggle + 4-bar strength meter), `NumberField` (`spinbutton` + step controls).
- [ ] Implement `Checkbox`, `Radio` (+ `RadioGroup`), `Switch`, `Select` (animated dropdown + keyboard Arrow/Home/End/Typeahead), `Slider` (pointer drag + keyboard Arrow/PageUp/PageDown/Home/End).
- [ ] Implement `SegmentedControl`, `Tabs` (sliding indicator + ArrowLeft/ArrowRight), `SearchField` (clear button + shortcut), `PathField` (browse action + validation), `TagInput` (chip add/remove + Backspace/Enter).

### Task 3: Feedback, Overlay & Data Components
- [ ] Implement `ProgressBar`, `CircularProgress`, `Toast` (+ `ToastContainer` + store), `Tooltip`, `Badge`, `Skeleton`, `EmptyState`, `Banner`.
- [ ] Implement `focusTrap.ts`, `Modal`, `Drawer`, `ContextMenu`, `Popover`, `CommandPalette` (`Ctrl+K` wired globally!), `ConfirmDialog`.
- [ ] Implement `VirtualList`, `VirtualTree`, `DataTable` (resizable columns, sortable headers, virtualized rows), `Breadcrumb`, `TreeView`.

### Task 4: Showcase Page & TDD Playwright E2E Verification
- [ ] Write `tests/e2e/test_stage2.py` first (RED), verify syntax and confirm failure before Showcase is mounted.
- [ ] Build `ShowcaseView.tsx` and wire into `AppShell` (plus global `CommandPalette` `Ctrl+K` integration!).
- [ ] Run `npx tsc --noEmit && npm run build`, `cargo test`, `check_syntax.py`, and `python tests/e2e/test_stage2.py` (GREEN).
- [ ] Perform workflow review across all custom controls & keyboard/overlay interactions.
