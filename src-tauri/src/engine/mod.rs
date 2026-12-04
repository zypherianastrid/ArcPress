pub mod asar_engine;
pub mod gpu;
pub mod io_helpers;
pub mod iso_engine;
pub mod perf;
pub mod rar_engine;
pub mod sevenz_engine;
pub mod single_engine;
pub mod split_volume;
pub mod tar_engine;
pub mod tools;
pub mod zip_engine;

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{SecretString, SecurityLimits};

pub use io_helpers::ConflictPolicy;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum ArchiveFormatKind {
    SevenZ,
    Zip,
    Rar,
    Tar,
    TarGz,
    TarBz2,
    TarXz,
    TarZst,
    Gz,
    Bz2,
    Xz,
    Zst,
    Lz4,
    Asar,
    Iso,
}

impl ArchiveFormatKind {
    /// Infers the archive format from file extension (case-insensitive), including `.001` split parts.
    pub fn from_path(path: &Path) -> Result<Self, ArchiveError> {
        let stripped = split_volume::strip_split_suffix(path);
        let lower = stripped
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_lowercase();

        if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
            Ok(Self::TarGz)
        } else if lower.ends_with(".tar.bz2") || lower.ends_with(".tbz2") {
            Ok(Self::TarBz2)
        } else if lower.ends_with(".tar.xz") || lower.ends_with(".txz") {
            Ok(Self::TarXz)
        } else if lower.ends_with(".tar.zst") || lower.ends_with(".tzst") {
            Ok(Self::TarZst)
        } else if lower.ends_with(".7z") || lower.ends_with(".7zip") {
            Ok(Self::SevenZ)
        } else if lower.ends_with(".zip") {
            Ok(Self::Zip)
        } else if lower.ends_with(".rar") || is_legacy_rar_volume_ext(&lower) {
            Ok(Self::Rar)
        } else if lower.ends_with(".tar") {
            Ok(Self::Tar)
        } else if lower.ends_with(".gz") {
            Ok(Self::Gz)
        } else if lower.ends_with(".bz2") {
            Ok(Self::Bz2)
        } else if lower.ends_with(".xz") {
            Ok(Self::Xz)
        } else if lower.ends_with(".zst") {
            Ok(Self::Zst)
        } else if lower.ends_with(".lz4") {
            Ok(Self::Lz4)
        } else if lower.ends_with(".asar") {
            Ok(Self::Asar)
        } else if lower.ends_with(".iso") {
            Ok(Self::Iso)
        } else if let Some(kind) = detect_format_by_magic_bytes(path) {
            Ok(kind)
        } else {
            Err(ArchiveError::UnsupportedFormat(lower))
        }
    }

    pub fn default_extension(self) -> &'static str {
        match self {
            Self::SevenZ => "7z",
            Self::Zip => "zip",
            Self::Rar => "rar",
            Self::Tar => "tar",
            Self::TarGz => "tar.gz",
            Self::TarBz2 => "tar.bz2",
            Self::TarXz => "tar.xz",
            Self::TarZst => "tar.zst",
            Self::Gz => "gz",
            Self::Bz2 => "bz2",
            Self::Xz => "xz",
            Self::Zst => "zst",
            Self::Lz4 => "lz4",
            Self::Asar => "asar",
            Self::Iso => "iso",
        }
    }
}

/// Inspects header magic bytes (resolving `.001` first volume when split) for extensionless archives.
fn detect_format_by_magic_bytes(path: &Path) -> Option<ArchiveFormatKind> {
    use std::io::Read;

    let probe_path = if split_volume::is_numeric_split_path(path) {
        split_volume::discover_volume_parts(path)
            .ok()
            .and_then(|parts| parts.into_iter().next())
            .unwrap_or_else(|| path.to_path_buf())
    } else {
        path.to_path_buf()
    };

    let mut file = std::fs::File::open(&probe_path).ok()?;
    let mut header = [0u8; 512];
    let n = file.read(&mut header).ok()?;
    let h = &header[..n];

    if h.starts_with(&[0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C]) {
        return Some(ArchiveFormatKind::SevenZ);
    }
    if h.starts_with(b"PK\x03\x04") || h.starts_with(b"PK\x05\x06") || h.starts_with(b"PK\x07\x08") {
        return Some(ArchiveFormatKind::Zip);
    }
    if h.starts_with(&[0x52, 0x61, 0x72, 0x21, 0x1A, 0x07]) {
        return Some(ArchiveFormatKind::Rar);
    }
    if h.starts_with(&[0xFD, 0x37, 0x7A, 0x58, 0x5A, 0x00]) {
        return Some(ArchiveFormatKind::Xz);
    }
    if h.starts_with(&[0x28, 0xB5, 0x2F, 0xFD]) {
        return Some(ArchiveFormatKind::Zst);
    }
    if h.starts_with(&[0x42, 0x5A, 0x68]) {
        return Some(ArchiveFormatKind::Bz2);
    }
    if h.starts_with(&[0x1F, 0x8B, 0x08]) {
        return Some(ArchiveFormatKind::Gz);
    }
    if h.starts_with(&[0x04, 0x22, 0x4D, 0x18]) {
        return Some(ArchiveFormatKind::Lz4);
    }
    if h.len() >= 262 && &h[257..262] == b"ustar" {
        return Some(ArchiveFormatKind::Tar);
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum CompressionMethod {
    Auto,
    Store,
    Deflate,
    Bzip2,
    Zstd,
    Lzma,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct ArchiveEntryInfo {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    #[ts(type = "number")]
    pub size: u64,
    #[ts(type = "number")]
    pub compressed_size: u64,
    pub ratio_percent: f64,
    #[ts(type = "number | null")]
    pub modified_timestamp: Option<i64>,
    pub crc32: Option<u32>,
    pub encrypted: bool,
    pub method: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct CreateArchiveOptions {
    pub sources: Vec<String>,
    pub output_path: String,
    pub format: ArchiveFormatKind,
    pub level: u32,
    pub method: CompressionMethod,
    pub threads: u32,
    pub include_patterns: Vec<String>,
    pub exclude_patterns: Vec<String>,
    pub ignore_hidden: bool,
    pub delete_source_after: bool,
    pub password: Option<String>,
    pub encrypt_filenames: bool,
    pub solid_archive: bool,
    pub dictionary_size_mb: u32,
    #[ts(type = "number")]
    pub split_volume_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct ExtractArchiveOptions {
    pub archive_path: String,
    pub output_dir: String,
    pub selected_entries: Option<Vec<String>>,
    pub conflict_policy: ConflictPolicy,
    pub preserve_timestamps: bool,
    pub limits: SecurityLimits,
    pub password: Option<String>,
    // [OPTIMASI-NANAZIP] Smart Extract (-sps), Eliminate Dup Root Folder, Mark-of-the-Web Zone.Identifier propagation
    #[serde(default)]
    pub smart_extract: bool,
    #[serde(default)]
    pub eliminate_dup_root: bool,
    #[serde(default = "default_true")]
    pub preserve_zone_id: bool,
}

fn default_true() -> bool {
    true
}

impl Default for ExtractArchiveOptions {
    fn default() -> Self {
        Self {
            archive_path: String::new(),
            output_dir: String::new(),
            selected_entries: None,
            conflict_policy: ConflictPolicy::Rename,
            preserve_timestamps: true,
            limits: SecurityLimits::default(),
            password: None,
            smart_extract: false,
            eliminate_dup_root: false,
            preserve_zone_id: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct CreateResult {
    pub output_path: String,
    pub entries_written: usize,
    #[ts(type = "number")]
    pub input_bytes: u64,
    #[ts(type = "number")]
    pub output_bytes: u64,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct ExtractResult {
    pub output_dir: String,
    pub entries_extracted: usize,
    #[ts(type = "number")]
    pub bytes_written: u64,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct TestResult {
    pub archive_path: String,
    pub entries_tested: usize,
    pub ok: bool,
    #[ts(type = "number")]
    pub total_uncompressed: u64,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct EstimateResult {
    pub file_count: usize,
    #[ts(type = "number")]
    pub input_bytes: u64,
    #[ts(type = "number")]
    pub estimated_output_bytes: u64,
    pub estimated_savings_percent: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum PreviewKind {
    Text,
    Json,
    Image,
    BinaryTooLarge,
    BinaryUnsupported,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct EntryPreview {
    pub path: String,
    pub kind: PreviewKind,
    pub mime_type: String,
    pub text_content: Option<String>,
    pub base64_data: Option<String>,
    pub truncated: bool,
}

/// Core format abstraction so new archive formats (e.g. 7z, RAR in Stage 6) plug in uniformly.
pub trait ArchiveFormat: Send + Sync {
    fn kind(&self) -> ArchiveFormatKind;
    fn list(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        password: Option<&SecretString>,
    ) -> Result<Vec<ArchiveEntryInfo>, ArchiveError>;
    fn create(
        &self,
        opts: &CreateArchiveOptions,
        ctx: &JobContext,
    ) -> Result<CreateResult, ArchiveError>;
    fn extract(
        &self,
        opts: &ExtractArchiveOptions,
        ctx: &JobContext,
    ) -> Result<ExtractResult, ArchiveError>;
    fn test_integrity(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        ctx: &JobContext,
        password: Option<&SecretString>,
    ) -> Result<TestResult, ArchiveError>;

    fn preview_entry(
        &self,
        _archive_path: &Path,
        _entry_path: &str,
        _limits: &SecurityLimits,
        _password: Option<&SecretString>,
    ) -> Result<EntryPreview, ArchiveError> {
        Err(ArchiveError::UnsupportedFormat(format!(
            "Preview not supported for {:?}",
            self.kind()
        )))
    }

    fn add_entries(
        &self,
        _archive_path: &Path,
        _sources: &[String],
        _password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        Err(ArchiveError::UnsupportedFormat(format!(
            "Editing is supported for ZIP/7z only (not {:?})",
            self.kind()
        )))
    }

    fn rename_entry(
        &self,
        _archive_path: &Path,
        _old_path: &str,
        _new_path: &str,
        _password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        Err(ArchiveError::UnsupportedFormat(format!(
            "Editing is supported for ZIP/7z only (not {:?})",
            self.kind()
        )))
    }

    fn delete_entries(
        &self,
        _archive_path: &Path,
        _entry_paths: &[String],
        _password: Option<&SecretString>,
    ) -> Result<(), ArchiveError> {
        Err(ArchiveError::UnsupportedFormat(format!(
            "Editing is supported for ZIP/7z only (not {:?})",
            self.kind()
        )))
    }
}

pub fn engine_for_format(kind: ArchiveFormatKind) -> Box<dyn ArchiveFormat> {
    match kind {
        ArchiveFormatKind::SevenZ => Box::new(sevenz_engine::SevenzEngine),
        ArchiveFormatKind::Zip => Box::new(zip_engine::ZipEngine),
        ArchiveFormatKind::Rar => Box::new(rar_engine::RarEngine),
        ArchiveFormatKind::Tar
        | ArchiveFormatKind::TarGz
        | ArchiveFormatKind::TarBz2
        | ArchiveFormatKind::TarXz
        | ArchiveFormatKind::TarZst => Box::new(tar_engine::TarEngine::new(kind)),
        ArchiveFormatKind::Gz
        | ArchiveFormatKind::Bz2
        | ArchiveFormatKind::Xz
        | ArchiveFormatKind::Zst
        | ArchiveFormatKind::Lz4 => Box::new(single_engine::SingleStreamEngine::new(kind)),
        ArchiveFormatKind::Asar => Box::new(asar_engine::AsarEngine),
        ArchiveFormatKind::Iso => Box::new(iso_engine::IsoEngine),
    }
}

/// Samples input sources using Zstd/Deflate heuristic to estimate compressed output size.
pub fn estimate_archive_size(
    sources: &[String],
    format: ArchiveFormatKind,
    level: u32,
    include_patterns: &[String],
    exclude_patterns: &[String],
    ignore_hidden: bool,
) -> Result<EstimateResult, ArchiveError> {
    use std::io::{Read, Write};

    let (items, total_input) = io_helpers::collect_source_files(
        sources,
        include_patterns,
        exclude_patterns,
        ignore_hidden,
    )?;

    let file_items: Vec<_> = items.iter().filter(|i| !i.is_dir).collect();
    let file_count = file_items.len();
    if total_input == 0 {
        return Ok(EstimateResult {
            file_count,
            input_bytes: 0,
            estimated_output_bytes: 0,
            estimated_savings_percent: 0.0,
        });
    }

    if matches!(format, ArchiveFormatKind::Tar | ArchiveFormatKind::Iso) || level == 0 {
        let extra = if matches!(format, ArchiveFormatKind::Iso) {
            64 * 1024
        } else {
            0
        };
        return Ok(EstimateResult {
            file_count,
            input_bytes: total_input,
            estimated_output_bytes: total_input.saturating_add(extra),
            estimated_savings_percent: 0.0,
        });
    }

    // Sample up to 512 KiB across collected files (reading headers in parallel with rayon)
    use rayon::prelude::*;
    let sample_cap = 512 * 1024usize;
    let per_file_cap = (sample_cap / file_items.len().max(1)).clamp(4096, 65536);
    // [OPTIMASI-07] Buffered file read during size sampling
    let chunks: Vec<Vec<u8>> = file_items
        .par_iter()
        .take(32)
        .filter_map(|item| {
            let f = std::fs::File::open(&item.abs_path).ok()?;
            let mut reader = std::io::BufReader::new(f);
            let mut local = Vec::with_capacity(per_file_cap);
            let _ = std::io::Read::by_ref(&mut reader)
                .take(per_file_cap as u64)
                .read_to_end(&mut local);
            Some(local)
        })
        .collect();
    let mut sample_buf = Vec::with_capacity(sample_cap);
    for chunk in chunks {
        if sample_buf.len() >= sample_cap {
            break;
        }
        let remain = sample_cap - sample_buf.len();
        sample_buf.extend_from_slice(&chunk[..chunk.len().min(remain)]);
    }

    if sample_buf.is_empty() {
        return Ok(EstimateResult {
            file_count,
            input_bytes: total_input,
            estimated_output_bytes: total_input,
            estimated_savings_percent: 0.0,
        });
    }

    let mut compressed = Vec::new();
    let zstd_lvl = ((level.clamp(1, 9) as i32) * 2).clamp(1, 19);
    {
        let mut enc = zstd::stream::write::Encoder::new(&mut compressed, zstd_lvl)?;
        enc.write_all(&sample_buf)?;
        enc.finish()?;
    }

    let ratio = compressed.len() as f64 / sample_buf.len() as f64;
    let estimated = ((total_input as f64) * ratio).round() as u64;
    let savings = if total_input > 0 {
        ((1.0 - (estimated as f64 / total_input as f64)) * 100.0).clamp(0.0, 99.9)
    } else {
        0.0
    };

    Ok(EstimateResult {
        file_count,
        input_bytes: total_input,
        estimated_output_bytes: estimated,
        estimated_savings_percent: (savings * 10.0).round() / 10.0,
    })
}

pub(crate) fn path_to_forward_slash(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

pub(crate) fn matches_selected(selected: &Option<Vec<String>>, entry_path: &str) -> bool {
    let Some(list) = selected else {
        return true;
    };
    let clean = entry_path.trim_end_matches('/');
    list.iter().any(|sel| {
        let s = sel.trim_end_matches('/');
        clean == s || clean.starts_with(&format!("{s}/"))
    })
}

pub(crate) fn is_legacy_rar_volume_ext(lower_name: &str) -> bool {
    if let Some(dot) = lower_name.rfind('.') {
        let ext = &lower_name[dot + 1..];
        let b = ext.as_bytes();
        return b.len() == 3 && b[0] == b'r' && b[1].is_ascii_digit() && b[2].is_ascii_digit();
    }
    false
}

pub(crate) fn strip_rar_part_suffix(stem: &str) -> &str {
    let lower = stem.to_ascii_lowercase();
    if let Some(idx) = lower.rfind(".part") {
        let digits = &lower[idx + 5..];
        if !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) && idx > 0 {
            return &stem[..idx];
        }
    }
    stem
}

pub(crate) fn ymdhms_to_unix(y: i64, m: i64, d: i64, hh: i64, mm: i64, ss: i64) -> Option<i64> {
    if !(1980..=2107).contains(&y) || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let y_adj = y - if m <= 2 { 1 } else { 0 };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = y_adj - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86_400 + hh.clamp(0, 23) * 3_600 + mm.clamp(0, 59) * 60 + ss.clamp(0, 59))
}

/// Converts packed 32-bit MS-DOS datetime (used by RAR/ZIP) to Unix timestamp seconds.
pub(crate) fn dos_packed_datetime_to_unix(dos: u32) -> Option<i64> {
    if dos == 0 {
        return None;
    }
    let sec = ((dos & 0x1F) * 2) as i64;
    let min = ((dos >> 5) & 0x3F) as i64;
    let hour = ((dos >> 11) & 0x1F) as i64;
    let day = ((dos >> 16) & 0x1F) as i64;
    let month = ((dos >> 21) & 0x0F) as i64;
    let year = (((dos >> 25) & 0x7F) + 1980) as i64;
    ymdhms_to_unix(year, month, day, hour, min, sec)
}

pub(crate) fn apply_mtime_to_file(file: &std::fs::File, unix_secs: Option<i64>) {
    if let Some(secs) = unix_secs {
        if secs >= 0 {
            let st = std::time::UNIX_EPOCH + std::time::Duration::from_secs(secs as u64);
            let _ = file.set_modified(st);
        }
    }
}

pub(crate) fn apply_mtime(path: &Path, unix_secs: Option<i64>) {
    if let Some(secs) = unix_secs {
        if secs >= 0 {
            if let Ok(file) = std::fs::File::options().write(true).open(path) {
                apply_mtime_to_file(&file, Some(secs));
            }
        }
    }
}

pub(crate) fn remove_sources_if_requested(sources: &[String], delete_after: bool) {
    if !delete_after {
        return;
    }
    for s in sources {
        let p = PathBuf::from(s);
        // [OPTIMASI-01] Check symlink_metadata so we never recursively delete through a symlink
        let Ok(meta) = std::fs::symlink_metadata(&p) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            let _ = std::fs::remove_dir_all(&p);
        } else if meta.is_file() {
            let _ = std::fs::remove_file(&p);
        }
    }
}

/// [OPTIMASI-07] Shared image extension check across all archive engines.
pub(crate) fn is_image_extension(lower_path: &str) -> bool {
    [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp"]
        .iter()
        .any(|ext| lower_path.ends_with(ext))
}

/// [OPTIMASI-NANAZIP] Reads NTFS :Zone.Identifier ADS (Mark-of-the-Web) from an archive on Windows.
#[cfg(target_os = "windows")]
pub(crate) fn read_archive_zone_id(archive_path: &Path) -> Option<Vec<u8>> {
    let ads_path = format!("{}:Zone.Identifier", archive_path.to_string_lossy());
    std::fs::read(ads_path).ok().filter(|v| !v.is_empty())
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn read_archive_zone_id(_archive_path: &Path) -> Option<Vec<u8>> {
    None
}

/// [OPTIMASI-NANAZIP] Propagates NTFS :Zone.Identifier ADS onto extracted files for MoTW safety.
#[cfg(target_os = "windows")]
pub(crate) fn apply_zone_identifier(target: &Path, zone_bytes: Option<&[u8]>) {
    let Some(data) = zone_bytes else {
        return;
    };
    let ads_path = format!("{}:Zone.Identifier", target.to_string_lossy());
    let _ = std::fs::write(ads_path, data);
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn apply_zone_identifier(_target: &Path, _zone_bytes: Option<&[u8]>) {}

/// [OPTIMASI-NANAZIP] Implements NanaZip Smart Extraction (-sps) & Eliminate Duplicate Root Folder (ElimDup).
/// Returns `(effective_output_dir, optional_prefix_to_strip)`.
pub(crate) fn resolve_smart_extract_root(
    archive_path: &Path,
    base_dest: &Path,
    entry_paths: &[String],
    smart_extract: bool,
    eliminate_dup_root: bool,
) -> (PathBuf, Option<String>) {
    let mut top_roots = std::collections::HashSet::<String>::new();
    let mut single_root_is_dir = false;

    for raw in entry_paths {
        let trimmed = raw.trim_start_matches(['/', '\\']).trim_end_matches(['/', '\\']);
        if trimmed.is_empty() {
            continue;
        }
        let first = trimmed.split(['/', '\\']).next().unwrap_or("");
        if !first.is_empty() {
            if top_roots.is_empty() {
                single_root_is_dir = raw.ends_with('/') || raw.contains('/');
            }
            top_roots.insert(first.to_string());
        }
    }

    let mut effective_dest = base_dest.to_path_buf();
    if smart_extract && top_roots.len() > 1 {
        let stripped = split_volume::strip_split_suffix(archive_path);
        let stem = stripped
            .file_name()
            .and_then(|n| n.to_str())
            .map(|name| {
                let lower = name.to_lowercase();
                for ext in [".tar.gz", ".tar.bz2", ".tar.xz", ".tar.zst"] {
                    if lower.ends_with(ext) {
                        return name[..name.len() - ext.len()].to_string();
                    }
                }
                if lower.ends_with(".rar") {
                    let s = &name[..name.len() - 4];
                    return strip_rar_part_suffix(s).to_string();
                }
                Path::new(name)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("extracted")
                    .to_string()
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "extracted".to_string());
        effective_dest = base_dest.join(stem);
    }

    let strip_prefix = if eliminate_dup_root && top_roots.len() == 1 && single_root_is_dir {
        let only_root = top_roots.into_iter().next().unwrap_or_default();
        let dest_name = effective_dest
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("");
        if !only_root.is_empty() && dest_name.eq_ignore_ascii_case(&only_root) {
            Some(format!("{only_root}/"))
        } else {
            None
        }
    } else {
        None
    };

    (effective_dest, strip_prefix)
}

pub(crate) const PREVIEW_TEXT_LIMIT: usize = 512 * 1024;
pub(crate) const PREVIEW_IMAGE_LIMIT: usize = 6 * 1024 * 1024;

pub(crate) fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

pub(crate) fn build_entry_preview(
    entry_path: &str,
    data: &[u8],
    truncated: bool,
) -> EntryPreview {
    let lower = entry_path.to_lowercase();
    let image_mime = if lower.ends_with(".png") {
        Some("image/png")
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some("image/jpeg")
    } else if lower.ends_with(".webp") {
        Some("image/webp")
    } else if lower.ends_with(".gif") {
        Some("image/gif")
    } else if lower.ends_with(".svg") {
        Some("image/svg+xml")
    } else if lower.ends_with(".bmp") {
        Some("image/bmp")
    } else {
        None
    };

    if let Some(mime) = image_mime {
        return EntryPreview {
            path: entry_path.to_string(),
            kind: PreviewKind::Image,
            mime_type: mime.to_string(),
            text_content: None,
            base64_data: Some(encode_base64(data)),
            truncated,
        };
    }

    if !data.contains(&0) {
        if let Ok(text) = std::str::from_utf8(data) {
            if lower.ends_with(".json") {
                let pretty = serde_json::from_str::<serde_json::Value>(text)
                    .ok()
                    .and_then(|v| serde_json::to_string_pretty(&v).ok())
                    .unwrap_or_else(|| text.to_string());
                return EntryPreview {
                    path: entry_path.to_string(),
                    kind: PreviewKind::Json,
                    mime_type: "application/json".to_string(),
                    text_content: Some(pretty),
                    base64_data: None,
                    truncated,
                };
            }
            return EntryPreview {
                path: entry_path.to_string(),
                kind: PreviewKind::Text,
                mime_type: "text/plain".to_string(),
                text_content: Some(text.to_string()),
                base64_data: None,
                truncated,
            };
        }
    }

    EntryPreview {
        path: entry_path.to_string(),
        kind: PreviewKind::BinaryUnsupported,
        mime_type: "application/octet-stream".to_string(),
        text_content: None,
        base64_data: None,
        truncated,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn smart_extract_and_elim_dup_root_behave_like_nanazip() {
        let base = Path::new("D:\\Downloads");
        let arch = Path::new("D:\\Downloads\\bundle.zip");

        // Multi-root archive in smart extract -> creates bundle subfolder
        let (dest_multi, strip_multi) = resolve_smart_extract_root(
            arch,
            base,
            &["a.txt".into(), "b.txt".into()],
            true,
            true,
        );
        assert_eq!(dest_multi, PathBuf::from("D:\\Downloads\\bundle"));
        assert!(strip_multi.is_none());

        // Single-root archive extracted into matching named folder with elim_dup_root -> strips duplicate root
        let same_base = Path::new("D:\\Downloads\\bundle");
        let (dest_dup, strip_dup) = resolve_smart_extract_root(
            arch,
            same_base,
            &["bundle/readme.md".into(), "bundle/src/app.rs".into()],
            false,
            true,
        );
        assert_eq!(dest_dup, same_base);
        assert_eq!(strip_dup.as_deref(), Some("bundle/"));

        // Multi-volume RAR `.part1.rar` strips `.part1` cleanly for smart extract folder
        let (dest_rar, _) = resolve_smart_extract_root(
            Path::new("D:\\Downloads\\installer.part01.rar"),
            base,
            &["a.bin".into(), "b.bin".into()],
            true,
            true,
        );
        assert_eq!(dest_rar, PathBuf::from("D:\\Downloads\\installer"));

        assert_eq!(
            ArchiveFormatKind::from_path(Path::new("backup.r00")).unwrap(),
            ArchiveFormatKind::Rar
        );
        assert_eq!(
            ArchiveFormatKind::from_path(Path::new("distro.iso")).unwrap(),
            ArchiveFormatKind::Iso
        );
    }

    #[test]
    fn infers_format_from_magic_bytes_for_extensionless_split_part() {
        let tmp = tempfile::TempDir::new().unwrap();
        let part1 = tmp.path().join("backup.001");
        let part2 = tmp.path().join("backup.002");
        std::fs::write(&part1, b"7z\xBC\xAF\x27\x1C\x00\x04rest").unwrap();
        std::fs::write(&part2, b"moredata").unwrap();

        assert_eq!(
            ArchiveFormatKind::from_path(&part1).unwrap(),
            ArchiveFormatKind::SevenZ
        );
        assert_eq!(
            ArchiveFormatKind::from_path(&part2).unwrap(),
            ArchiveFormatKind::SevenZ
        );

        let zip_part1 = tmp.path().join("pkdata.001");
        std::fs::write(&zip_part1, b"PK\x07\x08PK\x03\x04body").unwrap();
        assert_eq!(
            ArchiveFormatKind::from_path(&zip_part1).unwrap(),
            ArchiveFormatKind::Zip
        );

        let z01 = tmp.path().join("photos.z01");
        std::fs::write(&z01, b"PK\x07\x08").unwrap();
        assert_eq!(
            ArchiveFormatKind::from_path(&z01).unwrap(),
            ArchiveFormatKind::Zip
        );
    }
}
