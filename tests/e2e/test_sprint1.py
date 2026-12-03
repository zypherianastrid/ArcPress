"""Playwright verification for Sprint 1 Security checks (no executable/script warning banners shown)."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1437
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_for_server(url: str, timeout_s: float = 20.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Server did not become ready at {url} within {timeout_s}s")


def run_sprint1_checks() -> None:
    proc = subprocess.Popen(
        ["npx.cmd", "vite", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
        cwd=str(PROJECT_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        wait_for_server(BASE_URL)
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            errors: list[str] = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.goto(BASE_URL, wait_until="networkidle")

            # 1. ExtractView should NOT show executable/script warning banner
            page.get_by_test_id("sidebar-nav-extract").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="extract-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['PK'], 'installer-tools.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("extract-selected-card").wait_for(state="visible", timeout=2000)
            assert page.get_by_test_id("extract-executable-warning").count() == 0

            # 2. BrowseView should NOT show executable/script warning banner
            page.get_by_test_id("sidebar-nav-browse").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['PK'], 'installer-tools.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("browse-table").wait_for(state="visible", timeout=2000)
            assert page.get_by_test_id("browse-executable-warning").count() == 0

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_sprint1_checks()
    print("SPRINT 1 E2E PASS")
