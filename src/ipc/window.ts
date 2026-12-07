import { invoke } from '@tauri-apps/api/core';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { AppRuntimeMeta } from '@/stores/useAppStore';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function fetchAppMeta(): Promise<AppRuntimeMeta> {
  if (!isTauriRuntime()) {
    return {
      version: '1.5.0',
      platform: 'windows',
      arch: 'x86_64',
      threads: typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 8,
    };
  }
  return invoke<AppRuntimeMeta>('get_app_meta');
}

export async function minimizeAppWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().minimize();
}

export async function toggleMaximizeAppWindow(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  const win = getCurrentWindow();
  await win.toggleMaximize();
  return win.isMaximized();
}

export async function showMainWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>('show_main_window');
  } catch {
    try {
      await getCurrentWindow().show();
    } catch {
      // Ignore if window already shown or unavailable
    }
  }
}

export async function closeAppWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().close();
}

export async function enterMiniWindowMode(
  variant: 'browse' | 'task' | 'batch' = 'browse'
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const win = getCurrentWindow();
    if (variant === 'task') {
      await win.setMinSize(new LogicalSize(500, 290));
      await win.setSize(new LogicalSize(620, 340));
    } else if (variant === 'batch') {
      await win.setMinSize(new LogicalSize(540, 340));
      await win.setSize(new LogicalSize(660, 460));
    } else {
      await win.setMinSize(new LogicalSize(620, 440));
      await win.setSize(new LogicalSize(780, 560));
    }
    await win.center();
  } catch {
    // Ignore capability or resize errors gracefully
  }
}

export async function exitMiniWindowMode(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const win = getCurrentWindow();
    await win.setMinSize(new LogicalSize(960, 640));
    await win.setSize(new LogicalSize(1280, 800));
    await win.center();
  } catch {
    // Ignore capability or resize errors gracefully
  }
}

export async function getIsWindowMaximized(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return getCurrentWindow().isMaximized();
}

export async function subscribeWindowResize(onChange: (maximized: boolean) => void): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const win = getCurrentWindow();
  const unlisten = await win.onResized(async () => {
    const maximized = await win.isMaximized();
    onChange(maximized);
  });
  return unlisten;
}
