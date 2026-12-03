"""Playwright verification for Sprint 4 features (Dual-Pane, Ed25519 & Cascade Vault, Scheduled Backup, Signed Updater)."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1440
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


def run_sprint4_checks() -> None:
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

            # 1. Dual-Pane OS <-> Archive mode in BrowseView
            page.get_by_test_id("sidebar-nav-browse").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['PK'], 'workspace-bundle.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.get_by_test_id("browse-dual-pane-toggle").click()
            page.get_by_test_id("browse-local-pane").wait_for(state="visible", timeout=2000)
            local_table = page.get_by_test_id("browse-local-table")
            local_table.wait_for(state="visible", timeout=2000)
            page.get_by_test_id("browse-dual-add-btn").click()
            page.locator("[data-testid^='toast-']").first.wait_for(state="visible", timeout=2000)

            # 2. Ed25519 Signing & Cascade Encryption Vault in ToolsView
            page.keyboard.press("Control+k")
            page.get_by_test_id("command-palette").wait_for(state="visible", timeout=2000)
            search = page.get_by_test_id("command-palette-search")
            search.click()
            page.keyboard.type("Checksum")
            page.keyboard.press("Enter")
            page.get_by_test_id("tools-view").wait_for(state="visible", timeout=3000)

            page.get_by_test_id("tools-tabs-security").click()
            page.get_by_test_id("tools-ed25519-gen-btn").click()
            page.get_by_test_id("tools-ed25519-sign-btn").click()
            page.get_by_test_id("tools-ed25519-verify-btn").click()
            ed_status = page.get_by_test_id("tools-ed25519-status").inner_text()
            assert "Valid" in ed_status, f"Expected Valid Ed25519 badge, got: {ed_status}"

            page.get_by_test_id("tools-cascade-encrypt-btn").click()
            cascade_status = page.get_by_test_id("tools-cascade-status").inner_text()
            assert ".apvault" in cascade_status or "Cascade" in cascade_status

            # 3. Scheduled Offline Backup & Signed Offline Updater in SettingsView
            page.get_by_test_id("sidebar-nav-settings").click()
            page.get_by_test_id("settings-backup-section").wait_for(state="visible", timeout=2000)
            name_in = page.get_by_test_id("settings-backup-name-input")
            name_in.click()
            page.keyboard.type("Backup Harian Proyek")
            page.get_by_test_id("settings-backup-add-btn").click()
            assert "Backup Harian Proyek" in page.get_by_test_id("settings-backup-list").inner_text()

            page.get_by_test_id("settings-backup-run-btn").first.click()
            page.locator("[data-testid^='toast-']").first.wait_for(state="visible", timeout=2000)

            # Persistence check across reload
            page.reload(wait_until="networkidle")
            page.get_by_test_id("sidebar-nav-settings").click()
            assert "Backup Harian Proyek" in page.get_by_test_id("settings-backup-list").inner_text()

            # Offline Signed Updater Verifier
            page.get_by_test_id("settings-updater-check-btn").click()
            updater_txt = page.get_by_test_id("settings-updater-status").inner_text()
            assert "1.0.0" in updater_txt or "Verified" in updater_txt or "Terverifikasi" in updater_txt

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
    run_sprint4_checks()
    print("SPRINT 4 E2E PASS")
