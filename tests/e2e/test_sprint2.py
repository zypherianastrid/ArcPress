"""Playwright verification for Sprint 2 Performance & UX features."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1438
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


def run_sprint2_checks() -> None:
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

            # 1. Data Components keyboard navigation in Showcase -> Data & Feedback tab
            page.keyboard.press("Control+k")
            page.get_by_test_id("command-palette").wait_for(state="visible", timeout=3000)
            search = page.get_by_test_id("command-palette-search")
            search.click()
            page.keyboard.type("Showcase")
            page.keyboard.press("Enter")
            page.get_by_test_id("ui-showcase").wait_for(state="visible", timeout=3000)
            page.get_by_test_id("sc-tabs-data").click()

            # VirtualTree exposes role="treeitem" and toggles expand/collapse with ArrowRight/ArrowLeft
            vtree = page.get_by_test_id("sc-virtualtree")
            vtree.wait_for(state="visible", timeout=2000)
            first_tree_item = vtree.locator("[role='treeitem']").first
            first_tree_item.focus()
            expanded_initial = first_tree_item.get_attribute("aria-expanded")
            if expanded_initial == "true":
                page.keyboard.press("ArrowLeft")
                assert first_tree_item.get_attribute("aria-expanded") == "false"
                page.keyboard.press("ArrowRight")
                assert first_tree_item.get_attribute("aria-expanded") == "true"
            else:
                page.keyboard.press("ArrowRight")
                assert first_tree_item.get_attribute("aria-expanded") == "true"

            # DataTable supports Home / End keyboard navigation across virtualized rows
            table = page.get_by_test_id("sc-table")
            first_row = table.locator("[role='row'][tabindex]").first
            first_row.focus()
            page.keyboard.press("End")
            page.wait_for_timeout(100)
            active_end = page.evaluate("document.activeElement?.getAttribute('data-table-index')")
            assert active_end is not None and int(active_end) > 0, f"Expected End to jump to last row, got {active_end}"
            page.keyboard.press("Home")
            page.wait_for_timeout(100)
            active_home = page.evaluate("document.activeElement?.getAttribute('data-table-index')")
            assert active_home == "0", f"Expected Home to jump to row 0, got {active_home}"

            # 2. BrowseView Ctrl+Z opens Archive Info & Comment Editor and saves ZIP comment
            page.get_by_test_id("sidebar-nav-browse").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['PK'], 'sprint2-notes.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("browse-table").wait_for(state="visible", timeout=2000)
            page.keyboard.press("Control+z")
            page.get_by_test_id("browse-info-modal").wait_for(state="visible", timeout=2000)
            comment_input = page.get_by_test_id("browse-comment-input")
            comment_input.click()
            page.keyboard.press("Control+a")
            page.keyboard.type("Arsip rilis Q4")
            page.get_by_test_id("browse-comment-save").click()
            assert "Arsip rilis Q4" in page.get_by_test_id("browse-comment-display").inner_text()
            page.keyboard.press("Escape")
            page.get_by_test_id("browse-info-modal").wait_for(state="hidden", timeout=2000)

            # 3. CreateView persistent custom presets across reload
            page.get_by_test_id("sidebar-nav-create").click()
            page.get_by_test_id("create-advanced-toggle").click()
            page.get_by_test_id("create-advanced-panel").wait_for(state="visible", timeout=2000)

            name_input = page.get_by_test_id("create-preset-name-input")
            name_input.click()
            page.keyboard.type("Backup Cepat")
            page.get_by_test_id("create-preset-save-btn").click()

            preset_select = page.get_by_test_id("create-preset-select")
            assert "Backup Cepat" in preset_select.inner_text()

            # Reload and verify preset persists in localStorage
            page.reload(wait_until="networkidle")
            page.get_by_test_id("sidebar-nav-create").click()
            page.get_by_test_id("create-advanced-toggle").click()
            preset_select = page.get_by_test_id("create-preset-select")
            preset_select.click()
            page.get_by_text("Backup Cepat").first.click()
            assert "Backup Cepat" in preset_select.inner_text()

            # Delete custom preset cleanly
            page.get_by_test_id("create-preset-delete-btn").click()
            assert "Backup Cepat" not in preset_select.inner_text()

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
    run_sprint2_checks()
    print("SPRINT 2 E2E PASS")
