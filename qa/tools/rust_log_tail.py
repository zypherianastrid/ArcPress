"""Tail and inspect Rust/Tauri stdout+stderr logs for panics or unhandled errors."""

from __future__ import annotations

from pathlib import Path
from typing import List


ERROR_MARKERS = (
    "panicked at",
    "thread '",
    "fatal",
    "not allowed",
    "failed to start",
    "permission denied",
)


def inspect_rust_log(log_path: Path) -> List[str]:
    if not log_path.exists():
        return [f"Rust log missing: {log_path}"]
    text = log_path.read_text(encoding="utf-8", errors="replace")
    findings: List[str] = []
    for idx, line in enumerate(text.splitlines(), start=1):
        low = line.lower()
        if any(marker in low for marker in ERROR_MARKERS):
            findings.append(f"L{idx}: {line}")
    return findings
