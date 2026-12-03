"""Playwright verification for Sprint 3 NanaZip Advanced features (ASAR/ISO, Batch .sha256, History CSV, Win11 Shell UI)."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1439
BASE_URL = f"http://127.0.0.1:{PORT}"

FORBIDDEN_NATIVE_TAGS = [
    "button",
    "input",
    "select",
    "textarea",
    "option",
    "dialog",
    "details",
    "progress",
    "meter",
    "datalist",
]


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


def assert_zero_forbidden_native(page) -> None:
    for tag in FORBIDDEN_NATIVE_TAGS:
        count = page.locator(tag).count()
        assert count == 0, f"Forbidden native element <{tag}> found ({count}x)"


def run_sprint3_checks() -> None:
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

            # 1. BrowseView opens read-only ASAR and ISO formats cleanly
            page.get_by_test_id("sidebar-nav-browse").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['ASAR'], 'app.asar', { type: 'application/octet-stream' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            table_text = page.get_by_test_id("browse-table").inner_text()
            assert "package.json" in table_text or "main.js" in table_text, f"Expected ASAR demo entries, got: {table_text}"

            page.reload(wait_until="networkidle")
            page.get_by_test_id("sidebar-nav-browse").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['CD001'], 'installer-image.iso', { type: 'application/x-iso9660-image' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            iso_text = page.get_by_test_id("browse-table").inner_text()
            assert "README" in iso_text or "boot" in iso_text.lower(), f"Expected ISO demo entries, got: {iso_text}"

            # 2. ExtractView accepts .iso drop and executes extraction cleanly (also records History entry)
            page.get_by_test_id("sidebar-nav-extract").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="extract-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['CD001'], 'distro-2026.iso', { type: 'application/x-iso9660-image' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("extract-start-btn").click()
            page.get_by_test_id("extract-done-actions").wait_for(state="visible", timeout=3000)

            # 3. ToolsView Batch .sha256/.sfv manifest verifier (opened via Ctrl+K CommandPalette)
            page.keyboard.press("Control+k")
            page.get_by_test_id("command-palette").wait_for(state="visible", timeout=2000)
            search = page.get_by_test_id("command-palette-search")
            search.click()
            page.keyboard.type("Checksum")
            page.keyboard.press("Enter")
            page.get_by_test_id("tools-view").wait_for(state="visible", timeout=3000)
            manifest_field = page.get_by_test_id("tools-batch-manifest-input")
            manifest_field.wait_for(state="visible", timeout=2000)
            page.get_by_test_id("tools-batch-verify-btn").click()
            batch_res = page.get_by_test_id("tools-batch-result")
            batch_res.wait_for(state="visible", timeout=2000)
            assert "OK" in batch_res.inner_text() or "Cocok" in batch_res.inner_text()

            # 4. HistoryView CSV analytics export button
            page.get_by_test_id("sidebar-nav-history").click()
            export_btn = page.get_by_test_id("history-export-csv")
            export_btn.wait_for(state="visible", timeout=2000)
            export_btn.click()
            page.locator("[data-testid^='toast-']").first.wait_for(state="visible", timeout=2000)

            # 5. SettingsView shows Windows 11 Modern IExplorerCommand integration status badge
            page.get_by_test_id("sidebar-nav-settings").click()
            page.get_by_test_id("settings-win11-shell-info").wait_for(state="visible", timeout=2000)

            assert_zero_forbidden_native(page)
            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_sprint3_checks()
    print("SPRINT 3 E2E PASS")
