import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { LocalDirEntry } from '@/ipc/bindings/LocalDirEntry';
import type { LocalDirListing } from '@/ipc/bindings/LocalDirListing';
import type { OsIntegrationStatus } from '@/ipc/bindings/OsIntegrationStatus';
import type { PathMetaInfo } from '@/ipc/bindings/PathMetaInfo';
import type { StartupAction } from '@/ipc/bindings/StartupAction';
import { isTauriRuntime } from '@/utils/env';

export type { LocalDirEntry, LocalDirListing, OsIntegrationStatus, PathMetaInfo, StartupAction };

export async function takeStartupAction(): Promise<StartupAction | null> {
  if (!isTauriRuntime()) return null;
  return invoke<StartupAction | null>('take_startup_action');
}

export async function subscribeSecondInstanceAction(
  onAction: (action: StartupAction) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<StartupAction>('archivepeak://startup-action', (event) => {
    onAction(event.payload);
  });
}

export async function getOsIntegrationStatus(): Promise<OsIntegrationStatus> {
  if (!isTauriRuntime()) {
    return {
      supported: true,
      explorerContextMenu: false,
      fileAssociations: false,
      win11ShellAvailable: true,
      platform: 'windows',
      message: 'HKCU Windows Registry simulation active in browser preview.',
    };
  }
  return invoke<OsIntegrationStatus>('get_os_integration_status');
}

export async function setExplorerContextMenu(enabled: boolean): Promise<OsIntegrationStatus> {
  if (!isTauriRuntime()) {
    return {
      supported: true,
      explorerContextMenu: enabled,
      fileAssociations: false,
      win11ShellAvailable: true,
      platform: 'windows',
      message: enabled
        ? 'Explorer context menu enabled.'
        : 'Explorer context menu disabled.',
    };
  }
  return invoke<OsIntegrationStatus>('set_explorer_context_menu', { enabled });
}

export async function setFileAssociations(enabled: boolean): Promise<OsIntegrationStatus> {
  if (!isTauriRuntime()) {
    return {
      supported: true,
      explorerContextMenu: false,
      fileAssociations: enabled,
      win11ShellAvailable: true,
      platform: 'windows',
      message: enabled ? 'Archive file associations enabled.' : 'Archive file associations removed.',
    };
  }
  return invoke<OsIntegrationStatus>('set_file_associations', { enabled });
}

/// [OPTIMASI-NANAZIP] Opens OS Explorer selecting the file or opening the folder.
export async function revealInExplorer(path: string): Promise<void> {
  if (!isTauriRuntime() || !path.trim()) return;
  return invoke<void>('reveal_in_explorer', { path });
}

/// [OPTIMASI-NANAZIP] Queries real byte sizes & folder metadata for picked/dropped files.
export async function inspectPathsMetadata(paths: string[]): Promise<PathMetaInfo[]> {
  if (!isTauriRuntime() || paths.length === 0) return [];
  return invoke<PathMetaInfo[]>('inspect_paths_metadata', { paths });
}

export async function getWindowsAccentColor(): Promise<string> {
  if (!isTauriRuntime()) return '#2A6F97';
  try {
    return await invoke<string>('get_windows_accent_color');
  } catch {
    return '#2A6F97';
  }
}

export async function listLocalDirectory(dirPath?: string): Promise<LocalDirListing> {
  if (!isTauriRuntime()) {
    const cur = dirPath?.trim() || 'D:\\Workspace';
    return {
      currentDir: cur,
      parentDir: cur === 'D:\\' ? null : 'D:\\',
      entries: [
        { name: 'Dokumen', path: `${cur}\\Dokumen`, isDir: true, sizeBytes: 0 },
        { name: 'catatan-penting.txt', path: `${cur}\\catatan-penting.txt`, isDir: false, sizeBytes: 2480 },
        { name: 'spesifikasi-v2.json', path: `${cur}\\spesifikasi-v2.json`, isDir: false, sizeBytes: 8192 },
      ],
    };
  }
  return invoke<LocalDirListing>('list_local_directory', { dirPath: dirPath ?? null });
}
