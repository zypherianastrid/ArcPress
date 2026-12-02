# ArchivePeak Stage 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the Rust archive engine (ZIP, TAR, TAR.GZ/BZ2/XZ/ZST, and single-file GZ/BZ2/XZ/ZST/LZ4), security guards (Zip Slip, Zip Bomb, symlink safety, zeroize secrets), concurrent JobManager (pause/resume/cancel, <=30Hz throttled progress via Tauri Channel), and typed IPC commands + TS bindings.

**Architecture:**
- `src-tauri/src/security/`: `path_guard.rs` (Zip Slip + safe dest + symlink check), `bomb_guard.rs` (ratio/entries/total-size streaming guard), `secret.rs` (`SecretString` with `ZeroizeOnDrop`).
- `src-tauri/src/engine/`: `mod.rs` (`ArchiveFormat` trait, format detection, options/results with `ts-rs`), `zip_engine.rs`, `tar_engine.rs`, `single_engine.rs`, `estimator.rs` (sampling + glob filtering).
- `src-tauri/src/jobs/`: `mod.rs` (`JobManager`, concurrency semaphore, pause gate, cancellation token, <=30Hz throttled `Channel` progress emitter).
- `src-tauri/src/commands/`: Tauri IPC commands wired in `lib.rs` and mirrored in `src/ipc/archive.ts`.

---

### Task 1: Cargo Dependencies & Security Guards (`security/`)
- [ ] Add `zip`, `tar`, `flate2`, `bzip2`, `xz2`, `zstd`, `lz4_flex`, `rayon`, `walkdir`, `globset`, `crc32fast`, `zeroize`, `uuid`, `tempfile` (dev) to `Cargo.toml`.
- [ ] Write failing unit tests for `BombGuard`, symlink safety, destination path validation, and `SecretString` redaction (RED).
- [ ] Implement `security/path_guard.rs`, `security/bomb_guard.rs`, `security/secret.rs` (GREEN).

### Task 2: `ArchiveFormat` Trait, ZIP Engine, TAR.* Engine, Single-File Engine
- [ ] Write failing unit tests for ZIP create/list/extract/test/cancel/zip-slip/bomb-guard and TAR/TAR.GZ/TAR.BZ2/TAR.XZ/TAR.ZST/GZ/ZST/LZ4 roundtrips (RED).
- [ ] Implement `engine/mod.rs`, `engine/zip_engine.rs`, `engine/tar_engine.rs`, `engine/single_engine.rs`, `engine/estimator.rs` with atomic `.ap.tmp` write + cleanup on cancel/error (GREEN).

### Task 3: JobManager, Throttled Progress Channel, & Tauri Commands
- [ ] Write failing unit tests for `JobManager` (concurrency queue, pause/resume, cancellation, <=30Hz progress throttle) (RED).
- [ ] Implement `jobs/mod.rs`, `commands/archive.rs`, register in `lib.rs` & `capabilities/default.json`, export `ts-rs` bindings, and wire `src/ipc/archive.ts` (GREEN).
- [ ] Verify with `cargo test`, `npm run build`, and Python verification script `tests/e2e/test_stage3.py`.
