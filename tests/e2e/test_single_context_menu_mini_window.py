"""Playwright E2E test verifying single-file context menu actions open Mini Window and auto-execute."""

from __future__ import annotations

import json
import subprocess
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PORT = 1455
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


def make_init_script(startup_action: dict) -> str:
    action_json = json.dumps(startup_action)
    return f"""
(() => {{
  const callbacks = new Map();
  let nextCbId = 1;
  let nextJobSeq = 1;
  window.__AP_TEST_INVOKES = [];
  window.__AP_WINDOW_SIZES = [];
  window.__AP_ACTIVE_JOBS = new Map();

  window.__AP_EMIT_JOB_EVENT = (jobId, ev) => {{
    const rec = window.__AP_ACTIVE_JOBS.get(jobId);
    if (!rec) return;
    const cb = callbacks.get(rec.channelId);
    if (cb) {{
      cb({{ index: rec.msgIdx++, message: ev }});
    }}
  }};

  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {{
    unregisterListener() {{}},
  }};

  window.__TAURI_INTERNALS__ = {{
    transformCallback(cb) {{
      const id = nextCbId++;
      callbacks.set(id, cb);
      return id;
    }},
    unregisterCallback(id) {{
      callbacks.delete(id);
    }},
    convertFileSrc(path) {{
      return path;
    }},
    metadata: {{
      currentWindow: {{ label: 'main' }},
      currentWebview: {{ label: 'main' }},
    }},
    invoke(cmd, args) {{
      if (cmd === 'get_app_meta') {{
        return Promise.resolve({{ version: '1.3.0', platform: 'windows', arch: 'x86_64', threads: 8 }});
      }}
      if (cmd === 'take_startup_action') {{
        return Promise.resolve({action_json});
      }}
      if (cmd === 'get_windows_accent_color') {{
        return Promise.resolve('#0067C0');
      }}
      if (cmd === 'show_main_window') {{
        return Promise.resolve(null);
      }}
      if (cmd === 'plugin:window|is_maximized') {{
        return Promise.resolve(false);
      }}
      if (cmd === 'plugin:event|listen') {{
        return Promise.resolve(0);
      }}
      if (cmd === 'plugin:window|set_size') {{
        window.__AP_WINDOW_SIZES.push(args?.value ?? args);
        return Promise.resolve(null);
      }}
      if (cmd === 'plugin:window|set_min_size' || cmd === 'plugin:window|center') {{
        return Promise.resolve(null);
      }}
      if (cmd === 'extract_archive_job') {{
        const jobId = `mock-extract-${{nextJobSeq++}}`;
        const archivePath = args?.options?.archivePath || '';
        const outputDir = args?.options?.outputDir || '';
        const smartExtract = Boolean(args?.options?.smartExtract);
        const channelId = args?.onEvent?.id ?? args?.onEvent;
        window.__AP_TEST_INVOKES.push({{ cmd, archivePath, outputDir, smartExtract, jobId }});
        window.__AP_ACTIVE_JOBS.set(jobId, {{ channelId, msgIdx: 0, archivePath, outputDir }});
        setTimeout(() => {{
          window.__AP_EMIT_JOB_EVENT(jobId, {{
            jobId,
            kind: 'extract',
            title: archivePath,
            status: 'completed',
            percent: 100,
            processedBytes: 1024,
            totalBytes: 1024,
            speedBytesPerSec: 10240,
            etaSeconds: 0,
            currentFile: null,
            outputPath: outputDir,
            error: null,
          }});
        }}, 20);
        return Promise.resolve(jobId);
      }}
      if (cmd === 'create_archive_job') {{
        const jobId = `mock-create-${{nextJobSeq++}}`;
        const outputPath = args?.options?.outputPath || '';
        const format = args?.options?.format || '';
        const sources = args?.options?.sources || [];
        const channelId = args?.onEvent?.id ?? args?.onEvent;
        window.__AP_TEST_INVOKES.push({{ cmd, outputPath, format, sources, jobId }});
        window.__AP_ACTIVE_JOBS.set(jobId, {{ channelId, msgIdx: 0, outputPath, sources }});
        setTimeout(() => {{
          window.__AP_EMIT_JOB_EVENT(jobId, {{
            jobId,
            kind: 'create',
            title: outputPath,
            status: 'completed',
            percent: 100,
            processedBytes: 1024,
            totalBytes: 1024,
            speedBytesPerSec: 10240,
            etaSeconds: 0,
            currentFile: null,
            outputPath,
            error: null,
          }});
        }}, 20);
        return Promise.resolve(jobId);
      }}
      return Promise.resolve(null);
    }},
  }};
}})();
"""


def run_checks() -> None:
    proc = subprocess.Popen(
        ["npx.cmd", "vite", "--port", str(PORT), "--strictPort", "--host", "127.0.0.1"],
        cwd=str(PROJECT_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        wait_for_server(BASE_URL)
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            # 1. Single-file Extract Here -> must open Mini Window and auto-run extract_archive_job (smartExtract=false)
            ctx1 = browser.new_context()
            page1 = ctx1.new_page()
            page1.add_init_script(
                make_init_script(
                    {
                        "mode": "extractHere",
                        "paths": [r"C:\Users\Administrator\Downloads\bundle.zip"],
                    }
                )
            )
            page1.goto(BASE_URL, wait_until="networkidle")
            page1.wait_for_selector('[data-testid="batch-extract-window"]', timeout=5000)
            assert page1.locator('.ap-window[data-mini="true"]').count() == 1, "Expected mini window mode for single Extract Here"
            page1.wait_for_function("() => window.__AP_TEST_INVOKES.length >= 1", timeout=5000)
            invokes1 = page1.evaluate("() => window.__AP_TEST_INVOKES")
            assert invokes1[0]["cmd"] == "extract_archive_job"
            assert invokes1[0]["smartExtract"] is False
            page1.wait_for_selector('[data-testid="batch-extract-open-btn"]', timeout=5000)
            ctx1.close()

            # 2. Single-file Extract Here (Smart) -> must open Mini Window and auto-run extract_archive_job (smartExtract=true)
            ctx2 = browser.new_context()
            page2 = ctx2.new_page()
            page2.add_init_script(
                make_init_script(
                    {
                        "mode": "extractSmart",
                        "paths": [r"C:\Users\Administrator\Downloads\bundle.7z"],
                    }
                )
            )
            page2.goto(BASE_URL, wait_until="networkidle")
            page2.wait_for_selector('[data-testid="batch-extract-window"]', timeout=5000)
            assert page2.locator('.ap-window[data-mini="true"]').count() == 1, "Expected mini window mode for single Extract Smart"
            page2.wait_for_function("() => window.__AP_TEST_INVOKES.length >= 1", timeout=5000)
            invokes2 = page2.evaluate("() => window.__AP_TEST_INVOKES")
            assert invokes2[0]["cmd"] == "extract_archive_job"
            assert invokes2[0]["smartExtract"] is True
            page2.wait_for_selector('[data-testid="batch-extract-open-btn"]', timeout=5000)
            ctx2.close()

            # 3. Single-file Quick Compress (.zip, .7z, .rar, .tar.zst) -> must open Mini Window and auto-run create_archive_job
            for mode, expected_fmt in [
                ("quickCompressZip", "zip"),
                ("quickCompress7z", "sevenZ"),
                ("quickCompressRar", "rar"),
                ("quickCompressTarZst", "tarZst"),
            ]:
                ctx = browser.new_context()
                page = ctx.new_page()
                page.add_init_script(
                    make_init_script(
                        {
                            "mode": mode,
                            "paths": [r"C:\Users\Administrator\Downloads\archive.zip"],
                        }
                    )
                )
                page.goto(BASE_URL, wait_until="networkidle")
                page.wait_for_selector('[data-testid="quick-compress-window"]', timeout=5000)
                assert page.locator('.ap-window[data-mini="true"]').count() == 1, f"Expected mini window for {mode}"
                page.wait_for_function("() => window.__AP_TEST_INVOKES.length >= 1", timeout=5000)
                invokes = page.evaluate("() => window.__AP_TEST_INVOKES")
                assert invokes[0]["cmd"] == "create_archive_job"
                assert invokes[0]["format"] == expected_fmt
                ctx.close()

            browser.close()
        print("PASS: single-file Extract Here, Extract Smart, and all Quick Compress options auto-execute in Mini Window")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_checks()
