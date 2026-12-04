"""Screenshot capture and non-empty verification helper for ArchivePeak QA."""

from __future__ import annotations

from pathlib import Path


class ScreenshotHelper:
    def __init__(self, out_dir: Path, baseline_dir: Path | None = None) -> None:
        self.out_dir = out_dir
        self.baseline_dir = baseline_dir
        self.out_dir.mkdir(parents=True, exist_ok=True)
        if self.baseline_dir is not None:
            self.baseline_dir.mkdir(parents=True, exist_ok=True)
        self.captured: list[Path] = []

    def capture(self, page, name: str, save_baseline: bool = False) -> Path:
        safe_name = name if name.endswith(".png") else f"{name}.png"
        dest = self.out_dir / safe_name
        page.screenshot(path=str(dest))
        if not dest.exists() or dest.stat().st_size < 1000:
            raise AssertionError(f"Screenshot {dest} is missing or unexpectedly small")
        self.captured.append(dest)
        if save_baseline and self.baseline_dir is not None:
            bdest = self.baseline_dir / safe_name
            bdest.write_bytes(dest.read_bytes())
        return dest
