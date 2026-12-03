"""End-to-end Playwright verification for ArchivePeak Stage 4 (Create & Extract UI)."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1431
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


def run_stage4_checks() -> None:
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

            # 1. Default view is CreateView matching Main.dc.html
            create_view = page.get_by_test_id("create-view")
            create_view.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            # Empty state guides the user before files are added
            assert page.get_by_test_id("create-empty-state").is_visible()

            # Drop sample files onto DropZone (simulating HTML5 file drop)
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="create-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['hello'], 'Laporan-Keuangan.xlsx', { type: 'application/octet-stream' }));
                    dt.items.add(new File(['world-data'], 'Backup-Database.sql', { type: 'text/plain' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )

            # Source rows appear and destination path auto-populates
            assert page.locator("[data-testid^='create-file-row-']").count() == 2
            save_field = page.get_by_test_id("create-output-path")
            assert "Laporan-Keuangan." in save_field.inner_text()

            # Reorder second row up & remove first row
            page.locator("[data-testid^='create-file-up-']").nth(1).click()
            first_row_text = page.locator("[data-testid^='create-file-row-']").first.inner_text()
            assert "Backup-Database.sql" in first_row_text

            # Switch format to ZIP & check output path updates extension + clean container geometry
            fmt_metrics = page.evaluate(
                """() => {
                    const box = document.querySelector('[data-testid="create-format"]');
                    const rect = box.getBoundingClientRect();
                    const cs = getComputedStyle(box);
                    const items = Array.from(box.querySelectorAll('.ap-segmented-item')).map((el) => {
                        const r = el.getBoundingClientRect();
                        return {
                            left: r.left,
                            right: r.right,
                            top: r.top,
                            bottom: r.bottom,
                        };
                    });
                    return {
                        radius: parseFloat(cs.borderTopLeftRadius),
                        left: rect.left,
                        right: rect.right,
                        top: rect.top,
                        bottom: rect.bottom,
                        items,
                    };
                }"""
            )
            assert fmt_metrics["radius"] <= 14.0, f"Format container radius too large: {fmt_metrics['radius']}"
            for item in fmt_metrics["items"]:
                assert item["left"] >= fmt_metrics["left"] - 0.5
                assert item["right"] <= fmt_metrics["right"] + 0.5
                assert item["top"] >= fmt_metrics["top"] - 0.5
                assert item["bottom"] <= fmt_metrics["bottom"] + 0.5

            assert "Ctrl+Enter" not in page.get_by_test_id("create-start-btn").inner_text()

            page.get_by_test_id("create-format-zip").click()
            assert ".zip" in save_field.inner_text()

            # Expand collapsible Lanjutan section & check settings scrollbar clearance
            page.get_by_test_id("create-advanced-toggle").click()
            assert page.get_by_test_id("create-advanced-panel").is_visible()
            page.wait_for_timeout(150)
            sb_gap = page.evaluate(
                """() => {
                    const toggle = document.querySelector('[data-testid="create-solid"]');
                    const sa = toggle.closest('.ap-scrollarea');
                    const track = sa ? sa.querySelector('.ap-scrollbar-track') : null;
                    if (!toggle || !track) return null;
                    return track.getBoundingClientRect().left - toggle.getBoundingClientRect().right;
                }"""
            )
            assert sb_gap is not None and sb_gap >= 8.0, f"Settings scrollbar too close to controls: {sb_gap}"

            # Enable delete originals -> clicking Start triggers double confirmation ConfirmDialog
            page.get_by_test_id("create-delete-originals").click()
            page.get_by_test_id("create-start-btn").click()
            confirm_dlg = page.get_by_test_id("create-delete-confirm")
            confirm_dlg.wait_for(state="visible", timeout=2000)
            assert_zero_forbidden_native(page)
            page.get_by_test_id("create-delete-confirm-confirm").click()
            confirm_dlg.wait_for(state="hidden", timeout=2000)

            # Browser fallback simulates completion -> quick actions appear
            page.get_by_test_id("create-done-actions").wait_for(state="visible", timeout=4000)
            assert page.get_by_test_id("create-open-folder").is_visible()
            assert page.get_by_test_id("create-copy-path").is_visible()
            assert page.get_by_test_id("create-again-btn").is_visible()

            # 2. ExtractView 2-step flow
            page.get_by_test_id("sidebar-nav-extract").click()
            extract_view = page.get_by_test_id("extract-view")
            extract_view.wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            # Drop archive onto Extract DropZone
            page.evaluate(
                """() => {
                    const dz = document.querySelector('[data-testid="extract-dropzone"]');
                    const dt = new DataTransfer();
                    dt.items.add(new File(['PK\\x03\\x04'], 'proyek-desain.zip', { type: 'application/zip' }));
                    dz.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                }"""
            )
            dest_field = page.get_by_test_id("extract-dest-path")
            assert "proyek-desain" in dest_field.inner_text()

            # Toggle Advanced section in ExtractView
            page.get_by_test_id("extract-advanced-toggle").click()
            assert page.get_by_test_id("extract-advanced-panel").is_visible()

            # Start extraction -> completion quick actions appear
            page.get_by_test_id("extract-start-btn").click()
            page.get_by_test_id("extract-done-actions").wait_for(state="visible", timeout=4000)

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_stage4_checks()
    print("STAGE 4 E2E PASS")
