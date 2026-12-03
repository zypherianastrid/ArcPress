"""Playwright verification for WinRAR-style Mini-Window double-click UX & default Extract-All folder."""

from __future__ import annotations

import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1441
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


def run_mini_window_checks() -> None:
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
            page = browser.new_page(viewport={"width": 780, "height": 560})
            errors: list[str] = []
            page.on("pageerror", lambda err: errors.append(str(err)))

            # 1. Verify default extract folder for .zip, .rar, .7z, .7zip, .iso & split volumes (.002, .z01) in Mini-Window
            cases = [
                ("D:\\Downloads\\ProjectBundle.zip", "D:\\Downloads\\ProjectBundle"),
                ("D:\\Downloads\\ArchiveBundle.rar", "D:\\Downloads\\ArchiveBundle"),
                ("D:\\Downloads\\BackupData.7z", "D:\\Downloads\\BackupData"),
                ("D:\\Downloads\\LegacyPack.7zip", "D:\\Downloads\\LegacyPack"),
                ("D:\\Downloads\\SystemImage.iso", "D:\\Downloads\\SystemImage"),
                ("D:\\Downloads\\SplitPack.7z.002", "D:\\Downloads\\SplitPack"),
                ("D:\\Downloads\\DiskBundle.z01", "D:\\Downloads\\DiskBundle"),
            ]
            for archive_path, expected_dest in cases:
                q = urllib.parse.urlencode({"mini": "1", "archive": archive_path})
                page.goto(f"{BASE_URL}/?{q}", wait_until="networkidle")
                page.get_by_test_id("mini-archive-window").wait_for(state="visible", timeout=3000)
                # Full sidebar chrome is hidden in mini-window mode
                assert page.get_by_test_id("sidebar-nav-create").count() == 0
                dest_text = page.get_by_test_id("mini-dest-path").inner_text()
                assert expected_dest in dest_text, f"Expected {expected_dest} for {archive_path}, got: {dest_text}"

            # 2. Extract ALL entries to default <same_dir>/<archive_name>
            q = urllib.parse.urlencode({"mini": "1", "archive": "D:\\Downloads\\ProjectBundle.zip"})
            page.goto(f"{BASE_URL}/?{q}", wait_until="networkidle")
            tb_pad = page.evaluate(
                """() => {
                    const tb = document.querySelector('[data-testid="custom-titlebar"]');
                    const sb = document.querySelector('[data-testid="app-statusbar"]');
                    const tcs = getComputedStyle(tb);
                    const scs = getComputedStyle(sb);
                    return {
                        tbTop: parseFloat(tcs.paddingTop),
                        tbBot: parseFloat(tcs.paddingBottom),
                        sbTop: parseFloat(scs.paddingTop),
                        sbBot: parseFloat(scs.paddingBottom),
                    };
                }"""
            )
            assert tb_pad["tbTop"] >= 6 and tb_pad["tbBot"] >= 6, f"Expected titlebar vertical padding: {tb_pad}"
            assert tb_pad["sbTop"] >= 6 and tb_pad["sbBot"] >= 6, f"Expected statusbar vertical padding: {tb_pad}"
            page.get_by_test_id("mini-table").wait_for(state="visible", timeout=2000)
            page.get_by_test_id("mini-extract-all-btn").click()
            done_banner = page.get_by_test_id("mini-done-banner")
            done_banner.wait_for(state="visible", timeout=3000)
            assert "D:\\Downloads\\ProjectBundle" in done_banner.inner_text()

            # 3. Expanding Mini-Window to Full App switches cleanly into BrowseView with Extract-All button
            page.set_viewport_size({"width": 1280, "height": 800})
            page.get_by_test_id("mini-expand-btn").click()
            page.get_by_test_id("sidebar-nav-browse").wait_for(state="visible", timeout=3000)
            page.get_by_test_id("browse-extract-all-btn").wait_for(state="visible", timeout=2000)

            # 4. Verify Quick Compress compact window for folder -> .rar without WinRAR
            q_quick = urllib.parse.urlencode({"quick": "rar", "path": "D:\\Projects\\MyFolder"})
            page.goto(f"{BASE_URL}/?{q_quick}", wait_until="networkidle")
            qc_win = page.get_by_test_id("quick-compress-window")
            qc_win.wait_for(state="visible", timeout=3000)
            assert "MyFolder.rar" in qc_win.inner_text()
            page.get_by_test_id("quick-compress-open-btn").wait_for(state="visible", timeout=3000)

            # 5. Verify Option A Batch Compression (separate archive per selected item) & Batch Extraction
            q_batch_zip = urllib.parse.urlencode(
                {
                    "quick": "zip",
                    "paths": "D:\\Work\\FolderA|D:\\Work\\FolderB|D:\\Work\\Notes.txt",
                }
            )
            page.goto(f"{BASE_URL}/?{q_batch_zip}", wait_until="networkidle")
            qc_batch = page.get_by_test_id("quick-compress-window")
            qc_batch.wait_for(state="visible", timeout=3000)
            assert "FolderA.zip" in qc_batch.inner_text()
            assert "FolderB.zip" in qc_batch.inner_text()
            assert "Notes.zip" in qc_batch.inner_text()
            page.get_by_test_id("quick-compress-row-2").wait_for(state="visible", timeout=2000)

            q_batch_ext = urllib.parse.urlencode(
                {
                    "batchExtract": "smart",
                    "paths": "D:\\Downloads\\Alpha.zip|D:\\Downloads\\Beta.7z",
                }
            )
            page.goto(f"{BASE_URL}/?{q_batch_ext}", wait_until="networkidle")
            be_win = page.get_by_test_id("batch-extract-window")
            be_win.wait_for(state="visible", timeout=3000)
            assert "Alpha.zip" in be_win.inner_text()
            assert "Beta.7z" in be_win.inner_text()
            page.get_by_test_id("batch-extract-row-1").wait_for(state="visible", timeout=2000)
            page.get_by_test_id("batch-extract-open-btn").wait_for(state="visible", timeout=3000)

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
    run_mini_window_checks()
    print("MINI WINDOW E2E PASS")
