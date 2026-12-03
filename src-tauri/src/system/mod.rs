use std::fs;
use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use ts_rs::TS;
use walkdir::WalkDir;

use crate::error::ArchiveError;

pub const ARCHIVE_EXTENSIONS: &[&str] = &[
    "zip", "7z", "7zip", "rar", "r00", "r01", "tar", "tgz", "tbz2", "txz", "tzst", "gz", "bz2",
    "xz", "zst", "lz4", "asar", "iso", "001",
];

/// Action derived from OS CLI arguments or Windows Explorer context menu launch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum StartupMode {
    OpenBrowse,
    ExtractHere,
    ExtractSmart,
    ExtractTo,
    CreateArchive,
    HashFile,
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
    #[serde(default)]
    pub win11_shell_available: bool,
    pub platform: String,
    pub message: String,
}

/// Real filesystem metadata returned to CreateView so file/folder sizes reflect actual disk usage.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct PathMetaInfo {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    #[ts(type = "number")]
    pub size_bytes: u64,
    pub kind_label: String,
}

/// [OPTIMASI-19] Local filesystem entry for Dual-Pane OS <-> Archive File Manager.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct LocalDirEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    #[ts(type = "number")]
    pub size_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct LocalDirListing {
    pub current_dir: String,
    pub parent_dir: Option<String>,
    pub entries: Vec<LocalDirEntry>,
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
        .is_some_and(|ext| {
            ARCHIVE_EXTENSIONS.contains(&ext)
                || (ext.len() == 3
                    && ext.as_bytes()[0] == b'r'
                    && ext.as_bytes()[1].is_ascii_digit()
                    && ext.as_bytes()[2].is_ascii_digit())
        })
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
        if idx == 0 {
            let lower = trimmed.to_ascii_lowercase();
            if lower.ends_with("archivepeak.exe")
                || lower.ends_with("/archivepeak")
                || lower.ends_with("\\archivepeak")
            {
                continue;
            }
        }
        match trimmed {
            "--extract-here" => {
                mode_override = Some(StartupMode::ExtractHere);
                continue;
            }
            "--extract-smart" => {
                mode_override = Some(StartupMode::ExtractSmart);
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
            "--hash" | "--checksum" => {
                mode_override = Some(StartupMode::HashFile);
                continue;
            }
            other if other.starts_with('-') => {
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

fn apply_window_mode_for_action(app: &AppHandle, action: &StartupAction) {
    if matches!(action.mode, StartupMode::OpenBrowse) {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.set_min_size(Some(tauri::LogicalSize::new(620.0, 440.0)));
            let _ = window.set_size(tauri::LogicalSize::new(780.0, 560.0));
            let _ = window.center();
        }
    }
}

/// Focuses the existing main window when a second instance is launched and forwards any file arguments.
pub fn handle_second_instance(app: &AppHandle, args: Vec<String>, _cwd: String) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    if let Some(action) = parse_startup_args(&args) {
        apply_window_mode_for_action(app, &action);
        if let Some(state) = app.try_state::<StartupActionState>() {
            let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(action.clone());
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
        apply_window_mode_for_action(app, &action);
        if let Some(state) = app.try_state::<StartupActionState>() {
            let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
            *guard = Some(action);
        }
    }
}

/// Computes real filesystem sizes & folder/file labels for CreateView without blocking UI.
pub fn inspect_paths_metadata(paths: &[String]) -> Vec<PathMetaInfo> {
    paths
        .iter()
        .map(|raw| {
            let p = Path::new(raw);
            let name = p
                .file_name()
                .and_then(|n| n.to_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(raw)
                .to_string();

            let Ok(meta) = fs::symlink_metadata(p) else {
                return PathMetaInfo {
                    path: raw.clone(),
                    name,
                    is_dir: false,
                    size_bytes: 0,
                    kind_label: "File".to_string(),
                };
            };

            if meta.is_dir() {
                // Capped directory walk (max 8k entries) so UI remains responsive on huge trees
                let size_bytes: u64 = WalkDir::new(p)
                    .follow_links(false)
                    .max_depth(8)
                    .into_iter()
                    .take(8000)
                    .filter_map(Result::ok)
                    .filter(|e| e.file_type().is_file())
                    .filter_map(|e| e.metadata().ok().map(|m| m.len()))
                    .fold(0u64, u64::saturating_add);
                PathMetaInfo {
                    path: raw.clone(),
                    name,
                    is_dir: true,
                    size_bytes,
                    kind_label: "Folder".to_string(),
                }
            } else {
                let ext = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|s| s.to_ascii_uppercase())
                    .unwrap_or_else(|| "FILE".to_string());
                PathMetaInfo {
                    path: raw.clone(),
                    name,
                    is_dir: false,
                    size_bytes: meta.len(),
                    kind_label: ext,
                }
            }
        })
        .collect()
}

/// [OPTIMASI-19] Lists a local filesystem directory safely for Dual-Pane OS <-> Archive browsing.
pub fn list_local_directory(dir_path: Option<&str>) -> Result<LocalDirListing, ArchiveError> {
    let resolved = match dir_path.map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => std::path::PathBuf::from(raw),
        None => std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|| std::path::PathBuf::from(".")),
    };
    let meta = fs::symlink_metadata(&resolved).map_err(|_| {
        ArchiveError::InvalidPath(format!("Directory does not exist: {}", resolved.display()))
    })?;
    if !meta.is_dir() {
        return Err(ArchiveError::InvalidPath(format!(
            "Not a directory: {}",
            resolved.display()
        )));
    }

    let mut entries = Vec::new();
    for item in fs::read_dir(&resolved)? {
        let Ok(entry) = item else { continue };
        let path = entry.path();
        let Ok(em) = fs::symlink_metadata(&path) else {
            continue;
        };
        let is_dir = em.is_dir();
        let name = entry.file_name().to_string_lossy().into_owned();
        entries.push(LocalDirEntry {
            name,
            path: path.to_string_lossy().into_owned(),
            is_dir,
            size_bytes: if is_dir { 0 } else { em.len() },
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    let parent_dir = resolved
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty());

    Ok(LocalDirListing {
        current_dir: resolved.to_string_lossy().into_owned(),
        parent_dir,
        entries,
    })
}

/// Reveals a file or opens a folder in the OS file manager (NanaZip -sre parity).
pub fn reveal_in_explorer(target_path: &str) -> Result<(), ArchiveError> {
    let p = Path::new(target_path);
    let meta = fs::symlink_metadata(p).map_err(|_| {
        ArchiveError::InvalidPath(format!("Path does not exist: {target_path}"))
    })?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if meta.is_dir() {
            Command::new("explorer.exe")
                .arg(p)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(ArchiveError::Io)?;
        } else {
            Command::new("explorer.exe")
                .arg(format!("/select,{}", p.to_string_lossy()))
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(ArchiveError::Io)?;
        }
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let _ = meta;
        std::process::Command::new("open")
            .args(["-R", target_path])
            .spawn()
            .map_err(ArchiveError::Io)?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let open_target = if meta.is_dir() {
            p.to_path_buf()
        } else {
            p.parent().unwrap_or(p).to_path_buf()
        };
        std::process::Command::new("xdg-open")
            .arg(open_target)
            .spawn()
            .map_err(ArchiveError::Io)?;
        Ok(())
    }
}

#[cfg(target_os = "windows")]
mod win_reg {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const FILE_MENU_KEY: &str = r"HKCU\Software\Classes\*\shell\ArchivePeak";
    const FILE_OPEN_LEGACY_KEY: &str = r"HKCU\Software\Classes\*\shell\ArchivePeak.Open";
    const DIR_MENU_KEY: &str = r"HKCU\Software\Classes\Directory\shell\ArchivePeak";
    const DIR_COMPRESS_LEGACY_KEY: &str = r"HKCU\Software\Classes\Directory\shell\ArchivePeak.Compress";
    const PROGID_KEY: &str = r"HKCU\Software\Classes\ArchivePeak.Archive";
    const COM_CLSID_GUID: &str = "{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}";
    const COM_CLSID_KEY: &str = r"HKCU\Software\Classes\CLSID\{7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}";

    fn find_shell_ext_dll() -> Option<std::path::PathBuf> {
        let exe = std::env::current_exe().ok()?;
        let sibling = exe.parent()?.join("archivepeak_shell.dll");
        if sibling.is_file() {
            return Some(sibling);
        }
        None
    }

    fn run_reg_status(args: &[&str]) -> bool {
        Command::new("reg.exe")
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    // [OPTIMASI-06] Fail explicitly when reg.exe returns non-zero instead of discarding exit status
    fn run_reg_checked(args: &[&str]) -> Result<(), ArchiveError> {
        let output = Command::new("reg.exe")
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(ArchiveError::Io)?;
        if !output.status.success() {
            let msg = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(ArchiveError::Internal(if msg.is_empty() {
                "Registry operation failed".into()
            } else {
                msg
            }));
        }
        Ok(())
    }

    fn current_exe_quoted() -> Result<String, ArchiveError> {
        let exe = std::env::current_exe().map_err(ArchiveError::Io)?;
        Ok(format!("\"{}\"", exe.to_string_lossy()))
    }

    fn add_submenu_verb(
        parent_key: &str,
        verb_id: &str,
        label: &str,
        icon: &str,
        cmd: &str,
    ) -> Result<(), ArchiveError> {
        let key = format!("{parent_key}\\shell\\{verb_id}");
        run_reg_checked(&["add", &key, "/ve", "/d", label, "/f"])?;
        run_reg_checked(&["add", &key, "/v", "Icon", "/d", icon, "/f"])?;
        run_reg_checked(&["add", &format!("{key}\\command"), "/ve", "/d", cmd, "/f"])?;
        Ok(())
    }

    pub fn query_status() -> OsIntegrationStatus {
        let explorer_ok = run_reg_status(&["query", FILE_MENU_KEY])
            || run_reg_status(&["query", FILE_OPEN_LEGACY_KEY]);
        let assoc_ok = run_reg_status(&["query", PROGID_KEY]);
        let com_dll = find_shell_ext_dll().is_some();
        OsIntegrationStatus {
            supported: true,
            explorer_context_menu: explorer_ok,
            file_associations: assoc_ok,
            win11_shell_available: com_dll,
            platform: "windows".to_string(),
            message: if com_dll {
                "HKCU Windows Registry + IExplorerCommand COM DLL ready.".to_string()
            } else {
                "HKCU Windows Registry ready (cascaded menu without Admin/UAC).".to_string()
            },
        }
    }

    pub fn set_explorer_context_menu(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
        // Clean legacy flat keys when toggling
        let _ = run_reg_status(&["delete", FILE_OPEN_LEGACY_KEY, "/f"]);
        let _ = run_reg_status(&["delete", DIR_COMPRESS_LEGACY_KEY, "/f"]);

        if enabled {
            let exe = current_exe_quoted()?;
            let icon_val = format!("{exe},0");

            if let Some(dll_path) = find_shell_ext_dll() {
                // [OPTIMASI-18] Register in-process IExplorerCommand COM handler for Windows 11/Explorer
                let inproc = format!(r"{COM_CLSID_KEY}\InprocServer32");
                run_reg_checked(&["add", COM_CLSID_KEY, "/ve", "/d", "ArchivePeak Shell Command", "/f"])?;
                run_reg_checked(&["add", &inproc, "/ve", "/d", &dll_path.to_string_lossy(), "/f"])?;
                run_reg_checked(&["add", &inproc, "/v", "ThreadingModel", "/d", "Apartment", "/f"])?;
                run_reg_checked(&["add", FILE_MENU_KEY, "/v", "ExplorerCommandHandler", "/d", COM_CLSID_GUID, "/f"])?;
                run_reg_checked(&["add", DIR_MENU_KEY, "/v", "ExplorerCommandHandler", "/d", COM_CLSID_GUID, "/f"])?;
            }

            // [OPTIMASI-NANAZIP] Cascaded "ArchivePeak" submenu on files & folders mirroring NanaZip
            run_reg_checked(&["add", FILE_MENU_KEY, "/v", "MUIVerb", "/d", "ArchivePeak", "/f"])?;
            run_reg_checked(&["add", FILE_MENU_KEY, "/v", "Icon", "/d", &icon_val, "/f"])?;
            run_reg_checked(&["add", FILE_MENU_KEY, "/v", "SubCommands", "/d", "", "/f"])?;
            add_submenu_verb(FILE_MENU_KEY, "01Open", "Open archive", &icon_val, &format!("{exe} \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "02ExtractSmart", "Extract Here (Smart)", &icon_val, &format!("{exe} --extract-smart \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "03ExtractTo", "Extract files...", &icon_val, &format!("{exe} --extract \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "04Compress", "Add to archive...", &icon_val, &format!("{exe} --create \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "05Hash", "CRC SHA / Hash", &icon_val, &format!("{exe} --hash \"%1\""))?;

            run_reg_checked(&["add", DIR_MENU_KEY, "/v", "MUIVerb", "/d", "ArchivePeak", "/f"])?;
            run_reg_checked(&["add", DIR_MENU_KEY, "/v", "Icon", "/d", &icon_val, "/f"])?;
            run_reg_checked(&["add", DIR_MENU_KEY, "/v", "SubCommands", "/d", "", "/f"])?;
            add_submenu_verb(DIR_MENU_KEY, "01Compress", "Add to archive...", &icon_val, &format!("{exe} --create \"%1\""))?;
            add_submenu_verb(DIR_MENU_KEY, "02Hash", "CRC SHA / Hash folder", &icon_val, &format!("{exe} --hash \"%1\""))?;
        } else {
            let _ = run_reg_status(&["delete", FILE_MENU_KEY, "/f"]);
            let _ = run_reg_status(&["delete", DIR_MENU_KEY, "/f"]);
            let _ = run_reg_status(&["delete", COM_CLSID_KEY, "/f"]);
        }
        Ok(query_status())
    }

    pub fn set_file_associations(enabled: bool) -> Result<OsIntegrationStatus, ArchiveError> {
        if enabled {
            let exe = current_exe_quoted()?;
            let open_cmd = format!("{exe} \"%1\"");
            let icon_val = format!("{exe},0");

            run_reg_checked(&["add", PROGID_KEY, "/ve", "/d", "ArchivePeak Archive", "/f"])?;
            run_reg_checked(&["add", &format!("{PROGID_KEY}\\DefaultIcon"), "/ve", "/d", &icon_val, "/f"])?;
            run_reg_checked(&["add", &format!("{PROGID_KEY}\\shell\\open\\command"), "/ve", "/d", &open_cmd, "/f"])?;

            for ext in ARCHIVE_EXTENSIONS {
                let owp_key = format!(r"HKCU\Software\Classes\.{ext}\OpenWithProgids");
                run_reg_checked(&["add", &owp_key, "/v", "ArchivePeak.Archive", "/t", "REG_SZ", "/d", "", "/f"])?;
            }
        } else {
            let _ = run_reg_status(&["delete", PROGID_KEY, "/f"]);
            for ext in ARCHIVE_EXTENSIONS {
                let owp_key = format!(r"HKCU\Software\Classes\.{ext}\OpenWithProgids");
                let _ = run_reg_status(&["delete", &owp_key, "/v", "ArchivePeak.Archive", "/f"]);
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
            win11_shell_available: false,
            platform: std::env::consts::OS.to_string(),
            message: "Windows Explorer registry integration is only available on Windows.".to_string(),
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
            "--extract-smart".to_string(),
            "D:\\Downloads\\bundle.tar.zst".to_string(),
        ];
        let parsed = parse_startup_args(&args).expect("expected action");
        assert_eq!(parsed.mode, StartupMode::ExtractSmart);
        assert_eq!(parsed.paths, vec!["D:\\Downloads\\bundle.tar.zst"]);
    }

    #[test]
    fn parses_hash_and_multiple_files() {
        let hash_args = vec!["--hash".to_string(), "C:\\Docs\\setup.exe".to_string()];
        let parsed_hash = parse_startup_args(&hash_args).expect("hash action");
        assert_eq!(parsed_hash.mode, StartupMode::HashFile);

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
