#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== [1/7] Checking qa/QA_REPORT.md ==="
if [ ! -s "qa/QA_REPORT.md" ]; then
  echo "FAIL: qa/QA_REPORT.md is missing or empty" >&2
  exit 1
fi

python - <<'PY'
from pathlib import Path
import re, sys

report = Path("qa/QA_REPORT.md").read_text(encoding="utf-8")
lines = [l for l in report.splitlines() if l.strip().startswith("|") and not l.strip().startswith("|---")]
# Skip header rows; check finding rows starting with | QA-
findings = [l for l in lines if re.match(r"^\|\s*QA-\d+", l.strip())]
if not findings:
    print("FAIL: qa/QA_REPORT.md contains no QA-xx finding rows", file=sys.stderr)
    sys.exit(1)

for row in findings:
    cols = [c.strip() for c in row.strip().strip("|").split("|")]
    # Expected columns: ID | Severity | Area | Status | Steps | Expected vs Actual | Evidence | Root Cause
    if len(cols) < 7:
        print(f"FAIL: Malformed finding row: {row}", file=sys.stderr)
        sys.exit(1)
    fid, sev, area, status = cols[0], cols[1], cols[2], cols[3]
    evidence = cols[6]
    if "fixed" in status.lower():
        if "qa/" not in evidence and ".png" not in evidence and ".log" not in evidence and ".json" not in evidence:
            print(f"FAIL: Finding {fid} marked Fixed without screenshot/log evidence: {evidence}", file=sys.stderr)
            sys.exit(1)
    if sev.lower() in ("blocker", "high") and "fixed" not in status.lower() and "won't fix" not in status.lower():
        print(f"FAIL: Unresolved {sev} finding {fid} (status={status})", file=sys.stderr)
        sys.exit(1)
print(f"OK: {len(findings)} findings validated in qa/QA_REPORT.md")
PY

echo "=== [2/7] Checking qa/screenshots ==="
PNG_COUNT=$(find qa/screenshots -maxdepth 2 -type f -name "*.png" | wc -l | tr -d ' ')
if [ "$PNG_COUNT" -lt 1 ]; then
  echo "FAIL: qa/screenshots has no screenshots" >&2
  exit 1
fi
echo "OK: $PNG_COUNT screenshots found"

echo "=== [3/7] Checking runtime QA audit results (console / CSP / axe) ==="
if [ ! -s "qa/logs/qa_summary.json" ]; then
  echo "FAIL: qa/logs/qa_summary.json is missing" >&2
  exit 1
fi
python - <<'PY'
import json, sys
from pathlib import Path
summary = json.loads(Path("qa/logs/qa_summary.json").read_text(encoding="utf-8"))
if summary.get("console_errors"):
    print("FAIL: console errors detected:", summary["console_errors"], file=sys.stderr)
    sys.exit(1)
if summary.get("page_errors"):
    print("FAIL: page errors detected:", summary["page_errors"], file=sys.stderr)
    sys.exit(1)
if summary.get("security_warnings"):
    print("FAIL: CSP/capability warnings detected:", summary["security_warnings"], file=sys.stderr)
    sys.exit(1)
if summary.get("axe_serious_critical", 0) > 0:
    print("FAIL: axe-core serious/critical violations:", summary["axe_serious_critical"], file=sys.stderr)
    sys.exit(1)
small_targets = [
    (s.get("view"), len(s.get("smallTargets", [])))
    for s in summary.get("dom_scans", [])
    if s.get("smallTargets")
]
if small_targets:
    print("FAIL: smallTargets (<28px) detected:", small_targets, file=sys.stderr)
    sys.exit(1)
if not summary.get("real_tauri_verified"):
    print("FAIL: window.__TAURI_INTERNALS__ was not active in audited context", file=sys.stderr)
    sys.exit(1)
print("OK: runtime QA summary clean (0 console/page/CSP/axe-critical/smallTarget errors)")
PY

echo "=== [4/7] TypeScript typecheck ==="
npx tsc --noEmit

echo "=== [5/7] Rust clippy (--all-targets -D warnings) ==="
cargo clippy --manifest-path src-tauri/Cargo.toml --offline --all-targets -- -D warnings

echo "=== [6/7] Rust unit tests ==="
cargo test --manifest-path src-tauri/Cargo.toml --offline

echo "=== [7/7] Python syntax & regression E2E tests ==="
python -m py_compile qa/tools/*.py qa/run_qa_audit.py tests/e2e/test_batch_extract_sequential.py tests/e2e/test_quick_compress_sequential.py tests/e2e/test_mini_window.py tests/e2e/test_gpu_acceleration.py tests/e2e/test_perf_optimization.py
python tests/e2e/test_batch_extract_sequential.py
python tests/e2e/test_quick_compress_sequential.py
python tests/e2e/test_mini_window.py

echo "=== QA VERIFY GATE PASSED (exit 0) ==="
