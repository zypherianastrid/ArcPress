"""Playwright E2E verification for Performance Presets, Hardware Profile & Progress UI."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1446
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


def run_perf_optimization_checks() -> None:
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

            # 1. Verify expanded preset tiers in CreateView (Store, Ultra Fast, Fast, Balanced, Maximum, Ultra)
            page.get_by_test_id("sidebar-nav-create").click()
            page.get_by_test_id("create-advanced-toggle").click()
            preset_select = page.get_by_test_id("create-preset-select")
            preset_select.wait_for(state="visible", timeout=3000)

            preset_select.click()
            menu = page.locator(".ap-select-menu").first
            menu.wait_for(state="visible", timeout=2000)
            anim_name = menu.evaluate("el => getComputedStyle(el).animationName")
            assert "ap-dropdown-in" in anim_name, f"Expected smooth ap-dropdown-in animation, got: {anim_name}"
            for opt_text in ["Store", "Ultra Cepat", "Cepat", "Seimbang", "Maksimal", "Ultra"]:
                page.get_by_role("option", name=opt_text).first.wait_for(state="visible", timeout=2000)
            page.get_by_role("option", name="Ultra Cepat (Zstd L1)").click()
            menu.wait_for(state="hidden", timeout=2000)
            assert_zero_forbidden_native(page)

            # 2. Verify Hardware Acceleration Profile + Benchmark in ToolsView (via Command Palette)
            page.keyboard.press("Control+k")
            page.get_by_test_id("command-palette").wait_for(state="visible", timeout=3000)
            search = page.get_by_test_id("command-palette-search")
            search.click()
            page.keyboard.type("Checksum")
            page.keyboard.press("Enter")
            page.get_by_test_id("tools-view").wait_for(state="visible", timeout=3000)
            page.get_by_test_id("tools-tabs-benchmark").click()

            hw_card = page.get_by_test_id("tools-perf-profile")
            hw_card.wait_for(state="visible", timeout=3000)
            hw_text = hw_card.inner_text()
            assert "Hardware Acceleration" in hw_text, f"Unexpected hardware card text: {hw_text}"
            assert "AVX2" in hw_text, f"Expected SIMD feature badge in: {hw_text}"

            page.get_by_test_id("tools-benchmark-run").click()
            page.get_by_test_id("tools-benchmark-chart").wait_for(state="visible", timeout=3000)
            assert_zero_forbidden_native(page)

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
            print("PLAYWRIGHT PERF OPTIMIZATION VERIFICATION PASSED!")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_perf_optimization_checks()
