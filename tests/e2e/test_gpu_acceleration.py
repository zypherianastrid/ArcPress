"""Playwright E2E verification for Hybrid CPU + GPU Hardware Acceleration UI."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1448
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


def run_gpu_accel_checks() -> None:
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

            # 1. Settings -> Hardware Acceleration controls & persistence
            page.get_by_test_id("sidebar-nav-settings").click()
            hw_card = page.get_by_test_id("settings-hw-accel-card")
            hw_card.wait_for(state="visible", timeout=3000)
            gpu_status = page.get_by_test_id("settings-gpu-status").inner_text()
            assert "GTX 1050" in gpu_status or "GPU" in gpu_status, f"Unexpected GPU banner: {gpu_status}"

            accel_select = page.get_by_test_id("settings-accel-mode")
            accel_select.click()
            for opt in ["Otomatis (Disarankan)", "CPU Only (AVX2 / SIMD)", "Prioritaskan GPU", "Hybrid CPU + GPU"]:
                page.get_by_role("option", name=opt).wait_for(state="visible", timeout=2000)
            page.get_by_role("option", name="Hybrid CPU + GPU").click()

            backend_select = page.get_by_test_id("settings-gpu-backend")
            backend_select.click()
            page.get_by_role("option", name="NVIDIA CUDA / nvCOMP").click()

            page.get_by_test_id("settings-multi-gpu").click()
            assert_zero_forbidden_native(page)

            # Verify persisted across reload
            page.reload(wait_until="networkidle")
            page.get_by_test_id("sidebar-nav-settings").click()
            assert "Hybrid CPU + GPU" in page.get_by_test_id("settings-accel-mode").inner_text()
            assert "NVIDIA CUDA / nvCOMP" in page.get_by_test_id("settings-gpu-backend").inner_text()

            # 2. ToolsView -> Benchmark tab GPU kernel test + hardware profile badge
            page.keyboard.press("Control+k")
            page.get_by_test_id("command-palette").wait_for(state="visible", timeout=2000)
            search = page.get_by_test_id("command-palette-search")
            search.click()
            page.keyboard.type("Checksum")
            page.keyboard.press("Enter")
            page.get_by_test_id("tools-view").wait_for(state="visible", timeout=3000)
            page.get_by_test_id("tools-tabs-benchmark").click()

            prof = page.get_by_test_id("tools-perf-profile")
            prof.wait_for(state="visible", timeout=3000)
            assert "GPU:" in prof.inner_text(), f"Expected GPU badge in profile: {prof.inner_text()}"

            page.get_by_test_id("tools-gpu-bench-btn").click()
            gpu_res = page.get_by_test_id("tools-gpu-bench-result")
            gpu_res.wait_for(state="visible", timeout=3000)
            assert "OpenCL C99 GPU Kernel" in gpu_res.inner_text()
            assert_zero_forbidden_native(page)

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
            print("PLAYWRIGHT GPU ACCELERATION VERIFICATION PASSED!")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_gpu_accel_checks()
