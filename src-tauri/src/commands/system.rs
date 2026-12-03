use tauri::State;

use crate::error::ArchiveError;
use crate::system::{
    self, LocalDirListing, OsIntegrationStatus, PathMetaInfo, StartupAction, StartupActionState,
};

/// Returns and clears any pending startup CLI action queued at app launch or from a second instance.
#[tauri::command]
pub fn take_startup_action(state: State<'_, StartupActionState>) -> Option<StartupAction> {
    state
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
}

/// [OPTIMASI-06] Runs registry checks off the Tauri IPC thread via spawn_blocking.
#[tauri::command]
pub async fn get_os_integration_status() -> Result<OsIntegrationStatus, ArchiveError> {
    tokio::task::spawn_blocking(system::get_os_integration_status)
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))
}

/// Enables or disables the HKCU Windows Explorer context menu entries without admin elevation.
#[tauri::command]
pub async fn set_explorer_context_menu(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
    tokio::task::spawn_blocking(move || system::set_explorer_context_menu(enabled))
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// Registers or removes HKCU OpenWithProgids file associations for supported archive extensions.
#[tauri::command]
pub async fn set_file_associations(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
    tokio::task::spawn_blocking(move || system::set_file_associations(enabled))
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-NANAZIP] Reveals a file or opens a folder in Windows Explorer / OS file manager.
#[tauri::command]
pub async fn reveal_in_explorer(path: String) -> Result<(), ArchiveError> {
    tokio::task::spawn_blocking(move || system::reveal_in_explorer(&path))
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// [OPTIMASI-NANAZIP] Reads real file/folder sizes and labels for CreateView items.
#[tauri::command]
pub async fn inspect_paths_metadata(paths: Vec<String>) -> Result<Vec<PathMetaInfo>, ArchiveError> {
    tokio::task::spawn_blocking(move || system::inspect_paths_metadata(&paths))
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))
}

/// [OPTIMASI-19] Lists a local OS folder for Dual-Pane File Manager.
#[tauri::command]
pub async fn list_local_directory(dir_path: Option<String>) -> Result<LocalDirListing, ArchiveError> {
    tokio::task::spawn_blocking(move || system::list_local_directory(dir_path.as_deref()))
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))?
}

/// Reads Windows DWM accent color as a `#RRGGBB` string for automatic theming.
#[tauri::command]
pub async fn get_windows_accent_color() -> Result<String, ArchiveError> {
    tokio::task::spawn_blocking(system::get_windows_accent_color)
        .await
        .map_err(|e| ArchiveError::Internal(e.to_string()))
}

/// Reveals and focuses the main window once frontend initialization has sized and rendered it.
#[tauri::command]
pub fn show_main_window(window: tauri::WebviewWindow) -> Result<(), ArchiveError> {
    window.show().map_err(|e| ArchiveError::Internal(e.to_string()))?;
    let _ = window.set_focus();
    Ok(())
}
