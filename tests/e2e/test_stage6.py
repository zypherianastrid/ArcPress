"""End-to-end Playwright verification for ArchivePeak Stage 6 (7z, RAR read-only, encryption, split archive)."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1433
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


def run_stage6_checks() -> None:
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

            # 1. Default CreateView format matches Main.dc.html (7z selected by default)
            sevenz_seg = page.get_by_test_id("create-format-sevenZ")
            sevenz_seg.wait_for(state="visible", timeout=3000)
            assert sevenz_seg.get_attribute("aria-selected") == "true"
            assert_zero_forbidden_native(page)

            # Drop file -> .7z proposed automatically
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="create-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['payload'], 'proyek-desain.fig', { type: 'application/octet-stream' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.locator("[data-testid^='create-file-row-']").first.wait_for(state="visible", timeout=2000)
            assert ".7z" in page.get_by_test_id("create-output-path").inner_text()

            # Configure AES-256 password, split volume, and dictionary size under Lanjutan
            pw = page.get_by_test_id("create-password")
            pw.click()
            page.keyboard.type("Sandi7z#2026")

            page.get_by_test_id("create-split").click()
            page.get_by_test_id("create-split-option-100m").click()

            page.get_by_test_id("create-advanced-toggle").click()
            dict_select = page.get_by_test_id("create-dict-size")
            dict_select.wait_for(state="visible", timeout=2000)
            dict_select.click()
            page.get_by_test_id("create-dict-size-option-64").click()

            # 2. ExtractView: encrypted archive prompts custom Password Modal before extracting
            page.get_by_test_id("sidebar-nav-extract").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="extract-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['7z'], 'vault-encrypted.7z', { type: 'application/octet-stream' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("extract-start-btn").click()
            pw_modal = page.get_by_test_id("extract-password-modal")
            pw_modal.wait_for(state="visible", timeout=2000)
            assert_zero_forbidden_native(page)

            pw_input = page.get_by_test_id("extract-password-input")
            pw_input.click()
            page.keyboard.type("Sandi7z#2026")
            page.get_by_test_id("extract-password-submit").click()
            pw_modal.wait_for(state="hidden", timeout=2000)
            page.get_by_test_id("extract-done-actions").wait_for(state="visible", timeout=3000)

            # 3. BrowseView: RAR archive disables editing (read-only)
            page.get_by_test_id("sidebar-nav-browse").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['Rar!'], 'arsip-lama.rar', { type: 'application/octet-stream' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            add_btn = page.get_by_test_id("browse-add-btn")
            add_btn.wait_for(state="visible", timeout=2000)
            assert add_btn.get_attribute("aria-disabled") == "true", "RAR must be read-only"

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_stage6_checks()
    print("STAGE 6 E2E PASS")
