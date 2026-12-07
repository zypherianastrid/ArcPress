"""End-to-end Playwright verification for ArcPress Stage 2 custom UI primitives & theme logo."""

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

            # Verify Showcase and CommandPalette are removed, and custom UI primitives work in real views
            assert page.locator("[data-testid='titlebar-command-trigger']").count() == 0
            page.keyboard.press("Control+k")
            assert page.locator("[data-testid='command-palette']").count() == 0

            # 1. CreateView custom controls (segmented, slider, switch, select, tag input)
            page.get_by_test_id("create-format-zip").click()
            assert page.get_by_test_id("create-format-zip").get_attribute("aria-selected") == "true"
            assert page.locator("[data-testid='create-method']").count() == 0

            slider = page.get_by_test_id("create-level-slider")
            slider_before = int(slider.get_attribute("aria-valuenow") or "0")
            slider.focus()
            page.keyboard.press("ArrowRight")
            slider_after = int(slider.get_attribute("aria-valuenow") or "0")
            assert slider_after > slider_before

            sw = page.get_by_test_id("create-delete-originals")
            sw_before = sw.get_attribute("aria-checked")
            sw.click()
            assert sw.get_attribute("aria-checked") != sw_before

            page.get_by_test_id("create-advanced-toggle").click()
            page.get_by_test_id("create-advanced-panel").wait_for(state="visible", timeout=2000)
            preset_sel = page.get_by_test_id("create-preset-select")
            preset_sel.click()
            page.get_by_test_id("create-preset-select-option-fast").click()
            assert "Cepat" in preset_sel.inner_text() or "Fast" in preset_sel.inner_text()
            assert_zero_forbidden_native(page)

            # 2. BrowseView DataTable, TreeView, ContextMenu, and Modal focus trap
            page.get_by_test_id("sidebar-nav-browse").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['zip'], 'stage2.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("browse-table").wait_for(state="visible", timeout=3000)
            page.get_by_test_id("browse-view-mode-tree").click()
            page.get_by_test_id("browse-tree").wait_for(state="visible", timeout=2000)
            page.get_by_test_id("browse-view-mode-table").click()
            assert_zero_forbidden_native(page)

            # 3. SettingsView theme logo switch & ConfirmDialog focus trap + no Showcase button
            page.get_by_test_id("sidebar-nav-settings").click()
            page.get_by_test_id("settings-view").wait_for(state="visible", timeout=2000)
            assert page.locator("[data-testid='open-showcase-btn']").count() == 0

            logo_img = page.locator(".ap-titlebar-logo img")
            assert "arcpress-icon-light.svg" in (logo_img.get_attribute("src") or "")
            page.get_by_test_id("preview-theme").get_by_text("Dark", exact=True).click()
            assert "arcpress-icon.svg" in (logo_img.get_attribute("src") or "")
            page.get_by_test_id("preview-theme").get_by_text("Light", exact=True).click()
            assert "arcpress-icon-light.svg" in (logo_img.get_attribute("src") or "")

            page.get_by_test_id("settings-reset-btn").click()
            confirm = page.get_by_test_id("settings-reset-confirm")
            confirm.wait_for(state="visible", timeout=2000)
            assert page.evaluate("document.getElementById('root').hasAttribute('inert')") is True
            assert_zero_forbidden_native(page)
            page.keyboard.press("Escape")
            confirm.wait_for(state="hidden", timeout=2000)
            assert page.evaluate("document.getElementById('root').hasAttribute('inert')") is False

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
