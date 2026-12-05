use std::fs;
use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use ts_rs::TS;
use walkdir::WalkDir;

use crate::error::ArchiveError;

pub const ARCHIVE_EXTENSIONS: &[&str] = &[
    "zip", "z01", "z02", "z03", "7z", "7zip", "rar", "r00", "r01", "r02", "tar", "tgz", "tbz2",
    "txz", "tzst", "gz", "bz2", "xz", "zst", "lz4", "asar", "iso", "001", "002", "003",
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
    QuickCompressZip,
    QuickCompress7z,
    QuickCompressRar,
    QuickCompressTarZst,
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

#[derive(Default)]
struct StartupActionBuffer {
    pending: Option<StartupAction>,
    last_mode: Option<StartupMode>,
    last_at: Option<std::time::Instant>,
}

/// Holds pending startup / single-instance CLI actions and coalesces rapid multi-select bursts.
#[derive(Default)]
pub struct StartupActionState(Mutex<StartupActionBuffer>);

impl StartupActionState {
    pub fn push_or_merge(&self, action: StartupAction, now: std::time::Instant) -> StartupAction {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let within_burst = guard
            .last_at
            .is_some_and(|prev| now.duration_since(prev) <= std::time::Duration::from_millis(800));
        if within_burst && guard.last_mode == Some(action.mode) {
            if let Some(existing) = guard.pending.as_mut() {
                for p in &action.paths {
                    if !existing.paths.contains(p) {
                        existing.paths.push(p.clone());
                    }
                }
                let cloned = existing.clone();
                guard.last_at = Some(now);
                return cloned;
            }
        }
        guard.last_mode = Some(action.mode);
        guard.last_at = Some(now);
        guard.pending = Some(action.clone());
        action
    }

    pub fn take(&self) -> Option<StartupAction> {
        let mut guard = self.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.pending.take()
    }
}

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
            let eb = ext.as_bytes();
            let is_rar_vol = eb.len() == 3
                && eb[0] == b'r'
                && eb[1].is_ascii_digit()
                && eb[2].is_ascii_digit();
            let is_zip_vol = (3..=4).contains(&eb.len())
                && eb[0] == b'z'
                && eb[1..].iter().all(|c| c.is_ascii_digit());
            let is_num_vol =
                (3..=4).contains(&eb.len()) && eb.iter().all(|c| c.is_ascii_digit());
            ARCHIVE_EXTENSIONS.contains(&ext) || is_rar_vol || is_zip_vol || is_num_vol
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
            "--compress-zip" => {
                mode_override = Some(StartupMode::QuickCompressZip);
                continue;
            }
            "--compress-7z" => {
                mode_override = Some(StartupMode::QuickCompress7z);
                continue;
            }
            "--compress-rar" => {
                mode_override = Some(StartupMode::QuickCompressRar);
                continue;
            }
            "--compress-tar-zst" => {
                mode_override = Some(StartupMode::QuickCompressTarZst);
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

pub fn is_compact_action(action: &StartupAction) -> bool {
    matches!(
        action.mode,
        StartupMode::OpenBrowse
            | StartupMode::ExtractHere
            | StartupMode::ExtractSmart
            | StartupMode::QuickCompressZip
            | StartupMode::QuickCompress7z
            | StartupMode::QuickCompressRar
            | StartupMode::QuickCompressTarZst
    )
}

pub fn is_compact_cli_launch() -> bool {
    let cli_args: Vec<String> = std::env::args().skip(1).collect();
    parse_startup_args(&cli_args).is_some_and(|action| is_compact_action(&action))
}

fn apply_window_mode_for_action(app: &AppHandle, action: &StartupAction) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    match action.mode {
        StartupMode::OpenBrowse => {
            let _ = window.set_min_size(Some(tauri::LogicalSize::new(620.0, 440.0)));
            let _ = window.set_size(tauri::LogicalSize::new(780.0, 560.0));
            let _ = window.center();
        }
        StartupMode::QuickCompressZip
        | StartupMode::QuickCompress7z
        | StartupMode::QuickCompressRar
        | StartupMode::QuickCompressTarZst => {
            if action.paths.len() > 1 {
                let _ = window.set_min_size(Some(tauri::LogicalSize::new(540.0, 340.0)));
                let _ = window.set_size(tauri::LogicalSize::new(660.0, 460.0));
            } else {
                let _ = window.set_min_size(Some(tauri::LogicalSize::new(500.0, 290.0)));
                let _ = window.set_size(tauri::LogicalSize::new(620.0, 340.0));
            }
            let _ = window.center();
        }
        StartupMode::ExtractHere | StartupMode::ExtractSmart => {
            if action.paths.len() > 1 {
                let _ = window.set_min_size(Some(tauri::LogicalSize::new(540.0, 340.0)));
                let _ = window.set_size(tauri::LogicalSize::new(660.0, 460.0));
            } else {
                let _ = window.set_min_size(Some(tauri::LogicalSize::new(500.0, 290.0)));
                let _ = window.set_size(tauri::LogicalSize::new(620.0, 340.0));
            }
            let _ = window.center();
        }
        _ => {}
    }
}

/// Focuses the existing main window when a second instance is launched and forwards any file arguments.
pub fn handle_second_instance(app: &AppHandle, args: Vec<String>, _cwd: String) {
    if let Some(action) = parse_startup_args(&args) {
        let emitted = if let Some(state) = app.try_state::<StartupActionState>() {
            state.push_or_merge(action, std::time::Instant::now())
        } else {
            action
        };
        apply_window_mode_for_action(app, &emitted);
        let _ = app.emit("archivepeak://startup-action", emitted);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Ensures frameless main window retains snap/maximize capabilities on desktop platforms,
/// captures initial CLI launch arguments before showing, and arms a safety fallback show timer.
pub fn configure_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_resizable(true);
        let _ = window.set_maximizable(true);
        let _ = window.set_minimizable(true);
    }

    let cli_args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(action) = parse_startup_args(&cli_args) {
        let stored = if let Some(state) = app.try_state::<StartupActionState>() {
            state.push_or_merge(action, std::time::Instant::now())
        } else {
            action
        };
        apply_window_mode_for_action(app, &stored);
    }

    let app_clone = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1200));
        if let Some(window) = app_clone.get_webview_window("main") {
            if !window.is_visible().unwrap_or(true) {
                let _ = window.show();
                let _ = window.set_focus();
            }
        }
    });
}

pub fn parse_dwm_abgr_to_hex(abgr: u32) -> String {
    let r = (abgr & 0xFF) as u8;
    let g = ((abgr >> 8) & 0xFF) as u8;
    let b = ((abgr >> 16) & 0xFF) as u8;
    format!("#{r:02X}{g:02X}{b:02X}")
}

pub fn parse_dwm_argb_to_hex(argb: u32) -> String {
    let r = ((argb >> 16) & 0xFF) as u8;
    let g = ((argb >> 8) & 0xFF) as u8;
    let b = (argb & 0xFF) as u8;
    format!("#{r:02X}{g:02X}{b:02X}")
}

pub fn parse_reg_dword_hex(output: &str, value_name: &str) -> Option<u32> {
    for line in output.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 && parts[0].eq_ignore_ascii_case(value_name) {
            if let Some(raw) = parts.last() {
                let hex = raw.trim_start_matches("0x").trim_start_matches("0X");
                if let Ok(val) = u32::from_str_radix(hex, 16) {
                    return Some(val);
                }
            }
        }
    }
    None
}

/// Reads the user's current Windows DWM accent color as a `#RRGGBB` string.
pub fn get_windows_accent_color() -> String {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if let Ok(output) = std::process::Command::new("reg.exe")
            .args(["query", r"HKCU\Software\Microsoft\Windows\DWM"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout);
                if let Some(abgr) = parse_reg_dword_hex(&text, "AccentColor") {
                    return parse_dwm_abgr_to_hex(abgr);
                }
                if let Some(argb) = parse_reg_dword_hex(&text, "ColorizationColor") {
                    return parse_dwm_argb_to_hex(argb);
                }
            }
        }
    }
    "#0067C0".to_string()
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
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        let _ = meta;
        std::process::Command::new("open")
            .args(["-R", target_path])
            .spawn()
            .map_err(ArchiveError::Io)?;
        Ok(())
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
        run_reg_checked(&["add", &key, "/v", "MultiSelectModel", "/d", "Player", "/f"])?;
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
            }
            // Classic HKCU SubCommands collide with ExplorerCommandHandler on the same key in Explorer;
            // keep SubCommands clean while retaining COM_CLSID_KEY registration above.
            let _ = run_reg_status(&["delete", FILE_MENU_KEY, "/v", "ExplorerCommandHandler", "/f"]);
            let _ = run_reg_status(&["delete", DIR_MENU_KEY, "/v", "ExplorerCommandHandler", "/f"]);
            let _ = run_reg_status(&["delete", &format!(r"{FILE_MENU_KEY}\shell\05Hash"), "/f"]);
            let _ = run_reg_status(&["delete", &format!(r"{DIR_MENU_KEY}\shell\02Hash"), "/f"]);

            // [OPTIMASI-NANAZIP] Cascaded "ArchivePeak" submenu on files & folders with MultiSelectModel=Player
            run_reg_checked(&["add", FILE_MENU_KEY, "/v", "MUIVerb", "/d", "ArchivePeak", "/f"])?;
            run_reg_checked(&["add", FILE_MENU_KEY, "/v", "Icon", "/d", &icon_val, "/f"])?;
            run_reg_checked(&["add", FILE_MENU_KEY, "/v", "SubCommands", "/d", "", "/f"])?;
            run_reg_checked(&["add", FILE_MENU_KEY, "/v", "MultiSelectModel", "/d", "Player", "/f"])?;
            add_submenu_verb(FILE_MENU_KEY, "01Open", "Open archive", &icon_val, &format!("{exe} \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "02ExtractHere", "Extract Here", &icon_val, &format!("{exe} --extract-here \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "02ExtractSmart", "Extract Here (Smart / Separate)", &icon_val, &format!("{exe} --extract-smart \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "03ExtractTo", "Extract files...", &icon_val, &format!("{exe} --extract \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "04Compress", "Add to archive...", &icon_val, &format!("{exe} --create \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "05CompressZip", "Compress to .zip", &icon_val, &format!("{exe} --compress-zip \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "06Compress7z", "Compress to .7z", &icon_val, &format!("{exe} --compress-7z \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "07CompressRar", "Compress to .rar", &icon_val, &format!("{exe} --compress-rar \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "08CompressTarZst", "Compress to .tar.zst", &icon_val, &format!("{exe} --compress-tar-zst \"%1\""))?;
            add_submenu_verb(FILE_MENU_KEY, "09Hash", "CRC SHA / Hash", &icon_val, &format!("{exe} --hash \"%1\""))?;

            run_reg_checked(&["add", DIR_MENU_KEY, "/v", "MUIVerb", "/d", "ArchivePeak", "/f"])?;
            run_reg_checked(&["add", DIR_MENU_KEY, "/v", "Icon", "/d", &icon_val, "/f"])?;
            run_reg_checked(&["add", DIR_MENU_KEY, "/v", "SubCommands", "/d", "", "/f"])?;
            run_reg_checked(&["add", DIR_MENU_KEY, "/v", "MultiSelectModel", "/d", "Player", "/f"])?;
            add_submenu_verb(DIR_MENU_KEY, "01Compress", "Add to archive...", &icon_val, &format!("{exe} --create \"%1\""))?;
            add_submenu_verb(DIR_MENU_KEY, "02CompressZip", "Compress to .zip", &icon_val, &format!("{exe} --compress-zip \"%1\""))?;
            add_submenu_verb(DIR_MENU_KEY, "03Compress7z", "Compress to .7z", &icon_val, &format!("{exe} --compress-7z \"%1\""))?;
            add_submenu_verb(DIR_MENU_KEY, "04CompressRar", "Compress to .rar", &icon_val, &format!("{exe} --compress-rar \"%1\""))?;
            add_submenu_verb(DIR_MENU_KEY, "05CompressTarZst", "Compress to .tar.zst", &icon_val, &format!("{exe} --compress-tar-zst \"%1\""))?;
            add_submenu_verb(DIR_MENU_KEY, "06Hash", "CRC SHA / Hash folder", &icon_val, &format!("{exe} --hash \"%1\""))?;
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

    #[test]
    fn parses_dwm_abgr_accent_color_to_hex() {
        assert_eq!(parse_dwm_abgr_to_hex(0xff997554), "#547599");
        assert_eq!(parse_dwm_argb_to_hex(0x00547599), "#547599");
        let reg_out = "\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\DWM\r\n    AccentColor    REG_DWORD    0xff997554\r\n";
        assert_eq!(parse_reg_dword_hex(reg_out, "AccentColor"), Some(0xff997554));
    }

    #[test]
    fn parses_quick_compress_cli_flags() {
        let zip_action = parse_startup_args(&["--compress-zip".into(), "C:\\Work\\Proj".into()]).unwrap();
        assert_eq!(zip_action.mode, StartupMode::QuickCompressZip);
        assert_eq!(zip_action.paths, vec!["C:\\Work\\Proj"]);

        let sevenz_action = parse_startup_args(&["--compress-7z".into(), "C:\\Work\\Proj".into()]).unwrap();
        assert_eq!(sevenz_action.mode, StartupMode::QuickCompress7z);

        let rar_action = parse_startup_args(&["--compress-rar".into(), "C:\\Work\\Proj".into()]).unwrap();
        assert_eq!(rar_action.mode, StartupMode::QuickCompressRar);

        let tzst_action = parse_startup_args(&["--compress-tar-zst".into(), "C:\\Work\\Proj".into()]).unwrap();
        assert_eq!(tzst_action.mode, StartupMode::QuickCompressTarZst);
    }

    #[test]
    fn recognizes_split_part_archive_extensions() {
        assert!(is_archive_extension("D:\\dl\\pack.z01"));
        assert!(is_archive_extension("D:\\dl\\pack.z12"));
        assert!(is_archive_extension("D:\\dl\\pack.002"));
        assert!(is_archive_extension("D:\\dl\\pack.0010"));
        assert!(is_archive_extension("D:\\dl\\pack.r05"));
        assert!(!is_archive_extension("D:\\dl\\notes.txt"));
    }

    #[test]
    fn coalesces_rapid_second_instance_batch_paths_and_compact_mode() {
        let buf = StartupActionState::default();
        let t0 = std::time::Instant::now();
        let first = StartupAction {
            mode: StartupMode::QuickCompressZip,
            paths: vec!["D:\\A".into()],
        };
        let second = StartupAction {
            mode: StartupMode::QuickCompressZip,
            paths: vec!["D:\\B".into(), "D:\\A".into()],
        };
        let third_diff = StartupAction {
            mode: StartupMode::ExtractSmart,
            paths: vec!["D:\\c.zip".into(), "D:\\d.7z".into()],
        };

        let merged1 = buf.push_or_merge(first, t0);
        assert_eq!(merged1.paths, vec!["D:\\A"]);

        let merged2 = buf.push_or_merge(second, t0 + std::time::Duration::from_millis(80));
        assert_eq!(merged2.paths, vec!["D:\\A", "D:\\B"]);

        // Switching mode replaces cleanly
        let replaced = buf.push_or_merge(third_diff.clone(), t0 + std::time::Duration::from_millis(90));
        assert_eq!(replaced.mode, StartupMode::ExtractSmart);
        assert_eq!(replaced.paths, vec!["D:\\c.zip", "D:\\d.7z"]);
        assert!(is_compact_action(&third_diff));
    }

    #[test]
    fn compact_action_includes_single_file_extract_here_and_smart() {
        let single_here = StartupAction {
            mode: StartupMode::ExtractHere,
            paths: vec!["D:\\single.zip".into()],
        };
        let single_smart = StartupAction {
            mode: StartupMode::ExtractSmart,
            paths: vec!["D:\\single.7z".into()],
        };
        let single_compress = StartupAction {
            mode: StartupMode::QuickCompressZip,
            paths: vec!["D:\\single.rar".into()],
        };
        assert!(is_compact_action(&single_here));
        assert!(is_compact_action(&single_smart));
        assert!(is_compact_action(&single_compress));
    }
}
