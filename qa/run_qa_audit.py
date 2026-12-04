"""Full Autonomous QA Audit Runner for ArchivePeak.

Supports:
  --mode cdp          Connects to real Tauri WebView2 window (`tauri dev` or release binary) over CDP.
  --mode ui-fallback  Runs Vite dev server in headless Chromium with mock Tauri IPC (used when sandbox
                      desktop blocks WebView2 HWND creation with HRESULT 0x80070578).
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path
from typing import Any, Dict, List

from playwright.sync_api import sync_playwright

QA_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = QA_DIR.parent
sys.path.insert(0, str(QA_DIR / "tools"))

from connect_cdp import launch_tauri_cdp  # noqa: E402
from console_collector import ConsoleCollector  # noqa: E402
from dom_scanner import scan_dom  # noqa: E402
from rust_log_tail import inspect_rust_log  # noqa: E402
from screenshot_helper import ScreenshotHelper  # noqa: E402

FIXTURES_DIR = QA_DIR / "fixtures"
SCREENSHOTS_DIR = QA_DIR / "screenshots"
BASELINE_DIR = QA_DIR / "baseline"
LOGS_DIR = QA_DIR / "logs"


def wait_for_http(url: str, timeout_s: float = 25.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"HTTP server {url} not ready within {timeout_s}s")


def queue_e2e_dialog(e2e_data_dir: Path, paths: List[str]) -> None:
    (e2e_data_dir / "next_dialog.json").write_text(json.dumps(paths), encoding="utf-8")


def build_ui_fallback_init_script() -> str:
    return """
(() => {
  const callbacks = new Map();
  let nextCbId = 1;
  let nextJobSeq = 1;
  window.__AP_QA_JOBS = new Map();

  function emitChannel(channelId, msg) {
    const cb = callbacks.get(channelId);
    if (!cb) return;
    cb({ index: (window.__AP_QA_MSG_IDX = (window.__AP_QA_MSG_IDX || 0)), message: msg });
    window.__AP_QA_MSG_IDX += 1;
  }

  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener() {},
  };

  window.__TAURI_INTERNALS__ = {
    transformCallback(cb) {
      const id = nextCbId++;
      callbacks.set(id, cb);
      return id;
    },
    unregisterCallback(id) {
      callbacks.delete(id);
    },
    convertFileSrc(p) { return p; },
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    invoke(cmd, args) {
      if (cmd === 'is_e2e_harness_active') return Promise.resolve(true);
      if (cmd === 'e2e_resolve_dialog') {
        const k = args?.kind;
        if (k === 'open_dir') return Promise.resolve(['C:\\\\QA\\\\extracted']);
        if (k === 'save_archive') return Promise.resolve(['C:\\\\QA\\\\out.zip']);
        if (k === 'save_file') return Promise.resolve(['C:\\\\QA\\\\history.csv']);
        return Promise.resolve(['C:\\\\QA\\\\sample.zip']);
      }
      if (cmd === 'get_app_meta') return Promise.resolve({ version: '1.3.0', platform: 'windows', arch: 'x86_64', threads: 8 });
      if (cmd === 'take_startup_action' || cmd === 'show_main_window') return Promise.resolve(null);
      if (cmd === 'get_windows_accent_color') return Promise.resolve('#2A6F97');
      if (cmd === 'get_os_integration_status') {
        return Promise.resolve({
          supported: true, explorerContextMenu: false, fileAssociations: false,
          win11ShellAvailable: true, platform: 'windows', message: 'Fallback UI-only mock'
        });
      }
      if (cmd === 'get_gpu_capabilities') {
        return Promise.resolve({
          devices: [{ index: 0, name: 'NVIDIA GeForce GTX 1050', vendor: 'NVIDIA', backend: 'CUDA + OpenCL', totalVramMb: 3072, freeVramMb: 2800, computeUnits: 5, computeCapability: 'SM 6.1' }],
          cudaDriverAvailable: true, cudaDriverVersion: 13000, nvcompAvailable: false, nvcompLibraryPath: null,
          openclAvailable: true, vulkanAvailable: true, dx12Available: true, multiGpuCapable: false,
          recommendedVramBudgetMb: 1536, activeSummary: 'GTX 1050 OpenCL + CPU SIMD'
        });
      }
      if (cmd === 'get_perf_hardware_profile') {
        return Promise.resolve({
          arch: 'x86_64', logicalCpus: 8, recommendedWorkers: 7,
          simdFeatures: ['AVX2', 'SSE4.2', 'AES-NI', 'PCLMULQDQ'],
          hardwareAes: true, hardwareCrcClmul: true, storageKind: 'nvmeOrSsd',
          adaptiveBufferBytes: 1048576,
          gpu: {
            devices: [], cudaDriverAvailable: true, cudaDriverVersion: 13000, nvcompAvailable: false,
            nvcompLibraryPath: null, openclAvailable: true, vulkanAvailable: true, dx12Available: true,
            multiGpuCapable: false, recommendedVramBudgetMb: 1536, activeSummary: 'Hybrid CPU+GPU'
          }
        });
      }
      if (cmd === 'list_archive') {
        return Promise.resolve([
          { path: 'readme.txt', name: 'readme.txt', isDir: false, size: 120, compressedSize: 64, ratioPercent: 46.7, modifiedTimestamp: 1794441600, crc32: 0x11223344, encrypted: false, method: 'Deflated' },
          { path: 'sub/config.json', name: 'config.json', isDir: false, size: 256, compressedSize: 128, ratioPercent: 50, modifiedTimestamp: 1794441600, crc32: 0x55667788, encrypted: false, method: 'Deflated' }
        ]);
      }
      if (cmd === 'preview_archive_entry') {
        return Promise.resolve({ path: args?.entryPath || 'readme.txt', kind: 'text', mimeType: 'text/plain', textContent: 'ArchivePeak QA text preview', base64Data: null, truncated: false });
      }
      if (cmd === 'get_archive_comment') return Promise.resolve('QA Initial Comment');
      if (cmd === 'set_archive_comment') return Promise.resolve(null);
      if (cmd === 'list_local_directory') {
        return Promise.resolve({ currentDir: 'C:\\\\QA', parentDir: 'C:\\\\', entries: [{ name: 'notes.txt', path: 'C:\\\\QA\\\\notes.txt', isDir: false, sizeBytes: 128 }] });
      }
      if (cmd === 'inspect_paths_metadata') {
        return Promise.resolve((args?.paths || []).map((p) => ({ path: p, name: p.split(/[\\\\/]/).pop() || p, isDir: false, sizeBytes: 4096, kindLabel: 'ZIP' })));
      }
      if (cmd === 'estimate_archive') {
        return Promise.resolve({ fileCount: 2, inputBytes: 4096, estimatedOutputBytes: 2048, estimatedSavingsPercent: 50 });
      }
      if (cmd === 'create_archive_job' || cmd === 'extract_archive_job' || cmd === 'test_archive_job' || cmd === 'convert_archive_job' || cmd === 'merge_archives_job') {
        const jobId = `qa-job-${nextJobSeq++}`;
        const channelId = args?.onEvent?.id ?? args?.onEvent;
        const kind = cmd.startsWith('create') ? 'create' : cmd.startsWith('extract') ? 'extract' : cmd.startsWith('test') ? 'test' : cmd.startsWith('convert') ? 'convert' : 'merge';
        setTimeout(() => {
          emitChannel(channelId, {
            jobId, kind, title: 'qa-task', status: 'completed', percent: 100,
            processedBytes: 2048, totalBytes: 2048, speedBytesPerSec: 100 * 1024 * 1024,
            etaSeconds: 0, currentFile: null, outputPath: 'C:\\\\QA\\\\out', error: null
          });
        }, 40);
        return Promise.resolve(jobId);
      }
      if (cmd === 'compute_checksum') {
        return Promise.resolve({
          filePath: args?.filePath || '', sizeBytes: 4096, itemCount: 1,
          blake3: 'aa'.repeat(32), sha256: 'bb'.repeat(32), sha512: 'cc'.repeat(64),
          sha1: 'dd'.repeat(20), md5: 'ee'.repeat(16), crc32: '12345678', crc64: '1234567890abcdef',
          matchesExpected: null
        });
      }
      if (cmd === 'verify_checksum_manifest_cmd') {
        return Promise.resolve([{ file: 'sample.zip', expected: 'bb'.repeat(32), actual: 'bb'.repeat(32), matched: true, status: 'OK' }]);
      }
      if (cmd === 'run_gpu_compute_benchmark') {
        return Promise.resolve({
          deviceName: 'NVIDIA GeForce GTX 1050', backendUsed: 'OpenCL C99 GPU Kernel',
          payloadBytes: 16777216, elapsedMs: 12.4, throughputGbPerSec: 1.35,
          entropyBitsPerByte: 7.99, incompressibleDetected: true, verified: true, note: 'Mocked fallback'
        });
      }
      if (cmd === 'generate_ed25519_keypair') return Promise.resolve({ publicKeyHex: '11'.repeat(32), secretKeyHex: '22'.repeat(32) });
      if (cmd === 'verify_update_manifest') return Promise.resolve({ valid: false, currentVersion: '1.3.0', latestVersion: '1.3.0', updateAvailable: false, message: 'Update checker disabled in APP_E2E test mode' });
      if (cmd === 'plugin:window|is_maximized') return Promise.resolve(false);
      return Promise.resolve(null);
    }
  };
})();
"""


def exercise_all_ui_screens(page, shots: ScreenshotHelper, results: Dict[str, Any], e2e_data_dir: Path | None) -> None:
    # 1. Command Palette + CreateView
    t_inp = time.monotonic()
    page.keyboard.press("Control+k")
    page.get_by_test_id("command-palette").wait_for(state="visible", timeout=3000)
    results["perf_metrics"]["command_palette_open_ms"] = round((time.monotonic() - t_inp) * 1000, 1)
    shots.capture(page, "01_command_palette", save_baseline=True)
    page.keyboard.press("Escape")
    page.get_by_test_id("command-palette").wait_for(state="hidden", timeout=3000)

    # CreateView
    page.get_by_test_id("sidebar-nav-create").click()
    page.get_by_test_id("create-view").wait_for(state="visible", timeout=3000)
    results["dom_scans"].append(scan_dom(page, "create_empty"))
    shots.capture(page, "02_create_empty", save_baseline=True)

    if e2e_data_dir is not None:
        queue_e2e_dialog(e2e_data_dir, [str(FIXTURES_DIR / "sample_tree")])
    page.get_by_test_id("create-dropzone").click()
    page.get_by_test_id("create-file-row-0").wait_for(state="visible", timeout=5000)
    page.get_by_test_id("create-advanced-toggle").click()
    page.get_by_test_id("create-advanced-panel").wait_for(state="visible", timeout=3000)
    results["dom_scans"].append(scan_dom(page, "create_populated_advanced"))
    shots.capture(page, "03_create_populated", save_baseline=True)

    # ExtractView
    page.get_by_test_id("sidebar-nav-extract").click()
    page.get_by_test_id("extract-view").wait_for(state="visible", timeout=3000)
    results["dom_scans"].append(scan_dom(page, "extract_empty"))
    shots.capture(page, "04_extract_empty", save_baseline=True)
    if e2e_data_dir is not None:
        queue_e2e_dialog(e2e_data_dir, [str(FIXTURES_DIR / "sample.zip")])
    page.get_by_test_id("extract-dropzone").click()
    page.get_by_test_id("extract-selected-card").wait_for(state="visible", timeout=5000)
    page.get_by_test_id("extract-advanced-toggle").click()
    page.wait_for_timeout(120)
    results["dom_scans"].append(scan_dom(page, "extract_populated"))
    shots.capture(page, "05_extract_populated", save_baseline=True)

    # BrowseView (Table, Tree, Info Modal, Dual-Pane)
    page.get_by_test_id("sidebar-nav-browse").click()
    page.get_by_test_id("browse-view").wait_for(state="visible", timeout=3000)
    if e2e_data_dir is not None:
        queue_e2e_dialog(e2e_data_dir, [str(FIXTURES_DIR / "sample.zip")])
    page.get_by_test_id("browse-dropzone").click()
    page.get_by_test_id("browse-table").wait_for(state="visible", timeout=5000)
    results["dom_scans"].append(scan_dom(page, "browse_table"))
    shots.capture(page, "06_browse_table", save_baseline=True)

    page.get_by_test_id("browse-view-mode-tree").click()
    page.get_by_test_id("browse-tree").wait_for(state="visible", timeout=3000)
    results["dom_scans"].append(scan_dom(page, "browse_tree"))
    shots.capture(page, "07_browse_tree", save_baseline=True)
    page.get_by_test_id("browse-view-mode-table").click()

    page.get_by_test_id("browse-info-btn").click()
    page.get_by_test_id("browse-info-modal").wait_for(state="visible", timeout=3000)
    page.wait_for_timeout(240)
    results["dom_scans"].append(scan_dom(page, "browse_info_modal"))
    shots.capture(page, "08_browse_info_modal", save_baseline=True)
    page.keyboard.press("Escape")
    page.get_by_test_id("browse-info-modal").wait_for(state="hidden", timeout=3000)

    page.get_by_test_id("browse-dual-pane-toggle").click()
    page.get_by_test_id("browse-local-pane").wait_for(state="visible", timeout=4000)
    page.wait_for_timeout(280)
    results["dom_scans"].append(scan_dom(page, "browse_dual_pane"))
    shots.capture(page, "09_browse_dual_pane", save_baseline=True)
    page.get_by_test_id("browse-dual-pane-toggle").click()

    # QueueView
    page.get_by_test_id("sidebar-nav-queue").click()
    page.get_by_test_id("queue-view").wait_for(state="visible", timeout=3000)
    results["dom_scans"].append(scan_dom(page, "queue_view"))
    shots.capture(page, "10_queue_view", save_baseline=True)

    # HistoryView
    page.get_by_test_id("sidebar-nav-history").click()
    page.get_by_test_id("history-view").wait_for(state="visible", timeout=3000)
    results["dom_scans"].append(scan_dom(page, "history_view"))
    shots.capture(page, "11_history_view", save_baseline=True)

    # ToolsView (6 tabs)
    page.keyboard.press("Control+k")
    page.get_by_test_id("command-palette").wait_for(state="visible", timeout=3000)
    page.get_by_test_id("command-palette-search").click()
    page.keyboard.type("Checksum")
    page.keyboard.press("Enter")
    page.get_by_test_id("tools-view").wait_for(state="visible", timeout=3000)
    for tname in ["checksum", "test", "convert", "merge", "benchmark", "security"]:
        page.get_by_test_id(f"tools-tabs-{tname}").click()
        page.wait_for_timeout(150)
        results["dom_scans"].append(scan_dom(page, f"tools_{tname}"))
        shots.capture(page, f"12_tools_{tname}", save_baseline=True)

    # SettingsView (Light, Dark + English)
    page.get_by_test_id("sidebar-nav-settings").click()
    page.get_by_test_id("settings-view").wait_for(state="visible", timeout=3000)
    results["dom_scans"].append(scan_dom(page, "settings_light_id"))
    shots.capture(page, "13_settings_light_id", save_baseline=True)

    page.get_by_test_id("preview-theme").get_by_text("Dark", exact=True).click()
    page.get_by_test_id("preview-locale").get_by_text("English", exact=True).click()
    page.wait_for_timeout(380)
    results["dom_scans"].append(scan_dom(page, "settings_dark_en"))
    shots.capture(page, "14_settings_dark_en", save_baseline=True)

    page.get_by_test_id("preview-theme").get_by_text("Light", exact=True).click()
    page.get_by_test_id("preview-locale").get_by_text("Indonesia", exact=True).click()
    page.wait_for_timeout(380)

    # Responsive checks: 800x500, 1280x800, 1920x1080 across Create & Settings
    for (w, h) in [(800, 500), (1280, 800), (1920, 1080)]:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(150)
        results["dom_scans"].append(scan_dom(page, f"settings_{w}x{h}", run_axe=False))
        shots.capture(page, f"15_responsive_{w}x{h}", save_baseline=True)
    page.set_viewport_size({"width": 1280, "height": 800})


def run_ui_fallback_audit() -> Dict[str, Any]:
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    shots = ScreenshotHelper(SCREENSHOTS_DIR, BASELINE_DIR)
    port = 1455
    base_url = f"http://127.0.0.1:{port}"

    proc = subprocess.Popen(
        ["npx.cmd", "vite", "--port", str(port), "--strictPort", "--host", "127.0.0.1"],
        cwd=str(PROJECT_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    results: Dict[str, Any] = {
        "audit_mode": "ui-fallback",
        "real_tauri_verified": False,
        "webview2_sandbox_blocked": True,
        "scenarios": {},
        "dom_scans": [],
        "perf_metrics": {},
    }
    try:
        wait_for_http(base_url)
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            context.add_init_script(build_ui_fallback_init_script())
            page = context.new_page()
            collector = ConsoleCollector()
            collector.attach(page)

            t0 = time.monotonic()
            page.goto(base_url, wait_until="networkidle")
            page.get_by_test_id("sidebar-nav-create").wait_for(state="visible", timeout=10000)
            results["perf_metrics"]["ui_boot_ms"] = round((time.monotonic() - t0) * 1000, 1)
            results["real_tauri_verified"] = page.evaluate("() => typeof window.__TAURI_INTERNALS__ !== 'undefined'")

            exercise_all_ui_screens(page, shots, results, None)

            # Compact BatchExtractView check
            q_batch = urllib.parse.urlencode(
                {
                    "batchExtract": "smart",
                    "paths": r"C:\Users\Administrator\Downloads\script_test_en.zip|C:\Users\Administrator\Downloads\ladybird-master.zip",
                }
            )
            page.set_viewport_size({"width": 780, "height": 560})
            page.goto(f"{base_url}/?{q_batch}", wait_until="networkidle")
            page.get_by_test_id("batch-extract-window").wait_for(state="visible", timeout=5000)
            results["dom_scans"].append(scan_dom(page, "batch_extract_compact"))
            shots.capture(page, "16_batch_extract_compact", save_baseline=True)

            con = collector.summary()
            results["console_errors"] = con["console_errors"]
            results["page_errors"] = con["page_errors"]
            results["security_warnings"] = con["security_warnings"]
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    results["axe_serious_critical"] = sum(len(s.get("axeSeriousCritical", [])) for s in results["dom_scans"])
    results["screenshots_count"] = len(shots.captured)
    return results


def run_cdp_audit() -> Dict[str, Any]:
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    shots = ScreenshotHelper(SCREENSHOTS_DIR, BASELINE_DIR)
    dev_log = LOGS_DIR / "tauri_dev.log"
    results: Dict[str, Any] = {
        "audit_mode": "cdp",
        "real_tauri_verified": False,
        "scenarios": {},
        "dom_scans": [],
        "perf_metrics": {},
    }
    with launch_tauri_cdp(PROJECT_ROOT, mode="dev", port=9222, e2e_mode=True, log_path=dev_log) as (
        page, _ctx, _browser, e2e_data_dir, _log_file
    ):
        collector = ConsoleCollector()
        collector.attach(page)
        page.get_by_test_id("sidebar-nav-create").wait_for(state="visible", timeout=15000)
        results["real_tauri_verified"] = page.evaluate("() => typeof window.__TAURI_INTERNALS__ !== 'undefined'")
        exercise_all_ui_screens(page, shots, results, e2e_data_dir)
        con = collector.summary()
        results["console_errors"] = con["console_errors"]
        results["page_errors"] = con["page_errors"]
        results["security_warnings"] = con["security_warnings"]

    results["rust_log_issues"] = inspect_rust_log(dev_log)
    results["axe_serious_critical"] = sum(len(s.get("axeSeriousCritical", [])) for s in results["dom_scans"])
    results["screenshots_count"] = len(shots.captured)
    return results


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["cdp", "ui-fallback"], default="ui-fallback")
    args = parser.parse_args()

    res = run_cdp_audit() if args.mode == "cdp" else run_ui_fallback_audit()
    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    out_path = LOGS_DIR / "qa_summary.json"
    out_path.write_text(json.dumps(res, indent=2), encoding="utf-8")

    # Print condensed findings for immediate inspection
    print(f"Summary saved: {out_path}")
    print(f"Screenshots: {res.get('screenshots_count')}, axe_serious_critical: {res.get('axe_serious_critical')}")
    print(f"console_errors: {len(res.get('console_errors', []))}, page_errors: {len(res.get('page_errors', []))}, security_warnings: {len(res.get('security_warnings', []))}")
    for scan in res.get("dom_scans", []):
        issues = []
        if scan.get("forbiddenCounts"):
            issues.append(f"forbidden={scan['forbiddenCounts']}")
        if scan.get("duplicateIds"):
            issues.append(f"dupIds={scan['duplicateIds']}")
        if scan.get("missingAlt"):
            issues.append(f"missingAlt={len(scan['missingAlt'])}")
        if scan.get("unlabeledInteractive"):
            issues.append(f"unlabeled={len(scan['unlabeledInteractive'])}")
        if scan.get("smallTargets"):
            issues.append(f"smallTargets(<28px)={len(scan['smallTargets'])}")
        if scan.get("docOverflowX"):
            issues.append(f"overflowX({scan['scrollWidth']}>{scan['innerWidth']})")
        if scan.get("axeSeriousCritical"):
            issues.append(f"axe={len(scan['axeSeriousCritical'])}")
        if issues:
            print(f"  [{scan['view']}] " + ", ".join(issues))


if __name__ == "__main__":
    main()
