"""Playwright E2E test verifying batch extraction runs sequentially without flooding concurrency."""

from __future__ import annotations

import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1451
BASE_URL = f"http://127.0.0.1:{PORT}"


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


TAURI_MOCK_INIT_SCRIPT = """
(() => {
  const callbacks = new Map();
  let nextCbId = 1;
  let nextJobSeq = 1;
  window.__AP_TEST_INVOKES = [];
  window.__AP_ACTIVE_JOBS = new Map();

  window.__AP_EMIT_JOB_EVENT = (jobId, ev) => {
    const rec = window.__AP_ACTIVE_JOBS.get(jobId);
    if (!rec) return;
    const cb = callbacks.get(rec.channelId);
    if (cb) {
      cb({ index: rec.msgIdx++, message: ev });
    }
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
    convertFileSrc(path) {
      return path;
    },
    metadata: {
      currentWindow: { label: 'main' },
      currentWebview: { label: 'main' },
    },
    invoke(cmd, args) {
      if (cmd === 'get_app_meta') {
        return Promise.resolve({ version: '1.3.0', platform: 'windows', arch: 'x86_64', threads: 8 });
      }
      if (cmd === 'take_startup_action') {
        return Promise.resolve(null);
      }
      if (cmd === 'get_windows_accent_color') {
        return Promise.resolve('#0067C0');
      }
      if (cmd === 'show_main_window') {
        return Promise.resolve(null);
      }
      if (cmd === 'plugin:window|is_maximized') {
        return Promise.resolve(false);
      }
      if (cmd === 'plugin:event|listen') {
        return Promise.resolve(0);
      }
      if (cmd === 'plugin:window|set_min_size' || cmd === 'plugin:window|set_size' || cmd === 'plugin:window|center') {
        return Promise.resolve(null);
      }
      if (cmd === 'extract_archive_job') {
        const jobId = `mock-job-${nextJobSeq++}`;
        const archivePath = args?.options?.archivePath || '';
        const outputDir = args?.options?.outputDir || '';
        const channelId = args?.onEvent?.id ?? args?.onEvent;
        window.__AP_TEST_INVOKES.push({ cmd, archivePath, jobId });
        window.__AP_ACTIVE_JOBS.set(jobId, { channelId, msgIdx: 0, archivePath, outputDir });
        setTimeout(() => {
          window.__AP_EMIT_JOB_EVENT(jobId, {
            jobId,
            kind: 'extract',
            title: archivePath,
            status: 'running',
            percent: 25,
            processedBytes: 256,
            totalBytes: 1024,
            speedBytesPerSec: 1024,
            etaSeconds: 1,
            currentFile: 'file.txt',
            outputPath: null,
            error: null,
          });
        }, 10);
        return Promise.resolve(jobId);
      }
      return Promise.resolve(null);
    },
  };
})();
"""


def run_batch_extract_sequential_checks() -> None:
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
            context = browser.new_context(viewport={"width": 780, "height": 560})
            context.add_init_script(TAURI_MOCK_INIT_SCRIPT)
            page = context.new_page()

            # 1. BatchExtractView must queue archives sequentially (second archive starts only after first completes)
            q_batch = urllib.parse.urlencode(
                {
                    "batchExtract": "smart",
                    "paths": r"C:\Users\Administrator\Downloads\script_test_en.zip|C:\Users\Administrator\Downloads\ladybird-master.zip",
                }
            )
            page.goto(f"{BASE_URL}/?{q_batch}", wait_until="networkidle")
            page.get_by_test_id("batch-extract-window").wait_for(state="visible", timeout=3000)
            page.wait_for_timeout(120)

            invokes_before = page.evaluate("() => window.__AP_TEST_INVOKES")
            assert len(invokes_before) == 1, (
                f"BatchExtractView must start only 1 archive at a time, got {len(invokes_before)}: {invokes_before}"
            )
            first_job_id = invokes_before[0]["jobId"]

            # Complete first archive -> second archive should now start
            page.evaluate(
                """(jobId) => {
                  window.__AP_EMIT_JOB_EVENT(jobId, {
                    jobId,
                    kind: 'extract',
                    title: 'script_test_en.zip',
                    status: 'completed',
                    percent: 100,
                    processedBytes: 1024,
                    totalBytes: 1024,
                    speedBytesPerSec: 1024,
                    etaSeconds: 0,
                    currentFile: null,
                    outputPath: 'C:\\\\Users\\\\Administrator\\\\Downloads\\\\script_test_en',
                    error: null,
                  });
                }""",
                first_job_id,
            )
            page.wait_for_timeout(120)
            invokes_after = page.evaluate("() => window.__AP_TEST_INVOKES")
            assert len(invokes_after) == 2, (
                f"Second archive should start after first completes, got: {invokes_after}"
            )

            # 2. ExtractView batch mode must also extract sequentially and NOT mark done prematurely
            page2 = context.new_page()
            page2.set_viewport_size({"width": 1280, "height": 800})
            page2.goto(BASE_URL, wait_until="networkidle")
            page2.get_by_test_id("sidebar-nav-extract").click()
            page2.get_by_test_id("extract-view").wait_for(state="visible", timeout=3000)

            # Drop 2 files onto extract dropzone
            page2.evaluate(
                """() => {
                  const dz = document.querySelector('[data-testid="extract-dropzone"]');
                  const dt = new DataTransfer();
                  dt.items.add(new File(['a'], 'script_test_en.zip'));
                  dt.items.add(new File(['b'], 'ladybird-master.zip'));
                  dz.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }));
                }"""
            )
            page2.get_by_test_id("extract-batch-list").wait_for(state="visible", timeout=3000)
            page2.get_by_test_id("extract-start-btn").click()
            page2.wait_for_timeout(120)

            ev_invokes = page2.evaluate("() => window.__AP_TEST_INVOKES")
            assert len(ev_invokes) == 1, (
                f"ExtractView batch must start only 1 archive at a time, got {len(ev_invokes)}: {ev_invokes}"
            )
            assert page2.get_by_test_id("extract-done-actions").count() == 0, (
                "ExtractView must NOT show extract-done-actions before batch jobs finish"
            )

            # Complete first, verify second starts and still not done
            j1 = ev_invokes[0]["jobId"]
            page2.evaluate(
                """(jobId) => {
                  window.__AP_EMIT_JOB_EVENT(jobId, {
                    jobId,
                    kind: 'extract',
                    title: 'script_test_en.zip',
                    status: 'completed',
                    percent: 100,
                    processedBytes: 1024,
                    totalBytes: 1024,
                    speedBytesPerSec: 1024,
                    etaSeconds: 0,
                    currentFile: null,
                    outputPath: 'script_test_en',
                    error: null,
                  });
                }""",
                j1,
            )
            page2.wait_for_timeout(120)
            ev_invokes2 = page2.evaluate("() => window.__AP_TEST_INVOKES")
            assert len(ev_invokes2) == 2, f"Second batch archive did not start: {ev_invokes2}"
            assert page2.get_by_test_id("extract-done-actions").count() == 0, (
                "ExtractView must NOT show extract-done-actions while second archive is still running"
            )

            # Complete second -> now done actions appear
            j2 = ev_invokes2[1]["jobId"]
            page2.evaluate(
                """(jobId) => {
                  window.__AP_EMIT_JOB_EVENT(jobId, {
                    jobId,
                    kind: 'extract',
                    title: 'ladybird-master.zip',
                    status: 'completed',
                    percent: 100,
                    processedBytes: 2048,
                    totalBytes: 2048,
                    speedBytesPerSec: 1024,
                    etaSeconds: 0,
                    currentFile: null,
                    outputPath: 'ladybird-master',
                    error: null,
                  });
                }""",
                j2,
            )
            page2.get_by_test_id("extract-done-actions").wait_for(state="visible", timeout=3000)

            browser.close()
            print("BATCH EXTRACT SEQUENTIAL E2E PASS")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_batch_extract_sequential_checks()
