use tauri::State;

use crate::error::ArchiveError;
use crate::system::{self, OsIntegrationStatus, StartupAction, StartupActionState};

/// Returns and clears any pending startup CLI action queued at app launch or from a second instance.
#[tauri::command]
pub fn take_startup_action(state: State<'_, StartupActionState>) -> Option<StartupAction> {
    state.0.lock().ok().and_then(|mut guard| guard.take())
}

/// Queries whether Explorer context menu & file associations are currently registered for ArchivePeak.
#[tauri::command]
pub fn get_os_integration_status() -> OsIntegrationStatus {
    system::get_os_integration_status()
}

/// Enables or disables the HKCU Windows Explorer context menu entries without admin elevation.
#[tauri::command]
pub fn set_explorer_context_menu(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
    system::set_explorer_context_menu(enabled)
}

/// Registers or removes HKCU OpenWithProgids file associations for supported archive extensions.
#[tauri::command]
pub fn set_file_associations(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
    system::set_file_associations(enabled)
}
