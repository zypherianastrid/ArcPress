"""End-to-end Playwright verification for ArcPress Stage 5 (Browse, Preview, Edit)."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1432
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


def run_stage5_checks() -> None:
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

            # Navigate to Browse tab
            page.get_by_test_id("sidebar-nav-browse").click()
            browse_view = page.get_by_test_id("browse-view")
            browse_view.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            # Drop an archive onto Browse DropZone
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['PK\\x03\\x04'], 'proyek-desain.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )

            # Verify Browse table, search, and detail panel
            table = page.get_by_test_id("browse-table")
            table.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            detail_panel = page.get_by_test_id("browse-detail-panel")
            assert detail_panel.is_visible()

            # Select JSON entry and verify JSON preview
            json_row = page.locator("[data-testid^='browse-table-row-']", has_text="palet-warna.json").first
            json_row.click()
            preview_box = page.get_by_test_id("browse-preview-box")
            preview_box.locator(".ap-preview-code").wait_for(state="visible", timeout=3000)
            assert "accent" in preview_box.inner_text() or "#7C9CFF" in preview_box.inner_text()

            # Filter with SearchField
            search = page.get_by_test_id("browse-search")
            search.click()
            page.keyboard.type("catatan")
            assert page.locator("[data-testid^='browse-table-row-']").count() == 1
            page.keyboard.press("Escape")
            assert page.locator("[data-testid^='browse-table-row-']").count() > 1

            # Switch to Tree view and back to Tabel
            page.get_by_test_id("browse-view-mode-tree").click()
            assert page.get_by_test_id("browse-tree").is_visible()
            page.get_by_test_id("browse-view-mode-table").click()
            assert table.is_visible()

            # Right-click row -> ContextMenu -> Rename
            row = page.locator("[data-testid^='browse-table-row-']", has_text="catatan-revisi.md").first
            row.click(button="right")
            menu = page.get_by_test_id("browse-context-menu")
            menu.wait_for(state="visible", timeout=2000)
            page.get_by_test_id("browse-context-menu-rename").click()

            rename_modal = page.get_by_test_id("browse-rename-modal")
            rename_modal.wait_for(state="visible", timeout=2000)
            rename_input = page.get_by_test_id("browse-rename-input")
            rename_input.click()
            page.keyboard.press("Control+a")
            page.keyboard.type("catatan-final.md")
            page.get_by_test_id("browse-rename-confirm").click()
            rename_modal.wait_for(state="hidden", timeout=2000)
            assert page.locator("[data-testid^='browse-table-row-']", has_text="catatan-final.md").count() == 1

            # Right-click -> Delete -> ConfirmDialog removes row
            renamed_row = page.locator("[data-testid^='browse-table-row-']", has_text="catatan-final.md").first
            renamed_row.click(button="right")
            page.get_by_test_id("browse-context-menu-delete").click()
            del_confirm = page.get_by_test_id("browse-delete-confirm")
            del_confirm.wait_for(state="visible", timeout=2000)
            page.get_by_test_id("browse-delete-confirm-confirm").click()
            del_confirm.wait_for(state="hidden", timeout=2000)
            assert page.locator("[data-testid^='browse-table-row-']", has_text="catatan-final.md").count() == 0

            # Toggle right detail panel closed and open
            page.get_by_test_id("browse-toggle-detail").click()
            assert detail_panel.count() == 0
            page.get_by_test_id("browse-toggle-detail").click()
            assert detail_panel.is_visible()

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_stage5_checks()
    print("STAGE 5 E2E PASS")
