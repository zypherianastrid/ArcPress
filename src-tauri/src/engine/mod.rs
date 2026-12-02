pub mod io_helpers;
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
        } else if lower.ends_with(".7z") {
            Ok(Self::SevenZ)
        } else if lower.ends_with(".zip") {
            Ok(Self::Zip)
        } else if lower.ends_with(".rar") {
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
        }
    }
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

    if matches!(format, ArchiveFormatKind::Tar) || level == 0 {
        return Ok(EstimateResult {
            file_count,
            input_bytes: total_input,
            estimated_output_bytes: total_input,
            estimated_savings_percent: 0.0,
        });
    }

    // Sample up to 512 KiB across collected files (reading headers in parallel with rayon)
    use rayon::prelude::*;
    let sample_cap = 512 * 1024usize;
    let per_file_cap = (sample_cap / file_items.len().max(1)).clamp(4096, 65536);
    let chunks: Vec<Vec<u8>> = file_items
        .par_iter()
        .take(32)
        .filter_map(|item| {
            let mut f = std::fs::File::open(&item.abs_path).ok()?;
            let mut local = Vec::with_capacity(per_file_cap);
            let _ = std::io::Read::by_ref(&mut f)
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

pub(crate) fn apply_mtime(path: &Path, unix_secs: Option<i64>) {
    if let Some(secs) = unix_secs {
        if secs >= 0 {
            let st = std::time::UNIX_EPOCH + std::time::Duration::from_secs(secs as u64);
            if let Ok(file) = std::fs::File::options().write(true).open(path) {
                let _ = file.set_modified(st);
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
        if p.is_dir() {
            let _ = std::fs::remove_dir_all(&p);
        } else if p.is_file() {
            let _ = std::fs::remove_file(&p);
        }
    }
}

pub(crate) const PREVIEW_TEXT_LIMIT: usize = 512 * 1024;
pub(crate) const PREVIEW_IMAGE_LIMIT: usize = 6 * 1024 * 1024;

pub(crate) fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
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
