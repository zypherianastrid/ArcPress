"""End-to-end Playwright verification for ArchivePeak Stage 7 (Queue, History, Tools, CommandPalette)."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1434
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


def run_stage7_checks() -> None:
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

            # 1. Run a Create job first so History records a completed item cleanly
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="create-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['hello'], 'archive-test.txt', { type: 'text/plain' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            page.locator("[data-testid^='create-file-row-']").first.wait_for(state="visible", timeout=2000)
            page.get_by_test_id("create-start-btn").click()
            page.get_by_test_id("create-done-actions").wait_for(state="visible", timeout=3000)

            # 2. Navigate to QueueView (matches Queue.dc.html)
            page.get_by_test_id("sidebar-nav-queue").click()
            queue_view = page.get_by_test_id("queue-view")
            queue_view.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            # Seed sample queue in browser preview if only 1 job, or interact with existing cards
            assert page.locator("[data-testid^='queue-job-card-']").count() >= 1

            # Filter segmented control & concurrency selector
            page.get_by_test_id("queue-filter-active").click()
            page.get_by_test_id("queue-filter-all").click()
            conc = page.get_by_test_id("queue-concurrency")
            conc.click()
            page.get_by_test_id("queue-concurrency-option-4").click()
            assert "4" in conc.inner_text()

            # 3. Navigate to HistoryView and verify local persistence
            page.get_by_test_id("sidebar-nav-history").click()
            history_view = page.get_by_test_id("history-view")
            history_view.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)
            assert page.locator("[data-testid^='history-row-']").count() >= 1

            # 4. Open ToolsView via Ctrl+K CommandPalette
            page.keyboard.press("Control+k")
            palette = page.get_by_test_id("command-palette")
            palette.wait_for(state="visible", timeout=2000)
            search = page.get_by_test_id("command-palette-search")
            search.click()
            page.keyboard.type("Checksum")
            page.keyboard.press("Enter")

            tools_view = page.get_by_test_id("tools-view")
            tools_view.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            # Compute checksum & compare in browser preview
            page.get_by_test_id("tools-checksum-run").click()
            page.get_by_test_id("tools-checksum-result").wait_for(state="visible", timeout=2000)

            # Switch to Convert tab
            page.get_by_test_id("tools-tabs-convert").click()
            assert page.get_by_test_id("tools-convert-run").is_visible()

            # Switch to Merge tab
            page.get_by_test_id("tools-tabs-merge").click()
            assert page.get_by_test_id("tools-merge-run").is_visible()

            # Switch to Benchmark tab & run benchmark -> chart renders
            page.get_by_test_id("tools-tabs-benchmark").click()
            page.get_by_test_id("tools-benchmark-run").click()
            page.get_by_test_id("tools-benchmark-chart").wait_for(state="visible", timeout=3000)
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
    run_stage7_checks()
    print("STAGE 7 E2E PASS")
