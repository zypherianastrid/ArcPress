# ArcPress Rebrand Design Spec

**Date:** 2026-12-07
**Status:** Approved

## Intent & Goals
Complete rebrand of **ArchivePeak** to **ArcPress** using the supplied logo [Arc-Press.svg](../../../Arc-Press.svg) across all application icons, custom TitleBar branding, frontend copy/storage/IPC, Rust backend crates/events/registry/installer hooks, Windows 11 `IExplorerCommand` shell extension, documentation, QA scripts, and E2E test suites.

## Unslop Direction
- **Product:** Native desktop archive and compression manager for Windows x64 (`ArcPress`).
- **Character:** Precise, fast, mechanical-yet-calm.
- **World:** Precision press hardware paired with cool dark slate and cyan-mint instrumentation anchored by `Arc-Press.svg`.
- **Moments:** The `Arc-Press.svg` emblem in the TitleBar, taskbar/installer icons, and live compression/transfer progress views.
- **Signature:** The dual-chevron arch and mint core badge from `Arc-Press.svg` used consistently across app icon, favicon, TitleBar, NSIS installer, and Explorer context menu.

## Decisions
1. **Logo & Icons:** Copy `Arc-Press.svg` to `public/arcpress-icon.svg` (removing `public/archivepeak-icon.svg`) and `src-tauri/icons/icon.svg`. Rasterize `Arc-Press.svg` at 1024x1024 with full SVG filter/gradient fidelity via Chromium/Playwright, then run `npx tauri icon` to generate `32x32.png`, `128x128.png`, `128x128@2x.png`, and multi-resolution `icon.ico`.
2. **TitleBar Integration:** Replace the old mountain-peak `<svg>` inside `TitleBar.tsx` with `<img src="/arcpress-icon.svg" ... />` (or clean SVG rendering) and remove the `--accent` background fill on `.ap-titlebar-logo` so the dark-navy rounded tile in `Arc-Press.svg` renders cleanly without clipping or color clash.
3. **Storage Migration:** Rename `localStorage` keys from `archivepeak.*` to `arcpress.*` (`arcpress.settings.v1`, `arcpress.customPresets.v1`, `arcpress.backupProfiles.v1`, `arcpress.history.v1`) with one-way fallback read migration from `archivepeak.*` if `arcpress.*` is absent.
4. **Windows & Crate Identifiers:**
   - Package & crates: `arcpress`, `arcpress_lib`, `arcpress_shell`
   - Tauri config: `productName: "ArcPress"`, `identifier: "com.arcpress.app"`, `ArcPress Archive`
   - Tauri event: `arcpress://startup-action`
   - Registry & NSIS: `HKCU\Software\Classes\*\shell\ArcPress`, `HKCU\Software\Classes\Directory\shell\ArcPress`, `ArcPress.Archive`, `arcpress.exe`, `arcpress_shell.dll`, `ArcPress Shell Command`, `ArcPress Archive`
   - ISO9660 volume/system ID: `ARCPRESS` / `ArcPress`
   - Ed25519 signature/update prefix: `arcpress-ed25519-v1:`, `arcpress-update-v1|`
5. **Preserved Abbreviations:** Retain `.ap-*` CSS class prefixes and `.apsig` / `.apvault` extensions, as `AP` matches **A**rc**P**ress naturally. Historical `docs/superpowers/plans/2026-12-02..03-*` files remain untouched as archival records.
