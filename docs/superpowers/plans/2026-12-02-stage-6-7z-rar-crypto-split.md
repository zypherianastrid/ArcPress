# ArchivePeak Stage 6 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add 7z (create, list, extract, test, preview, atomic edit, solid, dictionary, filename encryption), RAR (read-only list, extract, test, preview), AES-256 + Argon2 encryption (for 7z, ZIP AES, and crypto primitives), and multi-volume split archives (`.001`/`.002`...) with UI password modal and 7z controls matching `Main.dc.html`.

**Architecture:**
- `src-tauri/src/security/crypto.rs`: Argon2id key derivation + AES-256-GCM authenticated cipher + `zeroize` cleanup.
- `src-tauri/src/engine/split_volume.rs`: `MultiVolumeReader` (`Read + Seek` over `.001`..`.NNN` parts) and atomic `split_file_into_volumes`.
- `src-tauri/src/engine/sevenz_engine.rs`: `SevenzEngine` implementing `ArchiveFormat` (create with solid/LZMA2/AES-256/header encryption, list, extract, test, preview, atomic edit).
- `src-tauri/src/engine/rar_engine.rs`: Read-only `RarEngine` implementing `ArchiveFormat` (list, extract, test, preview).
- `src-tauri/src/engine/zip_engine.rs`: Enable ZIP AES-256 encryption & password decryption.
- Frontend: Restore `7z` primary format in `CreateView` matching `Main.dc.html`, wire `splitVolumeBytes`, `password`, `encryptFilenames`, `solidArchive`, `dictionarySizeMb`, and add custom Password Prompt `Modal` in `ExtractView` & `BrowseView`.

---

### Task 1: Dependencies & Crypto + Split Volume Primitives (TDD)
- [ ] Add `sevenz-rust`, `unrar`, `aes-gcm`, `argon2`, `rand`, and `zip` (`aes-crypto`) to `Cargo.toml` and verify `cargo check`.
- [ ] Write & pass unit tests for `security::crypto` (Argon2id + AES-256-GCM roundtrip + wrong-password error) and `engine::split_volume` (split + `MultiVolumeReader` seek/read).

### Task 2: `SevenzEngine`, `RarEngine`, and ZIP AES Encryption (TDD)
- [ ] Write & pass unit tests for `SevenzEngine` (create, encrypted + filename-encrypted roundtrip, wrong-password detection, Zip Slip block, atomic edit add/rename/delete, split `.7z.001`).
- [ ] Implement `RarEngine` (read-only list/extract/test/preview + write rejection) and ZIP AES-256 encrypt/decrypt tests.
- [ ] Export updated `ts-rs` bindings and update `src/ipc/archive.ts`.

### Task 3: UI Integration & E2E Verification
- [ ] Write `tests/e2e/test_stage6.py` (RED) covering `7z` default/selection matching `Main.dc.html`, dictionary/solid/encrypt-filenames/split-volume controls, and password prompt Modal on encrypted archives.
- [ ] Update `CreateView.tsx`, `ExtractView.tsx`, `BrowseView.tsx`, and `src/i18n/strings.ts`.
- [ ] Run `cargo test`, `npm run build`, `check_syntax.py`, and Playwright E2E tests for Stages 1–6 (GREEN).
