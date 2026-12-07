"""End-to-end Playwright verification for ArcPress Stage 1."""

from __future__ import annotations

import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1429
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


def run_stage1_checks() -> None:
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

            # 1. Zero forbidden native interactive HTML tags
            for tag in FORBIDDEN_NATIVE_TAGS:
                count = page.locator(tag).count()
                assert count == 0, f"Forbidden native element <{tag}> found ({count}x)"
            anchor_btn_count = page.locator("a[role='button'], a:not([href])").count()
            assert anchor_btn_count == 0, f"Forbidden <a> used as button ({anchor_btn_count}x)"

            # 2. Design tokens & motion tokens loaded on :root
            tokens = page.evaluate(
                """() => {
                    const cs = getComputedStyle(document.documentElement);
                    return {
                        bgApp: cs.getPropertyValue('--bg-app').trim().toLowerCase(),
                        accent: cs.getPropertyValue('--accent').trim().toLowerCase(),
                        durationFast: cs.getPropertyValue('--duration-fast').trim(),
                        durationBase: cs.getPropertyValue('--duration-base').trim(),
                        easeOut: cs.getPropertyValue('--ease-out').trim(),
                        titlebarH: cs.getPropertyValue('--titlebar-height').trim(),
                    };
                }"""
            )
            assert tokens["bgApp"] == "#f6f7f9", f"Unexpected default light --bg-app: {tokens['bgApp']}"
            assert tokens["accent"] != "", "Default --accent must be set"
            assert tokens["durationFast"] == "150ms", f"Unexpected --duration-fast: {tokens['durationFast']}"
            assert tokens["durationBase"] == "220ms", f"Unexpected --duration-base: {tokens['durationBase']}"
            assert tokens["titlebarH"] == "48px", f"Unexpected --titlebar-height: {tokens['titlebarH']}"
            assert tokens["easeOut"] != "", "--ease-out token must be set"

            # 3. Custom TitleBar structure & visual parity
            titlebar = page.get_by_test_id("custom-titlebar")
            assert titlebar.is_visible(), "Custom TitleBar not visible"
            tb_box = titlebar.bounding_box()
            assert tb_box is not None and abs(tb_box["height"] - 48.0) <= 1.0, (
                f"Expected TitleBar height ~48px, got {tb_box}"
            )
            assert titlebar.inner_text().strip() == "ArcPress", (
                f"Expected only ArcPress in TitleBar without tab subtitle, got: {titlebar.inner_text()!r}"
            )
            assert page.locator("[data-testid='titlebar-command-trigger']").count() == 0

            # Light/Dark logo switches cleanly with theme
            logo_img = page.locator(".ap-titlebar-logo img")
            assert logo_img.count() == 1
            assert "arcpress-icon-light.svg" in (logo_img.get_attribute("src") or "")

            # Window controls ARIA + keyboard accessibility
            for test_id in ["window-minimize", "window-maximize", "window-close"]:
                ctrl = page.get_by_test_id(test_id)
                assert ctrl.is_visible(), f"Missing {test_id}"
                assert ctrl.get_attribute("role") == "button"
                assert ctrl.get_attribute("tabindex") == "0"
                aria_label = ctrl.get_attribute("aria-label")
                assert aria_label and len(aria_label) > 3, f"Missing aria-label on {test_id}"

            # Keyboard activation on maximize toggle updates aria-label & icon state in browser preview
            max_btn = page.get_by_test_id("window-maximize")
            initial_label = max_btn.get_attribute("aria-label")
            max_btn.focus()
            page.keyboard.press("Enter")
            after_label = max_btn.get_attribute("aria-label")
            assert initial_label != after_label, "Maximize button should toggle state on Enter"

            # Double-click drag region toggles maximize state
            drag_region = page.get_by_test_id("titlebar-drag-region")
            drag_region.dblclick()
            restored_label = max_btn.get_attribute("aria-label")
            assert restored_label == initial_label, "Titlebar double-click should toggle maximize"

            # Ctrl+K does not open removed CommandPalette
            page.keyboard.press("Control+k")
            assert page.locator("[data-testid='command-palette']").count() == 0

            # 4. Sidebar 6 items, centered active pill indicator across ALL tabs & keyboard navigation
            win_radius = page.evaluate(
                "getComputedStyle(document.querySelector('.ap-window')).borderTopLeftRadius"
            )
            assert win_radius == "0px", f"Expected .ap-window borderTopLeftRadius == 0px, got {win_radius}"

            nav_items = page.locator("[data-testid^='sidebar-nav-']")
            assert nav_items.count() == 6, f"Expected 6 sidebar nav items, got {nav_items.count()}"
            for nav_id in ["create", "extract", "browse", "queue", "history", "settings"]:
                nav_el = page.get_by_test_id(f"sidebar-nav-{nav_id}")
                nav_el.click()
                page.wait_for_timeout(300)
                align = page.evaluate(
                    """(id) => {
                        const nav = document.querySelector(`[data-testid="sidebar-nav-${id}"]`);
                        const ind = document.querySelector('.ap-sidebar-indicator');
                        const svg = nav.querySelector('svg');
                        const span = nav.querySelector('span');
                        const nr = nav.getBoundingClientRect();
                        const ir = ind.getBoundingClientRect();
                        const sr = svg.getBoundingClientRect();
                        const tr = span.getBoundingClientRect();
                        const indCenter = ir.top + ir.height / 2;
                        return {
                            indDiffY: Math.abs(ir.top - nr.top),
                            indDiffH: Math.abs(ir.height - nr.height),
                            svgCenterDiff: Math.abs((sr.top + sr.height / 2) - indCenter),
                            textCenterDiff: Math.abs((tr.top + tr.height / 2) - indCenter),
                        };
                    }""",
                    nav_id,
                )
                assert align["indDiffY"] <= 0.5, f"{nav_id} indicator Y misaligned: {align}"
                assert align["indDiffH"] <= 0.5, f"{nav_id} indicator H misaligned: {align}"
                assert align["svgCenterDiff"] <= 1.5, f"{nav_id} icon not centered in active pill: {align}"
                assert align["textCenterDiff"] <= 1.5, f"{nav_id} text not centered in active pill: {align}"

            browse_nav = page.get_by_test_id("sidebar-nav-browse")
            browse_nav.focus()
            page.keyboard.press("Space")
            assert titlebar.inner_text().strip() == "ArcPress", (
                f"TitleBar should remain clean without tab name, got: {titlebar.inner_text()!r}"
            )

            # 5. Theme, density, reduced-motion, and language controls on shell preview (Settings tab)
            page.get_by_test_id("sidebar-nav-settings").click()
            page.get_by_test_id("preview-theme-dark").click()
            assert page.evaluate("document.documentElement.dataset.theme") == "dark"
            assert "arcpress-icon.svg" in (logo_img.get_attribute("src") or "")
            dark_bg = page.evaluate(
                "getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim().toLowerCase()"
            )
            assert dark_bg == "#0e0f12", f"Dark theme --bg-app mismatch: {dark_bg}"
            page.get_by_test_id("preview-theme-light").click()
            assert page.evaluate("document.documentElement.dataset.theme") == "light"
            assert "arcpress-icon-light.svg" in (logo_img.get_attribute("src") or "")
            light_bg = page.evaluate(
                "getComputedStyle(document.documentElement).getPropertyValue('--bg-app').trim().toLowerCase()"
            )
            assert light_bg == "#f6f7f9", f"Light theme --bg-app mismatch: {light_bg}"

            page.get_by_test_id("preview-density-compact").click()
            assert page.evaluate("document.documentElement.dataset.density") == "compact"
            compact_h = page.evaluate(
                "getComputedStyle(document.documentElement).getPropertyValue('--titlebar-height').trim()"
            )
            assert compact_h == "42px", f"Compact titlebar height mismatch: {compact_h}"

            page.get_by_test_id("preview-reduced-motion").click()
            assert page.evaluate("document.documentElement.dataset.reducedMotion") == "true"
            fast_dur = page.evaluate(
                "getComputedStyle(document.documentElement).getPropertyValue('--duration-fast').trim()"
            )
            assert fast_dur == "0ms", f"Reduced motion duration mismatch: {fast_dur}"

            # 6. Status bar check
            statusbar = page.get_by_test_id("app-statusbar")
            assert statusbar.is_visible()
            sb_box = statusbar.bounding_box()
            assert sb_box is not None and sb_box["height"] >= 24.0

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_stage1_checks()
    print("STAGE 1 E2E PASS")
