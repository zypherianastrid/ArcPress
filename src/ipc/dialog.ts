import { open, save } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function pickFilesDialog(options?: {
  multiple?: boolean;
  directory?: boolean;
  title?: string;
  filters?: { name: string; extensions: string[] }[];
}): Promise<string[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  const result = await open({
    multiple: options?.multiple ?? true,
    directory: options?.directory ?? false,
    title: options?.title,
    filters: options?.filters,
  });
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

export async function pickSaveArchiveDialog(defaultPath?: string): Promise<string | null> {
  if (!isTauriRuntime()) {
    return defaultPath ?? null;
  }
  return save({
    defaultPath,
    filters: [
      {
        name: 'ArchivePeak Archives',
        extensions: ['zip', '7z', 'iso', 'tar', 'gz', 'bz2', 'xz', 'zst', 'lz4'],
      },
    ],
  });
}

export async function pickSaveFileDialog(
  defaultPath?: string,
  filters?: { name: string; extensions: string[] }[]
): Promise<string | null> {
  if (!isTauriRuntime()) {
    return defaultPath ?? null;
  }
  return save({ defaultPath, filters });
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function subscribeNativeDragDrop(
  onDropPaths: (paths: string[]) => void,
  onHoverChange?: (hovering: boolean) => void
): Promise<() => void> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  const webview = getCurrentWebview();
  const unlisten = await webview.onDragDropEvent((event) => {
    if (event.payload.type === 'enter' || event.payload.type === 'over') {
      onHoverChange?.(true);
    } else if (event.payload.type === 'leave') {
      onHoverChange?.(false);
    } else if (event.payload.type === 'drop') {
      onHoverChange?.(false);
      if (event.payload.paths.length > 0) {
        onDropPaths(event.payload.paths);
      }
    }
  });
  return unlisten;
}
