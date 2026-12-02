# ArchivePeak Stage 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Initialize the ArchivePeak Tauri v2 + React 18 + TypeScript + Rust project structure, configuration files, design tokens, motion tokens, core UI primitives, and custom frameless TitleBar matching `ArchivePeak UI-project`.

**Architecture:**
- `src-tauri/` houses the Rust Tauri v2 backend with `decorations: false`, strict CSP, minimal capabilities, modular directories (`commands`, `engine`, `jobs`, `security`, `system`, `error.rs`), and Windows 11 snap-layout / single-instance / window-state integration.
- `src/` houses the Vite + React 18 strict TypeScript frontend with CSS custom-property design tokens (`tokens.css`), motion tokens & hooks (`motion.css`, `useMotion.ts`), internal DOM primitives (`Box`, `Stack`, `Text`, `Icon`, `Kbd`), custom `TitleBar`, and `AppShell` matching `ArchivePeak UI-project` without any native interactive HTML elements.

**Tech Stack:** Rust (stable), Tauri v2, React 18, TypeScript (`strict: true`, no `any`), Vite, Zustand, Python + Playwright (verification).

## Global Constraints
- No native interactive HTML elements (`<button>`, `<input>`, `<select>`, `<textarea>`, `<option>`, `<checkbox>`, `<dialog>`, `<details>`, `<progress>`, `<meter>`, `<datalist>`, `<a>` as button).
- No third-party UI libraries or animation libraries.
- Only `Box`, `Stack`, `Text`, `Icon` render raw HTML elements; all app code uses custom components.
- Full ARIA roles, `tabIndex`, focus-visible rings, keyboard navigation, and reduced-motion support.
- Visual parity with `ArchivePeak UI-project` (`#0E0F12`, `#15171B`, `#1C1F25`, `#7C9CFF`, `Inter`, 40px titlebar, 200px sidebar, 28px statusbar).

## Review Focus
- Frameless window dragging vs interactive children (`data-tauri-drag-region` must not swallow clicks on TitleBar controls or command pill).
- Windows 11 Snap Layouts & resize borders when `decorations: false`.
- Reduced motion (`prefers-reduced-motion` and Settings toggle) must still leave elements in their visible final state.
- Browser fallback when running Vite outside Tauri (for Playwright E2E testing and fast UI iteration).
- Strict TypeScript (`noImplicitAny`, `strict: true`) with zero `any`.

---

### Task 1: Project Configuration & Tauri v2 Backend Skeleton
- [ ] Create `package.json`, `tsconfig.json`, `tsconfig.node.json`, `vite.config.ts`, `index.html`.
- [ ] Generate valid `src-tauri/icons/icon.png` and `src-tauri/icons/icon.ico`.
- [ ] Create `src-tauri/Cargo.toml`, `src-tauri/build.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`.
- [ ] Write Rust unit tests in `src-tauri/src/error.rs` and `src-tauri/src/system/mod.rs` (RED -> GREEN) and create modular stubs (`main.rs`, `lib.rs`, `commands/mod.rs`, `engine/mod.rs`, `jobs/mod.rs`, `security/mod.rs`, `system/mod.rs`).
- [ ] Verify with `cargo test`.

### Task 2: Design Tokens, Motion Tokens, Store, i18n, and Primitives
- [ ] Create `src/theme/tokens.css` (dark, light, system, accents, density compact/comfortable, 4px grid, typography, radii, shadows, z-index, forced-colors) and `src/theme/reset.css` (`@layer`).
- [ ] Create `src/motion/motion.css` and `src/motion/useMotion.ts` (`usePresence`, `useTransitionState`, `useReducedMotion`).
- [ ] Create `src/i18n/strings.ts` (`id`, `en`) and `src/stores/useAppStore.ts` (Zustand).
- [ ] Create `src/ui/primitives/Box.tsx`, `Stack.tsx`, `Text.tsx`, `Icon.tsx`, `Kbd.tsx`.

### Task 3: Custom TitleBar, AppShell, and E2E Playwright Verification
- [ ] Write Python Playwright test `tests/e2e/test_stage1.py` first (RED), run syntax check + pytest to confirm failure before UI exists.
- [ ] Implement `src/ipc/window.ts`, `src/ui/shell/TitleBar.tsx`, `src/ui/shell/TitleBar.css`, `src/features/shell/AppShell.tsx`, `src/features/shell/AppShell.css`, `src/App.tsx`, `src/main.tsx`.
- [ ] Run `npx tsc --noEmit`, `npm run build`, `cargo test`, syntax check on `test_stage1.py`, and Playwright E2E test against Vite dev/preview server (GREEN).
- [ ] Perform workflow review of Stage 1 shell/titlebar UX and fix any issues.
