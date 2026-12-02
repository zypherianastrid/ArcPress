import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { OsIntegrationStatus } from '@/ipc/bindings/OsIntegrationStatus';
import type { StartupAction } from '@/ipc/bindings/StartupAction';

export type { OsIntegrationStatus, StartupAction };

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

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
      platform: 'windows',
      message: 'Simulasi integrasi Windows Registry HKCU aktif pada pratinjau browser.',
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
      platform: 'windows',
      message: enabled ? 'Menu klik kanan Explorer diaktifkan.' : 'Menu klik kanan Explorer dinonaktifkan.',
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
      platform: 'windows',
      message: enabled ? 'Asosiasi file arsip diaktifkan.' : 'Asosiasi file arsip dihapus.',
    };
  }
  return invoke<OsIntegrationStatus>('set_file_associations', { enabled });
}
