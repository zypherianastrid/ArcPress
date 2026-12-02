# Stage 8 Plan — Settings, OS Integration, CLI/Single-Instance & Final Polish

## Scope
1. **System Integration (`src-tauri/src/system/mod.rs`, `src-tauri/src/commands/system.rs`, `src-tauri/tauri.conf.json`)**:
   - Parse startup CLI arguments (`StartupAction`: open archive in Browse, extract archive to folder, or create archive from paths).
   - Forward CLI arguments from second instance via `tauri-plugin-single-instance` (`single-instance-action` event) and focus existing window.
   - Windows HKCU Registry integration (`reg.exe` / Win32 HKCU `Software\Classes`, zero UAC prompt):
     - Toggle Windows Explorer context menu (`* \shell\ArchivePeak` & `Directory\shell\ArchivePeak` with Browse / Extract Here / Create Archive verbs).
     - Toggle Archive File Associations (`.zip`, `.7z`, `.rar`, `.tar`, `.gz`, `.bz2`, `.xz`, `.zst`, `.lz4` -> `ArchivePeak.Archive` ProgID).
     - Clean cross-platform fallback (`supported: false` on non-Windows) + read current registration status.
   - Declare Windows NSIS `bundle.fileAssociations` in `tauri.conf.json`.
   - Export TypeScript bindings (`StartupAction`, `StartupMode`, `OsIntegrationStatus`) via `ts-rs`.

2. **Persistent Settings & Frontend Store (`src/stores/useAppStore.ts`, `src/ipc/system.ts`)**:
   - Persist theme (`dark` | `light` | `system`), accent, density, reducedMotion, locale, `defaultExtractDir`, `defaultPreset`, `defaultThreads`, `confirmDeleteOriginal`, `confirmClearHistory`, `confirmOverwrite`, `explorerContextMenu`, `fileAssociations` in `localStorage` (`archivepeak.settings.v1`).
   - Reactively resolve `system` theme via `window.matchMedia('(prefers-color-scheme: dark)')` on `<html data-resolved-theme>`.
   - Apply `defaultPreset`, `defaultThreads`, `defaultExtractDir`, `confirmClearHistory`, and `confirmOverwrite` across `CreateView`, `ExtractView`, and `HistoryView`.

3. **SettingsView (`src/features/settings/SettingsView.tsx`) & i18n (`src/i18n/strings.ts`)**:
   - Replace Stage 1 placeholder in `AppShell.tsx` with full modular `SettingsView`: Appearance (Theme + Accent + Density + Reduce Motion + Language), Compression & Extract Defaults, Confirmation Behavior, Windows System Integration (Explorer Context Menu + File Associations), and Reset to Defaults with `ConfirmDialog`.
   - Keep zero native interactive HTML elements and preserve Stage 1 `data-testid`s (`preview-theme-*`, `preview-accent-*`, `preview-density-*`, `preview-reduced-motion`, `preview-locale-*`) for backward compatibility.
