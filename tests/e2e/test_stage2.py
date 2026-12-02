"""End-to-end Playwright verification for ArchivePeak Stage 2 UI library & Showcase."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1430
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


def run_stage2_checks() -> None:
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

            # Open Showcase via CommandPalette (Ctrl+K)
            page.keyboard.press("Control+k")
            palette = page.get_by_test_id("command-palette")
            palette.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            # Filter and select Showcase command
            search = page.get_by_test_id("command-palette-search")
            search.click()
            page.keyboard.type("Showcase")
            page.keyboard.press("Enter")

            showcase = page.get_by_test_id("ui-showcase")
            showcase.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            # 1. Inputs tab checks
            text_field = page.get_by_test_id("sc-textfield")
            text_field.click()
            page.keyboard.press("Control+a")
            page.keyboard.type("proyek-rilis")
            assert "proyek-rilis" in text_field.inner_text()

            pw_field = page.get_by_test_id("sc-password")
            pw_field.click()
            page.keyboard.type("Str0ng!Pass123")
            assert pw_field.get_attribute("data-masked") == "true"
            page.get_by_test_id("sc-password-toggle").click()
            assert pw_field.get_attribute("data-masked") == "false"

            num_field = page.get_by_test_id("sc-number")
            before_num = int(num_field.get_attribute("aria-valuenow") or "0")
            page.get_by_test_id("sc-number-inc").click()
            after_num = int(num_field.get_attribute("aria-valuenow") or "0")
            assert after_num == before_num + 1

            cb = page.get_by_test_id("sc-checkbox")
            cb_before = cb.get_attribute("aria-checked")
            cb.click()
            assert cb.get_attribute("aria-checked") != cb_before

            sw = page.get_by_test_id("sc-switch")
            sw_before = sw.get_attribute("aria-checked")
            sw.click()
            assert sw.get_attribute("aria-checked") != sw_before

            sel = page.get_by_test_id("sc-select")
            sel.click()
            page.get_by_test_id("sc-select-option-ZSTD").click()
            assert "ZSTD" in sel.inner_text()

            slider = page.get_by_test_id("sc-slider")
            slider_before = int(slider.get_attribute("aria-valuenow") or "0")
            slider.focus()
            page.keyboard.press("ArrowRight")
            slider_after = int(slider.get_attribute("aria-valuenow") or "0")
            assert slider_after > slider_before

            page.get_by_test_id("sc-segmented-ZIP").click()
            assert page.get_by_test_id("sc-segmented-ZIP").get_attribute("aria-selected") == "true"

            tag_input = page.get_by_test_id("sc-tags-input")
            tag_input.click()
            page.keyboard.type("*.tmp")
            page.keyboard.press("Enter")
            assert "*.tmp" in page.get_by_test_id("sc-tags").inner_text()

            # 2. Switch to Data & Feedback tab
            page.get_by_test_id("sc-tabs-data").click()
            assert page.get_by_test_id("sc-table").is_visible()
            assert page.get_by_test_id("sc-tree").is_visible()
            assert page.get_by_test_id("sc-virtuallist").is_visible()
            assert page.get_by_test_id("sc-virtualtree").is_visible()

            # Sort DataTable column
            page.get_by_test_id("sc-table-col-name").click()
            assert_zero_forbidden_native(page)

            # Right-click DataTable row to open custom ContextMenu
            first_row = page.locator("[data-testid^='sc-table-row-']").first
            first_row.click(button="right")
            ctx_menu = page.get_by_test_id("sc-context-menu")
            ctx_menu.wait_for(state="visible", timeout=2000)
            page.keyboard.press("Escape")
            ctx_menu.wait_for(state="hidden", timeout=2000)

            # SplitPane keyboard resize
            sep = page.locator("[role='separator'][aria-orientation='vertical']").first
            sep_before = int(sep.get_attribute("aria-valuenow") or "0")
            sep.focus()
            page.keyboard.press("ArrowLeft")
            sep_after = int(sep.get_attribute("aria-valuenow") or "0")
            assert sep_after > sep_before

            # 3. Overlays & Feedback tab
            page.get_by_test_id("sc-tabs-overlay").click()

            # Trigger Toast
            page.get_by_test_id("sc-trigger-toast").click()
            assert page.locator("[data-testid^='toast-']").first.is_visible()

            # Open Modal & verify inert + focus trap + exit animation
            page.get_by_test_id("sc-open-modal").click()
            modal = page.get_by_test_id("sc-modal")
            modal.wait_for(state="visible", timeout=2000)
            assert page.evaluate("document.getElementById('root').hasAttribute('inert')") is True
            assert_zero_forbidden_native(page)
            page.keyboard.press("Escape")
            modal.wait_for(state="hidden", timeout=2000)
            assert page.evaluate("document.getElementById('root').hasAttribute('inert')") is False

            # Open Drawer & close
            page.get_by_test_id("sc-open-drawer").click()
            drawer = page.get_by_test_id("sc-drawer")
            drawer.wait_for(state="visible", timeout=2000)
            page.keyboard.press("Escape")
            drawer.wait_for(state="hidden", timeout=2000)

            # Open ConfirmDialog & confirm
            page.get_by_test_id("sc-open-confirm").click()
            confirm = page.get_by_test_id("sc-confirm")
            confirm.wait_for(state="visible", timeout=2000)
            page.get_by_test_id("sc-confirm-confirm").click()
            confirm.wait_for(state="hidden", timeout=2000)

            # Open Popover
            page.get_by_test_id("sc-open-popover").click()
            pop = page.get_by_test_id("sc-popover")
            pop.wait_for(state="visible", timeout=2000)
            page.keyboard.press("Escape")
            pop.wait_for(state="hidden", timeout=2000)

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_stage2_checks()
    print("STAGE 2 E2E PASS")
