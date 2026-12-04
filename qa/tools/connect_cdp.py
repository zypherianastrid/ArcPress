"""Launch real ArchivePeak Tauri app (dev or release) with WebView2 CDP port and connect Playwright."""

from __future__ import annotations

import os
import subprocess
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, Optional, Tuple

from playwright.sync_api import Browser, BrowserContext, Page, sync_playwright


def wait_for_cdp(port: int, timeout_s: float = 120.0) -> None:
    url = f"http://127.0.0.1:{port}/json/version"
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.0) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.35)
    raise RuntimeError(f"WebView2 CDP port {port} did not open within {timeout_s}s")


def kill_process_tree(pid: int) -> None:
    subprocess.run(
        ["taskkill", "/PID", str(pid), "/T", "/F"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )


@contextmanager
def launch_tauri_cdp(
    project_root: Path,
    mode: str = "dev",
    exe_path: Optional[Path] = None,
    cli_args: Optional[list[str]] = None,
    port: int = 9222,
    e2e_mode: bool = True,
    log_path: Optional[Path] = None,
) -> Iterator[Tuple[Page, BrowserContext, Browser, Path, Path]]:
    """Launches ArchivePeak (`tauri dev` or a built binary) with isolated WebView2 user data
    and `--remote-debugging-port=<port>`, connects via Playwright CDP, and verifies
    `window.__TAURI_INTERNALS__` is present."""
    temp_root = Path(tempfile.mkdtemp(prefix="archivepeak_qa_"))
    wv2_dir = temp_root / "webview2_user_data"
    wv2_dir.mkdir(parents=True, exist_ok=True)
    e2e_data_dir = temp_root / "e2e_data"
    e2e_data_dir.mkdir(parents=True, exist_ok=True)

    log_file_path = log_path or (temp_root / "tauri_stdout_stderr.log")
    log_fh = open(log_file_path, "w", encoding="utf-8", errors="replace")

    env = os.environ.copy()
    env["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = f"--remote-debugging-port={port}"
    env["WEBVIEW2_USER_DATA_FOLDER"] = str(wv2_dir)
    if e2e_mode:
        env["APP_E2E"] = "1"
        env["APP_E2E_DATA_DIR"] = str(e2e_data_dir)
    else:
        env.pop("APP_E2E", None)
        env.pop("APP_E2E_DATA_DIR", None)

    if mode == "dev":
        env["CARGO_NET_OFFLINE"] = "true"
        cmd = ["npx.cmd", "tauri", "dev", "--no-watch"]
        if cli_args:
            cmd.extend(["--", *cli_args])
        proc = subprocess.Popen(
            cmd,
            cwd=str(project_root),
            env=env,
            stdout=log_fh,
            stderr=subprocess.STDOUT,
        )
    else:
        target_exe = exe_path or (project_root / "src-tauri" / "target" / "release" / "archivepeak.exe")
        if not target_exe.exists():
            raise FileNotFoundError(f"Release binary not found: {target_exe}")
        cmd = [str(target_exe), *(cli_args or [])]
        proc = subprocess.Popen(
            cmd,
            cwd=str(target_exe.parent),
            env=env,
            stdout=log_fh,
            stderr=subprocess.STDOUT,
        )

    try:
        wait_for_cdp(port, timeout_s=150.0 if mode == "dev" else 45.0)
        with sync_playwright() as p:
            browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{port}")
            deadline = time.monotonic() + 25.0
            page = None
            ctx = None
            while time.monotonic() < deadline:
                if browser.contexts and browser.contexts[0].pages:
                    ctx = browser.contexts[0]
                    page = ctx.pages[0]
                    break
                time.sleep(0.25)
            if page is None or ctx is None:
                raise RuntimeError("No WebView2 page found on CDP context")

            page.wait_for_load_state("domcontentloaded", timeout=15000)
            has_tauri = page.evaluate("() => typeof window.__TAURI_INTERNALS__ !== 'undefined'")
            if not has_tauri:
                raise RuntimeError(
                    "window.__TAURI_INTERNALS__ is missing! Not connected to a real Tauri WebView2 window."
                )
            yield page, ctx, browser, e2e_data_dir, log_file_path
            browser.close()
    finally:
        kill_process_tree(proc.pid)
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        log_fh.close()
