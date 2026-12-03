# Sprint 4+ Implementation Plan (Long-Term Differentiators)

> **For agent:** Execute cleanly step-by-step in native session (no subagents). Follow TDD (RED -> GREEN) and verify offline builds, `check_syntax.py`, `cargo test`, `npm run build`, and full Playwright E2E suite.

**Goal:** Implement Sprint 4+ features from `OPTIMIZATION_REPORT.md` cleanly using zero un-cached dependencies:
1. **Dual-Pane File Manager (`OS ↔ Archive`, `[OPTIMASI-19]`)**: `list_local_directory` IPC in `system/mod.rs` & `commands/system.rs` (`symlink_metadata` safe traversal, directory navigation + drive/home defaults), plus togglable left local filesystem pane in `BrowseView.tsx` (`browse-dual-pane-toggle`, `browse-local-pane`, `browse-local-table`, `browse-dual-add-btn`) allowing direct transfer into open editable archives or extraction into local dir.
2. **Ed25519 Archive Signing & Cascade Vault (`[OPTIMASI-20]`)**:
   - Pure-Rust RFC 8032 Ed25519 over Curve25519 (verified against RFC 8032 Section 7.1 test vectors) using `sha2::Sha512` in `src-tauri/src/security/ed25519.rs`, with `.apsig` sidecar sign/verify helpers.
   - Dual-cipher Cascade Vault encryption (`AES-256-GCM` outer + `BLAKE3` keyed stream + keyed MAC over 512-bit Argon2id key split) in `src-tauri/src/security/crypto.rs` (`encrypt_cascade_vault` / `decrypt_cascade_vault` -> `.apvault`).
   - New **"Brankas & Ed25519"** (`security`) tab in `ToolsView.tsx` + commands in `commands/tools.rs` & `lib.rs`.
3. **Offline Scheduled Backup & Signed Update Verifier (`[OPTIMASI-21]`)**:
   - `ScheduledBackupProfile` store in `useAppStore.ts` (`archivepeak.backupProfiles.v1`) + Rust `run_backup_profile` command with retention pruning (`retentionCount`, symlink-safe) + background Tokio scheduler interval in `lib.rs`.
   - Offline release update manifest verifier (`verify_update_manifest` verifying semver + Ed25519 signature over canonical release payload).
   - UI cards in `SettingsView.tsx` (`settings-backup-section`, `settings-updater-section`).

---

### Task 1: Sprint 4 Plan & RED Playwright Test
- Write `tests/e2e/test_sprint4.py` (port `1440`) and verify RED failure via `check_syntax.py` + `python tests/e2e/test_sprint4.py`.

### Task 2: Dual-Pane OS ↔ Archive File Manager (`[OPTIMASI-19]`)
- `src-tauri/src/system/mod.rs` & `src-tauri/src/commands/system.rs` (`LocalDirEntry`, `LocalDirListing`, `list_local_directory`).
- `src/ipc/system.ts` & `src/features/browse/BrowseView.tsx` (Dual-pane split view, local breadcrumb/Up nav, "Add -> Archive" & "Extract -> Local").

### Task 3: RFC 8032 Ed25519 Signing & Cascade Vault (`[OPTIMASI-20]`)
- `src-tauri/src/security/ed25519.rs` (pure-Rust RFC 8032 Ed25519 + RFC 8032 vector tests), `src-tauri/src/security/crypto.rs` (`encrypt_cascade_vault`, `decrypt_cascade_vault`), `src-tauri/src/security/mod.rs`.
- `src-tauri/src/commands/tools.rs` & `src-tauri/src/lib.rs` & `src/ipc/archive.ts` & `src/features/tools/ToolsView.tsx`.

### Task 4: Offline Scheduled Backup & Signed Update Verifier (`[OPTIMASI-21]`)
- `src-tauri/src/engine/tools.rs` & `src-tauri/src/commands/tools.rs` (`run_backup_profile`, `verify_update_manifest` + unit tests).
- `src/stores/useAppStore.ts`, `src/ipc/system.ts`, `src/features/settings/SettingsView.tsx`.

### Task 5: Full GREEN Verification
- Run `cargo test --quiet` (`src-tauri`), `npm run build`, `check_syntax.py`, and all 12 Playwright E2E scripts (`test_stage1,2,4,5,6,7,8`, `test_nanazip_parity`, `test_sprint1..4`).
