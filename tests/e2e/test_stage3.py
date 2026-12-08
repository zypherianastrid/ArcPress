"""Verification suite for ArcPress Stage 3 (Rust engine, security guards, ts-rs bindings, and TS build)."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
BINDINGS_DIR = PROJECT_ROOT / "src" / "ipc" / "bindings"

EXPECTED_BINDINGS = [
    "AppMeta.ts",
    "ArchiveEntryInfo.ts",
    "ArchiveFormatKind.ts",
    "CompressionMethod.ts",
    "ConflictPolicy.ts",
    "CreateArchiveOptions.ts",
    "CreateResult.ts",
    "ErrorCode.ts",
    "ErrorPayload.ts",
    "EstimateResult.ts",
    "ExtractArchiveOptions.ts",
    "ExtractResult.ts",
    "JobKind.ts",
    "JobProgressEvent.ts",
    "JobSnapshot.ts",
    "JobStatus.ts",
    "SecurityLimits.ts",
    "TestResult.ts",
]


def run_stage3_checks() -> None:
    # 1. Run Rust unit & integration tests (also regenerates ts-rs bindings)
    cargo_res = subprocess.run(
        ["cargo", "test"],
        cwd=str(PROJECT_ROOT / "src-tauri"),
        capture_output=True,
        text=True,
        check=False,
    )
    assert cargo_res.returncode == 0, f"cargo test failed:\n{cargo_res.stdout}\n{cargo_res.stderr}"
    m = re.search(r"(\d+) passed; 0 failed", cargo_res.stdout)
    assert m and int(m.group(1)) >= 100, f"Unexpected cargo test summary:\n{cargo_res.stdout}"

    # 2. Verify all ts-rs bindings exist and map u64 to JS number (not bigint)
    for fname in EXPECTED_BINDINGS:
        fpath = BINDINGS_DIR / fname
        assert fpath.exists(), f"Missing ts-rs binding: {fpath}"
        content = fpath.read_text(encoding="utf-8")
        assert "bigint" not in content, f"Unexpected bigint in {fname}: {content}"

    # 3. Verify TypeScript strict typecheck + Vite build with new IPC bindings
    npm_res = subprocess.run(
        ["npm.cmd", "run", "build"],
        cwd=str(PROJECT_ROOT),
        capture_output=True,
        text=True,
        check=False,
    )
    assert npm_res.returncode == 0, f"npm run build failed:\n{npm_res.stdout}\n{npm_res.stderr}"


if __name__ == "__main__":
    run_stage3_checks()
    print("STAGE 3 VERIFICATION PASS")
