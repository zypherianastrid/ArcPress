"""Playwright E2E test verifying QuickCompressView compresses batch paths sequentially."""

from __future__ import annotations

import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1452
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
        return Promise.resolve({
          mode: 'quickCompressZip',
          paths: [
            'C:\\\\Users\\\\Administrator\\\\Downloads\\\\folderA',
            'C:\\\\Users\\\\Administrator\\\\Downloads\\\\folderB',
          ],
        });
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
      if (cmd === 'create_archive_job') {
        const jobId = `mock-create-${nextJobSeq++}`;
        const outputPath = args?.options?.outputPath || '';
        const sources = args?.options?.sources || [];
        const channelId = args?.onEvent?.id ?? args?.onEvent;
        window.__AP_TEST_INVOKES.push({ cmd, outputPath, sources, jobId });
        window.__AP_ACTIVE_JOBS.set(jobId, { channelId, msgIdx: 0, outputPath, sources });
        setTimeout(() => {
          window.__AP_EMIT_JOB_EVENT(jobId, {
            jobId,
            kind: 'create',
            title: outputPath,
            status: 'running',
            percent: 30,
            processedBytes: 512,
            totalBytes: 2048,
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


def run_quick_compress_sequential_checks() -> None:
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

            page.goto(BASE_URL, wait_until="networkidle")
            page.get_by_test_id("quick-compress-window").wait_for(state="visible", timeout=4000)
            page.wait_for_timeout(120)

            invokes_before = page.evaluate("() => window.__AP_TEST_INVOKES")
            assert len(invokes_before) == 1, (
                f"QuickCompressView must start only 1 job at a time, got {len(invokes_before)}: {invokes_before}"
            )
            first_job_id = invokes_before[0]["jobId"]

            page.evaluate(
                """(jobId) => {
                  window.__AP_EMIT_JOB_EVENT(jobId, {
                    jobId,
                    kind: 'create',
                    title: 'folderA.zip',
                    status: 'completed',
                    percent: 100,
                    processedBytes: 2048,
                    totalBytes: 2048,
                    speedBytesPerSec: 1024,
                    etaSeconds: 0,
                    currentFile: null,
                    outputPath: 'C:\\\\Users\\\\Administrator\\\\Downloads\\\\folderA.zip',
                    error: null,
                  });
                }""",
                first_job_id,
            )
            page.wait_for_timeout(120)
            invokes_after = page.evaluate("() => window.__AP_TEST_INVOKES")
            assert len(invokes_after) == 2, (
                f"Second quick compress job should start after first completes, got: {invokes_after}"
            )

            browser.close()
            print("QUICK COMPRESS SEQUENTIAL E2E PASS")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_quick_compress_sequential_checks()
