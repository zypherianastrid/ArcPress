"""End-to-end Playwright verification for ArchivePeak Stage 8 (SettingsView, persistence, i18n, OS toggles, reset)."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1435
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


def run_stage8_checks() -> None:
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

            # 1. Navigate to SettingsView
            page.get_by_test_id("sidebar-nav-settings").click()
            settings_view = page.get_by_test_id("settings-view")
            settings_view.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            # 2. Change appearance & language -> verify immediate i18n and DOM tokens
            page.get_by_test_id("preview-theme-light").click()
            assert page.evaluate("document.documentElement.dataset.theme") == "light"
            page.get_by_test_id("preview-accent-emerald").click()
            assert page.evaluate("document.documentElement.dataset.accent") == "emerald"
            page.get_by_test_id("preview-locale-en").click()
            assert "Settings" in settings_view.inner_text()

            # 3. Change default preset, threads, confirmations & Windows OS toggles
            preset_sel = page.get_by_test_id("settings-default-preset")
            preset_sel.click()
            page.get_by_test_id("settings-default-preset-option-maximum").click()

            explorer_sw = page.get_by_test_id("settings-explorer-menu")
            explorer_sw.click()
            assert explorer_sw.get_attribute("aria-checked") == "true"

            assoc_sw = page.get_by_test_id("settings-file-assoc")
            assoc_sw.click()
            assert assoc_sw.get_attribute("aria-checked") == "true"

            # 4. Reload page -> verify Settings persisted in localStorage
            page.reload(wait_until="networkidle")
            page.get_by_test_id("sidebar-nav-settings").click()
            settings_view.wait_for(state="visible", timeout=3000)
            assert page.evaluate("document.documentElement.dataset.theme") == "light"
            assert page.evaluate("document.documentElement.dataset.accent") == "emerald"
            assert page.evaluate("document.documentElement.lang") == "en"
            assert "Maximum" in page.get_by_test_id("settings-default-preset").inner_text()

            # Verify default preset propagated to CreateView
            page.get_by_test_id("sidebar-nav-create").click()
            page.get_by_test_id("create-advanced-toggle").click()
            assert "Maksimal" in page.get_by_test_id("create-advanced-panel").inner_text() or "Maximum" in page.get_by_test_id("create-advanced-panel").inner_text()

            # 5. Reset to defaults via ConfirmDialog
            page.get_by_test_id("sidebar-nav-settings").click()
            page.get_by_test_id("settings-reset-btn").click()
            confirm = page.get_by_test_id("settings-reset-confirm")
            confirm.wait_for(state="visible", timeout=2000)
            assert_zero_forbidden_native(page)
            page.get_by_test_id("settings-reset-confirm-confirm").click()
            confirm.wait_for(state="hidden", timeout=2000)

            assert page.evaluate("document.documentElement.dataset.theme") == "light"
            assert page.evaluate("document.documentElement.dataset.accent") == "windows"
            assert page.evaluate("document.documentElement.lang") == "id"

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_stage8_checks()
    print("STAGE 8 E2E PASS")
