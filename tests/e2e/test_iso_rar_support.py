"""Playwright E2E verification for .iso and .rar full UI & engine format support."""

from __future__ import annotations

import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1447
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


def run_iso_rar_checks() -> None:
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

            # 1. Verify CreateView supports creating .iso images
            page.get_by_test_id("sidebar-nav-create").click()
            page.get_by_test_id("create-advanced-toggle").click()
            fmt_combo = page.locator("[role='combobox']").filter(has_text="ZIP").or_(
                page.locator("[role='combobox']").filter(has_text="7z (LZMA2)")
            ).first
            fmt_combo.click()
            iso_opt = page.get_by_role("option", name="ISO (ISO 9660 + Joliet)")
            iso_opt.wait_for(state="visible", timeout=2000)
            iso_opt.click()
            assert_zero_forbidden_native(page)

            # 2. Verify BrowseView handles .iso drop cleanly
            page.get_by_test_id("sidebar-nav-browse").click()
            browse_view = page.get_by_test_id("browse-view")
            browse_view.wait_for(state="visible", timeout=2000)
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="browse-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['CD001'], 'installer-image.iso', { type: 'application/octet-stream' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            browse_view.locator("text=README.TXT").first.wait_for(state="visible", timeout=2000)

            # 3. Verify ExtractView proposes clean folder without .part1 for release.part1.rar
            page.get_by_test_id("sidebar-nav-extract").click()
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="extract-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['Rar!'], 'release.part1.rar', { type: 'application/x-rar-compressed' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            dest_field = page.get_by_test_id("extract-dest-path")
            dest_field.wait_for(state="visible", timeout=2000)
            dest_text = dest_field.inner_text()
            assert "release" in dest_text and "part1" not in dest_text, f"Expected clean RAR folder, got: {dest_text}"
            assert_zero_forbidden_native(page)

            # 4. Verify ToolsView Convert tab includes ISO output format
            page.keyboard.press("Control+k")
            page.get_by_test_id("command-palette").wait_for(state="visible", timeout=2000)
            search = page.get_by_test_id("command-palette-search")
            search.click()
            page.keyboard.type("Checksum")
            page.keyboard.press("Enter")
            page.get_by_test_id("tools-view").wait_for(state="visible", timeout=2000)
            page.get_by_test_id("tools-tabs-convert").click()
            tools_view = page.get_by_test_id("tools-view")
            tools_view.locator("[role='combobox']").first.click()
            page.get_by_role("option", name="ISO (ISO 9660 + Joliet)").last.wait_for(state="visible", timeout=2000)
            page.keyboard.press("Escape")
            assert_zero_forbidden_native(page)

            # 5. Verify Mini-Window cleanly handles multi-volume RAR (.part01.rar, .r00) and .iso destination folders
            for arch_path, expected_dest in [
                (r"D:\Downloads\movie.part01.rar", r"D:\Downloads\movie"),
                (r"D:\Downloads\legacy.r00", r"D:\Downloads\legacy"),
                (r"D:\Downloads\ubuntu-24.04.iso", r"D:\Downloads\ubuntu-24.04"),
            ]:
                q = urllib.parse.urlencode({"mini": "1", "archive": arch_path})
                page.goto(f"{BASE_URL}/?{q}", wait_until="networkidle")
                page.get_by_test_id("mini-archive-window").wait_for(state="visible", timeout=3000)
                mini_dest = page.get_by_test_id("mini-dest-path").inner_text()
                assert expected_dest in mini_dest, f"Expected {expected_dest} for {arch_path}, got: {mini_dest}"
                assert_zero_forbidden_native(page)

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
            print("PLAYWRIGHT ISO & RAR SUPPORT VERIFICATION PASSED!")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_iso_rar_checks()
