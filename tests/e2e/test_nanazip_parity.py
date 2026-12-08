"""Playwright verification for ArcPress logo swap, NanaZip workflow parity, and audit fixes."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1436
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
    anchor_btn = page.locator("a[role='button'], a:not([href])").count()
    assert anchor_btn == 0, f"Forbidden <a> as button found ({anchor_btn}x)"


def run_nanazip_parity_checks() -> None:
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

            # 1. Verify arcpress-icon.svg brand logo in TitleBar (default dark mode matching AarchivePeak-Redesign)
            logo_img = page.locator(".ap-titlebar-logo img")
            assert logo_img.count() == 1, "Brand logo img missing in TitleBar"
            assert "arcpress-icon.svg" in (logo_img.get_attribute("src") or ""), "Expected arcpress-icon.svg logo"
            assert_zero_forbidden_native(page)

            # 2. Drop file in CreateView, switch to Settings & back -> queued file persists ([OPTIMASI-08])
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="create-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['nanazip parity'], 'persistent.txt', { type: 'text/plain' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.locator("[data-testid^='create-file-row-']").first.wait_for(state="visible", timeout=2000)

            page.get_by_test_id("sidebar-nav-settings").click()
            page.get_by_test_id("settings-smart-extract").wait_for(state="visible", timeout=2000)
            assert page.get_by_test_id("settings-elim-dup").is_visible()
            assert page.get_by_test_id("settings-zone-id").is_visible()

            page.get_by_test_id("sidebar-nav-create").click()
            assert "persistent.txt" in page.locator("[data-testid^='create-file-row-']").first.inner_text()

            # 3. ExtractView Smart Extraction + NanaZip advanced options
            page.get_by_test_id("sidebar-nav-extract").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="extract-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['zipbytes'], 'bundle.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("extract-mode-smart").wait_for(state="visible", timeout=2000)
            page.get_by_test_id("extract-advanced-toggle").click()
            adv_text = page.get_by_test_id("extract-advanced-panel").inner_text()
            assert "ElimDup" in adv_text and "Zone.Identifier" in adv_text

            # 4. BrowseView NanaZip Info modal (Alt+Enter) + F9 detail panel toggle
            page.get_by_test_id("sidebar-nav-browse").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['zip'], 'demo.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("browse-info-btn").wait_for(state="visible", timeout=2000)
            page.keyboard.press("Alt+Enter")
            info_modal = page.get_by_test_id("browse-info-modal")
            info_modal.wait_for(state="visible", timeout=2000)
            assert "demo.zip" in info_modal.inner_text()
            page.keyboard.press("Escape")
            info_modal.wait_for(state="hidden", timeout=2000)

            # 5. ToolsView Rich NanaZip Hasher (all 7 algorithms)
            page.get_by_test_id("sidebar-nav-queue").click()
            page.get_by_test_id("queue-tools-btn").click()
            page.get_by_test_id("tools-checksum-run").click()
            res_box = page.get_by_test_id("tools-checksum-result")
            res_box.wait_for(state="visible", timeout=2000)
            res_text = res_box.inner_text()
            for alg in ["BLAKE3", "SHA-256", "SHA-512", "SHA-1", "MD5", "CRC64", "CRC32"]:
                assert alg in res_text, f"Missing NanaZip hash algorithm {alg}"
            assert page.get_by_test_id("tools-save-sha256").is_visible()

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
    run_nanazip_parity_checks()
    print("NANAZIP PARITY & AUDIT E2E PASS")
