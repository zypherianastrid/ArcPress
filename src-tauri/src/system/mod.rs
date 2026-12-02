use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use ts_rs::TS;

use crate::error::ArchiveError;

pub const ARCHIVE_EXTENSIONS: &[&str] = &[
    "zip", "7z", "rar", "tar", "tgz", "tbz2", "txz", "tzst", "gz", "bz2", "xz", "zst", "lz4",
];

/// Action derived from OS CLI arguments or Windows Explorer context menu launch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum StartupMode {
    OpenBrowse,
    ExtractHere,
    ExtractTo,
    CreateArchive,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct StartupAction {
    pub mode: StartupMode,
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct OsIntegrationStatus {
    pub supported: bool,
    pub explorer_context_menu: bool,
    pub file_associations: bool,
    pub platform: String,
    pub message: String,
}

/// Holds the initial CLI action until the frontend requests/consumes it.
#[derive(Default)]
pub struct StartupActionState(pub Mutex<Option<StartupAction>>);

pub fn is_archive_extension(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".tar.gz")
        || lower.ends_with(".tar.bz2")
        || lower.ends_with(".tar.xz")
        || lower.ends_with(".tar.zst")
    {
        return true;
    }
    Path::new(&lower)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| ARCHIVE_EXTENSIONS.contains(&ext))
}

/// Parses CLI arguments (excluding arg[0] binary path when called from single-instance or skip(1))
/// into a structured `StartupAction`.
pub fn parse_startup_args(raw_args: &[String]) -> Option<StartupAction> {
    let mut mode_override: Option<StartupMode> = None;
    let mut paths = Vec::new();

    for (idx, arg) in raw_args.iter().enumerate() {
        let trimmed = arg.trim();
        if trimmed.is_empty() {
            continue;
        }
        // Heuristic: single-instance forwards argv[0..] including the binary path itself at idx 0.
        if idx == 0 {
            let lower = trimmed.to_ascii_lowercase();
            if lower.ends_with("archivepeak.exe") || lower.ends_with("/archivepeak") || lower.ends_with("\\archivepeak") {
                continue;
            }
        }
        match trimmed {
            "--extract-here" => {
                mode_override = Some(StartupMode::ExtractHere);
                continue;
            }
            "--extract" | "--extract-to" => {
                mode_override = Some(StartupMode::ExtractTo);
                continue;
            }
            "--create" | "--compress" => {
                mode_override = Some(StartupMode::CreateArchive);
                continue;
            }
            other if other.starts_with('-') => {
                // Ignore WebView2 / Tauri internal switches like --inspect, --remote-debugging-port, etc.
                continue;
            }
            path_arg => paths.push(path_arg.to_string()),
        }
    }

    if paths.is_empty() {
        return None;
    }

    let mode = if let Some(explicit) = mode_override {
        explicit
    } else if paths.len() == 1 && is_archive_extension(&paths[0]) {
        StartupMode::OpenBrowse
    } else {
        StartupMode::CreateArchive
    };

    Some(StartupAction { mode, paths })
}

/// Focuses the existing main window when a second instance is launched and forwards any file arguments.
pub fn handle_second_instance(app: &AppHandle, args: Vec<String>, _cwd: String) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    if let Some(action) = parse_startup_args(&args) {
        if let Some(state) = app.try_state::<StartupActionState>() {
            if let Ok(mut guard) = state.0.lock() {
                *guard = Some(action.clone());
            }
        }
        let _ = app.emit("archivepeak://startup-action", action);
    }
}

/// Ensures frameless main window retains snap/maximize capabilities on desktop platforms
/// and captures initial CLI launch arguments.
pub fn configure_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_resizable(true);
        let _ = window.set_maximizable(true);
        let _ = window.set_minimizable(true);
    }

    let cli_args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(action) = parse_startup_args(&cli_args) {
        if let Some(state) = app.try_state::<StartupActionState>() {
            if let Ok(mut guard) = state.0.lock() {
                *guard = Some(action);
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod win_reg {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const FILE_OPEN_KEY: &str = r"HKCU\Software\Classes\*\shell\ArchivePeak.Open";
    const DIR_COMPRESS_KEY: &str = r"HKCU\Software\Classes\Directory\shell\ArchivePeak.Compress";
    const PROGID_KEY: &str = r"HKCU\Software\Classes\ArchivePeak.Archive";

    fn run_reg(args: &[&str]) -> Result<bool, ArchiveError> {
        let output = Command::new("reg.exe")
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(ArchiveError::Io)?;
        Ok(output.status.success())
    }

    fn current_exe_quoted() -> Result<String, ArchiveError> {
        let exe = std::env::current_exe().map_err(ArchiveError::Io)?;
        Ok(format!("\"{}\"", exe.to_string_lossy()))
    }

    pub fn query_status() -> OsIntegrationStatus {
        let explorer_ok = run_reg(&["query", FILE_OPEN_KEY]).unwrap_or(false);
        let assoc_ok = run_reg(&["query", PROGID_KEY]).unwrap_or(false);
        OsIntegrationStatus {
            supported: true,
            explorer_context_menu: explorer_ok,
            file_associations: assoc_ok,
            platform: "windows".to_string(),
            message: "HKCU Windows Registry siap (tanpa hak administrator).".to_string(),
        }
    }

    pub fn set_explorer_context_menu(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
        if enabled {
            let exe = current_exe_quoted()?;
            let open_cmd = format!("{exe} \"%1\"");
            let create_cmd = format!("{exe} --create \"%1\"");
            let icon_val = format!("{exe},0");

            run_reg(&["add", FILE_OPEN_KEY, "/ve", "/d", "Buka di ArchivePeak", "/f"])?;
            run_reg(&["add", FILE_OPEN_KEY, "/v", "Icon", "/d", &icon_val, "/f"])?;
            run_reg(&["add", &format!("{FILE_OPEN_KEY}\\command"), "/ve", "/d", &open_cmd, "/f"])?;

            run_reg(&["add", DIR_COMPRESS_KEY, "/ve", "/d", "Kompres dengan ArchivePeak", "/f"])?;
            run_reg(&["add", DIR_COMPRESS_KEY, "/v", "Icon", "/d", &icon_val, "/f"])?;
            run_reg(&["add", &format!("{DIR_COMPRESS_KEY}\\command"), "/ve", "/d", &create_cmd, "/f"])?;
        } else {
            let _ = run_reg(&["delete", FILE_OPEN_KEY, "/f"]);
            let _ = run_reg(&["delete", DIR_COMPRESS_KEY, "/f"]);
        }
        Ok(query_status())
    }

    pub fn set_file_associations(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
        if enabled {
            let exe = current_exe_quoted()?;
            let open_cmd = format!("{exe} \"%1\"");
            let icon_val = format!("{exe},0");

            run_reg(&["add", PROGID_KEY, "/ve", "/d", "ArchivePeak Archive", "/f"])?;
            run_reg(&["add", &format!("{PROGID_KEY}\\DefaultIcon"), "/ve", "/d", &icon_val, "/f"])?;
            run_reg(&["add", &format!("{PROGID_KEY}\\shell\\open\\command"), "/ve", "/d", &open_cmd, "/f"])?;

            for ext in ARCHIVE_EXTENSIONS {
                let owp_key = format!(r"HKCU\Software\Classes\.{ext}\OpenWithProgids");
                run_reg(&["add", &owp_key, "/v", "ArchivePeak.Archive", "/t", "REG_SZ", "/d", "", "/f"])?;
            }
        } else {
            let _ = run_reg(&["delete", PROGID_KEY, "/f"]);
            for ext in ARCHIVE_EXTENSIONS {
                let owp_key = format!(r"HKCU\Software\Classes\.{ext}\OpenWithProgids");
                let _ = run_reg(&["delete", &owp_key, "/v", "ArchivePeak.Archive", "/f"]);
            }
        }
        Ok(query_status())
    }
}

#[cfg(not(target_os = "windows"))]
mod win_reg {
    use super::*;

    pub fn query_status() -> OsIntegrationStatus {
        OsIntegrationStatus {
            supported: false,
            explorer_context_menu: false,
            file_associations: false,
            platform: std::env::consts::OS.to_string(),
            message: "Integrasi Windows Explorer registry hanya tersedia di Windows.".to_string(),
        }
    }

    pub fn set_explorer_context_menu(_enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
        Ok(query_status())
    }

    pub fn set_file_associations(_enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
        Ok(query_status())
    }
}

pub fn get_os_integration_status() -> OsIntegrationStatus {
    win_reg::query_status()
}

pub fn set_explorer_context_menu(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
    win_reg::set_explorer_context_menu(enabled)
}

pub fn set_file_associations(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
    win_reg::set_file_associations(enabled)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_single_archive_to_open_browse() {
        let args = vec!["D:\\Data\\backup.7z".to_string()];
        let parsed = parse_startup_args(&args).expect("expected action");
        assert_eq!(parsed.mode, StartupMode::OpenBrowse);
        assert_eq!(parsed.paths, vec!["D:\\Data\\backup.7z"]);
    }

    #[test]
    fn parses_second_instance_argv_ignoring_exe_and_flags() {
        let args = vec![
            "C:\\Program Files\\ArchivePeak\\archivepeak.exe".to_string(),
            "--extract-here".to_string(),
            "D:\\Downloads\\bundle.tar.zst".to_string(),
        ];
        let parsed = parse_startup_args(&args).expect("expected action");
        assert_eq!(parsed.mode, StartupMode::ExtractHere);
        assert_eq!(parsed.paths, vec!["D:\\Downloads\\bundle.tar.zst"]);
    }

    #[test]
    fn parses_multiple_non_archive_files_to_create() {
        let args = vec![
            "C:\\Docs\\a.pdf".to_string(),
            "C:\\Docs\\b.xlsx".to_string(),
        ];
        let parsed = parse_startup_args(&args).expect("expected action");
        assert_eq!(parsed.mode, StartupMode::CreateArchive);
        assert_eq!(parsed.paths.len(), 2);
    }

    #[test]
    fn ignores_empty_or_flag_only_args() {
        let args = vec!["--inspect".to_string(), "".to_string()];
        assert!(parse_startup_args(&args).is_none());
    }
}
