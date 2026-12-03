//! [OPTIMASI-18] Windows 11 Modern IExplorerCommand COM Shell Extension for ArchivePeak.
#![cfg(windows)]

use std::ffi::c_void;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

use windows::Win32::Foundation::{
    CLASS_E_CLASSNOTAVAILABLE, E_INVALIDARG, E_NOTIMPL, E_OUTOFMEMORY, E_POINTER, HMODULE,
    MAX_PATH, S_FALSE, S_OK,
};
use windows::Win32::System::Com::{
    CoTaskMemAlloc, IBindCtx, IClassFactory, IClassFactory_Impl,
};
use windows::Win32::System::LibraryLoader::GetModuleFileNameW;
use windows::Win32::System::Threading::{
    CreateProcessW, CREATE_UNICODE_ENVIRONMENT, PROCESS_INFORMATION, STARTUPINFOW,
};
use windows::Win32::UI::Shell::{
    ECF_DEFAULT, ECF_HASSUBCOMMANDS, ECS_ENABLED, ECS_HIDDEN, IEnumExplorerCommand,
    IEnumExplorerCommand_Impl, IExplorerCommand, IExplorerCommand_Impl, IShellItemArray,
    SIGDN_FILESYSPATH,
};
use windows_core::{implement, BOOL, GUID, HRESULT, PCWSTR, PWSTR, Ref};

static DLL_REF_COUNT: AtomicUsize = AtomicUsize::new(0);
static mut THIS_MODULE: HMODULE = HMODULE(std::ptr::null_mut());

/// {7A9A14D9-7E31-4B52-9C01-A2C8E4B70101}
pub const CLSID_ARCHIVEPEAK_EXPLORER_COMMAND: GUID =
    GUID::from_u128(0x7A9A14D9_7E31_4B52_9C01_A2C8E4B70101);

#[derive(Debug, Clone, Copy)]
enum CommandKind {
    Root,
    OpenArchive,
    ExtractHere,
    ExtractSmart,
    ExtractTo,
    Compress,
    CompressZip,
    Compress7z,
    CompressRar,
    CompressTarZst,
    HashFile,
}

impl CommandKind {
    fn title(self) -> &'static str {
        match self {
            Self::Root => "ArchivePeak",
            Self::OpenArchive => "Open archive",
            Self::ExtractHere => "Extract Here",
            Self::ExtractSmart => "Extract Here (Smart / Separate)",
            Self::ExtractTo => "Extract files...",
            Self::Compress => "Add to archive...",
            Self::CompressZip => "Compress to .zip",
            Self::Compress7z => "Compress to .7z",
            Self::CompressRar => "Compress to .rar",
            Self::CompressTarZst => "Compress to .tar.zst",
            Self::HashFile => "CRC SHA / Hash",
        }
    }

    fn cli_flag(self) -> Option<&'static str> {
        match self {
            Self::Root | Self::OpenArchive => None,
            Self::ExtractHere => Some("--extract-here"),
            Self::ExtractSmart => Some("--extract-smart"),
            Self::ExtractTo => Some("--extract"),
            Self::Compress => Some("--create"),
            Self::CompressZip => Some("--compress-zip"),
            Self::Compress7z => Some("--compress-7z"),
            Self::CompressRar => Some("--compress-rar"),
            Self::CompressTarZst => Some("--compress-tar-zst"),
            Self::HashFile => Some("--hash"),
        }
    }

    fn guid(self) -> GUID {
        let base = 0x7A9A14D9_7E31_4B52_9C01_A2C8E4B70100u128;
        let offset = match self {
            Self::Root => 1,
            Self::OpenArchive => 2,
            Self::ExtractSmart => 3,
            Self::ExtractTo => 4,
            Self::Compress => 5,
            Self::HashFile => 6,
            Self::CompressZip => 7,
            Self::Compress7z => 8,
            Self::CompressRar => 9,
            Self::CompressTarZst => 10,
            Self::ExtractHere => 11,
        };
        GUID::from_u128(base + offset)
    }

    fn quick_ext(self) -> Option<&'static str> {
        match self {
            Self::CompressZip => Some("zip"),
            Self::Compress7z => Some("7z"),
            Self::CompressRar => Some("rar"),
            Self::CompressTarZst => Some("tar.zst"),
            _ => None,
        }
    }
}

fn analyze_selection(psiitemarray: Ref<'_, IShellItemArray>) -> Option<(u32, u32, String)> {
    let items = psiitemarray.as_ref()?;
    let count = unsafe { items.GetCount().ok()? };
    if count == 0 {
        return None;
    }
    let mut first_path = String::new();
    let mut archive_count = 0u32;
    let scan_cap = count.min(64);
    for idx in 0..scan_cap {
        let Ok(item) = (unsafe { items.GetItemAt(idx) }) else {
            continue;
        };
        let Ok(name_pwstr) = (unsafe { item.GetDisplayName(SIGDN_FILESYSPATH) }) else {
            continue;
        };
        if name_pwstr.is_null() {
            continue;
        }
        let s = unsafe { name_pwstr.to_string().unwrap_or_default() };
        unsafe {
            windows::Win32::System::Com::CoTaskMemFree(Some(name_pwstr.as_ptr().cast()));
        }
        if idx == 0 {
            first_path = s.clone();
        }
        if !s.is_empty() && is_archive_file_path(&s) {
            archive_count += 1;
        }
    }
    if first_path.is_empty() {
        None
    } else {
        Some((count, archive_count, first_path))
    }
}

fn is_archive_file_path(raw: &str) -> bool {
    let p = std::path::Path::new(raw);
    if p.is_dir() {
        return false;
    }
    let lower = raw.to_ascii_lowercase();
    for compound in [".tar.gz", ".tar.bz2", ".tar.xz", ".tar.zst"] {
        if lower.ends_with(compound) {
            return true;
        }
    }
    let Some(ext) = p.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let eb = ext.as_bytes();
    if (eb.len() == 3 || eb.len() == 4) && eb.iter().all(|b| b.is_ascii_digit()) {
        return true;
    }
    if eb.len() >= 3
        && (eb[0] == b'r' || eb[0] == b'z')
        && eb[1..].iter().all(|b| b.is_ascii_digit())
    {
        return true;
    }
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "zip"
            | "7z"
            | "7zip"
            | "rar"
            | "tar"
            | "tgz"
            | "tbz2"
            | "txz"
            | "tzst"
            | "gz"
            | "bz2"
            | "xz"
            | "zst"
            | "lz4"
            | "asar"
            | "iso"
    )
}

unsafe fn alloc_cotask_pwstr(s: &str) -> windows_core::Result<PWSTR> {
    let mut wide: Vec<u16> = s.encode_utf16().collect();
    wide.push(0);
    let byte_len = wide.len() * std::mem::size_of::<u16>();
    let ptr = CoTaskMemAlloc(byte_len) as *mut u16;
    if ptr.is_null() {
        return Err(E_OUTOFMEMORY.into());
    }
    std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
    Ok(PWSTR(ptr))
}

fn find_sibling_exe() -> Option<PathBuf> {
    let mut buf = vec![0u16; MAX_PATH as usize * 2];
    let len = unsafe { GetModuleFileNameW(Some(THIS_MODULE), &mut buf) } as usize;
    if len == 0 {
        return None;
    }
    let dll_path = PathBuf::from(String::from_utf16_lossy(&buf[..len]));
    let exe_path = dll_path.parent()?.join("archivepeak.exe");
    Some(exe_path)
}

#[implement(IExplorerCommand)]
struct ArchivePeakExplorerCommand {
    kind: CommandKind,
}

impl ArchivePeakExplorerCommand {
    fn new(kind: CommandKind) -> Self {
        DLL_REF_COUNT.fetch_add(1, Ordering::Relaxed);
        Self { kind }
    }
}

impl Drop for ArchivePeakExplorerCommand {
    fn drop(&mut self) {
        DLL_REF_COUNT.fetch_sub(1, Ordering::Relaxed);
    }
}

impl IExplorerCommand_Impl for ArchivePeakExplorerCommand_Impl {
    fn GetTitle(&self, psiitemarray: Ref<'_, IShellItemArray>) -> windows_core::Result<PWSTR> {
        if let Some((count, _archive_count, first_path)) = analyze_selection(psiitemarray) {
            if let Some(ext) = self.kind.quick_ext() {
                if count == 1 {
                    let p = std::path::Path::new(&first_path);
                    let base = if p.is_dir() {
                        p.file_name().and_then(|n| n.to_str())
                    } else {
                        p.file_stem().and_then(|n| n.to_str())
                    };
                    if let Some(stem) = base.filter(|s| !s.is_empty()) {
                        let dynamic_title = format!("Compress to \"{stem}.{ext}\"");
                        return unsafe { alloc_cotask_pwstr(&dynamic_title) };
                    }
                } else {
                    let batch_title = format!("Compress each to .{ext} ({count} items)");
                    return unsafe { alloc_cotask_pwstr(&batch_title) };
                }
            }
            if count > 1 {
                let batch_label = match self.kind {
                    CommandKind::ExtractHere => Some(format!("Batch Extract Here ({count} archives)")),
                    CommandKind::ExtractSmart => {
                        Some(format!("Batch Extract to separate folders ({count})"))
                    }
                    CommandKind::ExtractTo => Some(format!("Batch Extract files... ({count})")),
                    CommandKind::Compress => Some(format!("Add {count} items to archive...")),
                    _ => None,
                };
                if let Some(label) = batch_label {
                    return unsafe { alloc_cotask_pwstr(&label) };
                }
            }
        }
        unsafe { alloc_cotask_pwstr(self.kind.title()) }
    }

    fn GetIcon(&self, _psiitemarray: Ref<'_, IShellItemArray>) -> windows_core::Result<PWSTR> {
        let exe = find_sibling_exe().unwrap_or_else(|| PathBuf::from("archivepeak.exe"));
        let icon = format!("{},0", exe.to_string_lossy());
        unsafe { alloc_cotask_pwstr(&icon) }
    }

    fn GetToolTip(&self, _psiitemarray: Ref<'_, IShellItemArray>) -> windows_core::Result<PWSTR> {
        Err(E_NOTIMPL.into())
    }

    fn GetCanonicalName(&self) -> windows_core::Result<GUID> {
        Ok(self.kind.guid())
    }

    fn GetState(
        &self,
        psiitemarray: Ref<'_, IShellItemArray>,
        _foktobeslow: BOOL,
    ) -> windows_core::Result<u32> {
        match self.kind {
            CommandKind::OpenArchive => {
                let show = matches!(
                    analyze_selection(psiitemarray),
                    Some((1, 1, _))
                );
                return Ok(if show {
                    ECS_ENABLED.0 as u32
                } else {
                    ECS_HIDDEN.0 as u32
                });
            }
            CommandKind::ExtractHere | CommandKind::ExtractSmart | CommandKind::ExtractTo => {
                let show = match analyze_selection(psiitemarray) {
                    Some((count, archive_count, _)) => {
                        count >= 1 && (archive_count == count.min(64) || archive_count >= 1 && count <= 64 && archive_count == count)
                    }
                    None => false,
                };
                return Ok(if show {
                    ECS_ENABLED.0 as u32
                } else {
                    ECS_HIDDEN.0 as u32
                });
            }
            _ => {}
        }
        Ok(ECS_ENABLED.0 as u32)
    }

    fn Invoke(
        &self,
        psiitemarray: Ref<'_, IShellItemArray>,
        _pbc: Ref<'_, IBindCtx>,
    ) -> windows_core::Result<()> {
        let Some(items) = psiitemarray.as_ref() else {
            return Ok(());
        };
        let count = unsafe { items.GetCount()? };
        if count == 0 {
            return Ok(());
        }

        let Some(exe_path) = find_sibling_exe() else {
            return Err(windows::Win32::Foundation::E_FAIL.into());
        };
        let mut cmd_line = format!("\"{}\"", exe_path.to_string_lossy());
        if let Some(flag) = self.kind.cli_flag() {
            cmd_line.push(' ');
            cmd_line.push_str(flag);
        }

        for idx in 0..count {
            let item = unsafe { items.GetItemAt(idx)? };
            let name_pwstr = unsafe { item.GetDisplayName(SIGDN_FILESYSPATH)? };
            if !name_pwstr.is_null() {
                let s = unsafe { name_pwstr.to_string().unwrap_or_default() };
                unsafe {
                    windows::Win32::System::Com::CoTaskMemFree(Some(name_pwstr.as_ptr().cast()));
                }
                if !s.is_empty() {
                    let sanitized = s.replace('"', "");
                    cmd_line.push_str(&format!(" \"{sanitized}\""));
                }
            }
        }

        let mut wide_cmd: Vec<u16> = cmd_line.encode_utf16().collect();
        wide_cmd.push(0);
        let mut si = STARTUPINFOW::default();
        si.cb = std::mem::size_of::<STARTUPINFOW>() as u32;
        let mut pi = PROCESS_INFORMATION::default();

        unsafe {
            CreateProcessW(
                PCWSTR::null(),
                Some(PWSTR(wide_cmd.as_mut_ptr())),
                None,
                None,
                false,
                CREATE_UNICODE_ENVIRONMENT,
                None,
                None,
                &si,
                &mut pi,
            )?;
            let _ = windows::Win32::Foundation::CloseHandle(pi.hProcess);
            let _ = windows::Win32::Foundation::CloseHandle(pi.hThread);
        }
        Ok(())
    }

    fn GetFlags(&self) -> windows_core::Result<u32> {
        let flags = if matches!(self.kind, CommandKind::Root) {
            ECF_HASSUBCOMMANDS.0 as u32
        } else {
            ECF_DEFAULT.0 as u32
        };
        Ok(flags)
    }

    fn EnumSubCommands(&self) -> windows_core::Result<IEnumExplorerCommand> {
        if !matches!(self.kind, CommandKind::Root) {
            return Err(E_NOTIMPL.into());
        }
        Ok(SubCommandEnum::new().into())
    }
}

#[implement(IEnumExplorerCommand)]
struct SubCommandEnum {
    commands: Vec<IExplorerCommand>,
    cursor: AtomicUsize,
}

impl SubCommandEnum {
    fn new() -> Self {
        DLL_REF_COUNT.fetch_add(1, Ordering::Relaxed);
        let kinds = [
            CommandKind::OpenArchive,
            CommandKind::ExtractHere,
            CommandKind::ExtractSmart,
            CommandKind::ExtractTo,
            CommandKind::Compress,
            CommandKind::CompressZip,
            CommandKind::Compress7z,
            CommandKind::CompressRar,
            CommandKind::CompressTarZst,
            CommandKind::HashFile,
        ];
        let commands = kinds
            .into_iter()
            .map(|k| ArchivePeakExplorerCommand::new(k).into())
            .collect();
        Self {
            commands,
            cursor: AtomicUsize::new(0),
        }
    }
}

impl Drop for SubCommandEnum {
    fn drop(&mut self) {
        DLL_REF_COUNT.fetch_sub(1, Ordering::Relaxed);
    }
}

impl IEnumExplorerCommand_Impl for SubCommandEnum_Impl {
    fn Next(
        &self,
        celt: u32,
        pexplorercommand: *mut Option<IExplorerCommand>,
        pceltfetched: *mut u32,
    ) -> HRESULT {
        if pexplorercommand.is_null() {
            return E_POINTER;
        }
        let mut fetched = 0u32;
        while fetched < celt {
            let idx = self.cursor.fetch_add(1, Ordering::Relaxed);
            if let Some(cmd) = self.commands.get(idx) {
                unsafe {
                    pexplorercommand
                        .add(fetched as usize)
                        .write(Some(cmd.clone()));
                }
                fetched += 1;
            } else {
                self.cursor.store(self.commands.len(), Ordering::Relaxed);
                break;
            }
        }
        if !pceltfetched.is_null() {
            unsafe {
                *pceltfetched = fetched;
            }
        }
        if fetched == celt {
            S_OK
        } else {
            S_FALSE
        }
    }

    fn Skip(&self, celt: u32) -> windows_core::Result<()> {
        let cur = self.cursor.load(Ordering::Relaxed);
        let next = (cur + celt as usize).min(self.commands.len());
        self.cursor.store(next, Ordering::Relaxed);
        if next - cur == celt as usize {
            Ok(())
        } else {
            Err(S_FALSE.into())
        }
    }

    fn Reset(&self) -> windows_core::Result<()> {
        self.cursor.store(0, Ordering::Relaxed);
        Ok(())
    }

    fn Clone(&self) -> windows_core::Result<IEnumExplorerCommand> {
        let cloned = SubCommandEnum::new();
        cloned
            .cursor
            .store(self.cursor.load(Ordering::Relaxed), Ordering::Relaxed);
        Ok(cloned.into())
    }
}

#[implement(IClassFactory)]
struct ShellClassFactory;

impl IClassFactory_Impl for ShellClassFactory_Impl {
    fn CreateInstance(
        &self,
        punkouter: Ref<'_, windows_core::IUnknown>,
        riid: *const GUID,
        ppvobject: *mut *mut c_void,
    ) -> windows_core::Result<()> {
        if punkouter.is_some() {
            return Err(windows::Win32::Foundation::CLASS_E_NOAGGREGATION.into());
        }
        if riid.is_null() || ppvobject.is_null() {
            return Err(E_POINTER.into());
        }
        let cmd: IExplorerCommand = ArchivePeakExplorerCommand::new(CommandKind::Root).into();
        unsafe { windows_core::Interface::query(&cmd, riid, ppvobject).ok() }
    }

    fn LockServer(&self, _flock: BOOL) -> windows_core::Result<()> {
        Ok(())
    }
}

#[no_mangle]
pub unsafe extern "system" fn DllMain(
    hmodule: HMODULE,
    reason: u32,
    _reserved: *mut c_void,
) -> BOOL {
    if reason == 1 {
        THIS_MODULE = hmodule;
    }
    BOOL(1)
}

#[no_mangle]
pub unsafe extern "system" fn DllGetClassObject(
    rclsid: *const GUID,
    riid: *const GUID,
    ppv: *mut *mut c_void,
) -> HRESULT {
    if rclsid.is_null() || riid.is_null() || ppv.is_null() {
        return E_INVALIDARG;
    }
    *ppv = std::ptr::null_mut();
    if *rclsid != CLSID_ARCHIVEPEAK_EXPLORER_COMMAND {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IClassFactory = ShellClassFactory.into();
    windows_core::Interface::query(&factory, riid, ppv)
}

#[no_mangle]
pub unsafe extern "system" fn DllCanUnloadNow() -> HRESULT {
    if DLL_REF_COUNT.load(Ordering::Relaxed) == 0 {
        S_OK
    } else {
        S_FALSE
    }
}
