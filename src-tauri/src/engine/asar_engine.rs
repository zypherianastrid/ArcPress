use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom, Write};
use std::path::Path;

use serde_json::Value;

use crate::engine::io_helpers::{resolve_conflict_path, stream_copy_guarded, FastExtractFile};
use crate::engine::perf::{self, DirCache};
use crate::engine::{
    apply_zone_identifier, build_entry_preview, is_image_extension, matches_selected,
    path_to_forward_slash, read_archive_zone_id, resolve_smart_extract_root, ArchiveEntryInfo,
    ArchiveFormat, ArchiveFormatKind, CreateArchiveOptions, CreateResult, EntryPreview,
    ExtractArchiveOptions, ExtractResult, PreviewKind, TestResult, PREVIEW_IMAGE_LIMIT,
    PREVIEW_TEXT_LIMIT,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{
    resolve_safe_destination, sanitize_entry_path, BombGuard, SecretString, SecurityLimits,
};

/// [OPTIMASI-16] Read-only Electron ASAR archive parser supporting listing, extraction,
/// integrity verification, and bounded single-entry preview with full Zip Slip & BombGuard protection.
pub struct AsarEngine;

#[derive(Debug, Clone)]
struct AsarItem {
    path: String,
    name: String,
    is_dir: bool,
    size: u64,
    abs_offset: u64,
    unpacked: bool,
}

const MAX_ASAR_HEADER_BYTES: usize = 32 * 1024 * 1024;
const MAX_ASAR_DEPTH: usize = 128;

fn parse_asar_index(
    archive_path: &Path,
    limits: &SecurityLimits,
) -> Result<(u64, Vec<AsarItem>), ArchiveError> {
    let file_len = fs::metadata(archive_path)?.len();
    if file_len < 16 {
        return Err(ArchiveError::IntegrityFailed(
            "Invalid ASAR header: file smaller than 16 bytes".into(),
        ));
    }

    let mut f = BufReader::new(File::open(archive_path)?);
    let mut pre = [0u8; 16];
    f.read_exact(&mut pre)?;

    let size_pickle_len = u32::from_le_bytes(pre[0..4].try_into().unwrap());
    let header_pickle_size = u32::from_le_bytes(pre[4..8].try_into().unwrap()) as usize;
    let _header_payload_size = u32::from_le_bytes(pre[8..12].try_into().unwrap()) as usize;
    let json_len = u32::from_le_bytes(pre[12..16].try_into().unwrap()) as usize;

    if size_pickle_len != 4
        || header_pickle_size < 8
        || header_pickle_size > MAX_ASAR_HEADER_BYTES
        || json_len > header_pickle_size.saturating_sub(4)
    {
        return Err(ArchiveError::IntegrityFailed(
            "Corrupt or oversized ASAR Chromium Pickle header".into(),
        ));
    }

    let data_offset = 8u64 + header_pickle_size as u64;
    if data_offset > file_len {
        return Err(ArchiveError::IntegrityFailed(
            "Truncated ASAR header exceeds file length".into(),
        ));
    }

    let mut json_buf = vec![0u8; json_len];
    f.read_exact(&mut json_buf)?;
    let root: Value = serde_json::from_slice(&json_buf)
        .map_err(|e| ArchiveError::IntegrityFailed(format!("Invalid ASAR JSON index: {e}")))?;

    let mut guard = BombGuard::new(limits.clone(), file_len);
    let mut items = Vec::new();
    collect_asar_dir(
        &root,
        "",
        0,
        data_offset,
        file_len,
        &mut guard,
        &mut items,
    )?;

    Ok((file_len, items))
}

fn collect_asar_dir(
    node: &Value,
    prefix: &str,
    depth: usize,
    data_offset: u64,
    file_len: u64,
    guard: &mut BombGuard,
    out: &mut Vec<AsarItem>,
) -> Result<(), ArchiveError> {
    if depth > MAX_ASAR_DEPTH {
        return Err(ArchiveError::ZipBombDetected(
            "ASAR directory depth exceeds safe limit".into(),
        ));
    }
    let Some(files_map) = node.get("files").and_then(|v| v.as_object()) else {
        return Ok(());
    };

    for (raw_key, entry_val) in files_map {
        // Security: ignore symlink indirection entries inside ASAR instead of chasing targets outside archive
        if entry_val.get("link").is_some() {
            continue;
        }
        let joined = if prefix.is_empty() {
            raw_key.clone()
        } else {
            format!("{prefix}/{raw_key}")
        };
        let clean = sanitize_entry_path(&joined)?;
        let path_str = path_to_forward_slash(&clean);
        let name = clean
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path_str.clone());

        if entry_val.get("files").and_then(|v| v.as_object()).is_some() {
            guard.record_entry()?;
            out.push(AsarItem {
                path: path_str.clone(),
                name,
                is_dir: true,
                size: 0,
                abs_offset: 0,
                unpacked: false,
            });
            collect_asar_dir(
                entry_val,
                &path_str,
                depth + 1,
                data_offset,
                file_len,
                guard,
                out,
            )?;
        } else {
            guard.record_entry()?;
            let size = entry_val.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
            let unpacked = entry_val
                .get("unpacked")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            guard.record_bytes(size)?;

            let abs_offset = if unpacked {
                0
            } else {
                let rel_off = entry_val
                    .get("offset")
                    .and_then(|v| {
                        v.as_str()
                            .and_then(|s| s.parse::<u64>().ok())
                            .or_else(|| v.as_u64())
                    })
                    .unwrap_or(0);
                let abs = data_offset.checked_add(rel_off).ok_or_else(|| {
                    ArchiveError::IntegrityFailed("ASAR entry offset overflow".into())
                })?;
                let end = abs.checked_add(size).ok_or_else(|| {
                    ArchiveError::IntegrityFailed("ASAR entry end overflow".into())
                })?;
                if end > file_len {
                    return Err(ArchiveError::IntegrityFailed(format!(
                        "ASAR entry '{path_str}' points past end of archive"
                    )));
                }
                abs
            };

            out.push(AsarItem {
                path: path_str,
                name,
                is_dir: false,
                size,
                abs_offset,
                unpacked,
            });
        }
    }

    Ok(())
}

impl ArchiveFormat for AsarEngine {
    fn kind(&self) -> ArchiveFormatKind {
        ArchiveFormatKind::Asar
    }

    fn list(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        _password: Option<&SecretString>,
    ) -> Result<Vec<ArchiveEntryInfo>, ArchiveError> {
        let (_len, items) = parse_asar_index(archive_path, limits)?;
        Ok(items
            .into_iter()
            .map(|it| ArchiveEntryInfo {
                path: it.path,
                name: it.name,
                is_dir: it.is_dir,
                size: it.size,
                compressed_size: it.size,
                ratio_percent: 0.0,
                modified_timestamp: None,
                crc32: None,
                encrypted: false,
                method: if it.unpacked {
                    "ASAR (Unpacked)".to_string()
                } else {
                    "ASAR".to_string()
                },
            })
            .collect())
    }

    fn create(
        &self,
        _opts: &CreateArchiveOptions,
        _ctx: &JobContext,
    ) -> Result<CreateResult, ArchiveError> {
        Err(ArchiveError::UnsupportedFormat(
            "ASAR format is read-only (extraction/browse/test only)".into(),
        ))
    }

    fn extract(
        &self,
        opts: &ExtractArchiveOptions,
        ctx: &JobContext,
    ) -> Result<ExtractResult, ArchiveError> {
        let archive_path = Path::new(&opts.archive_path);
        let base_dest = Path::new(&opts.output_dir);
        fs::create_dir_all(base_dest)?;

        let (file_len, items) = parse_asar_index(archive_path, &opts.limits)?;
        let zone_id = if opts.preserve_zone_id {
            read_archive_zone_id(archive_path)
        } else {
            None
        };

        let (dest_root, strip_root) = if opts.smart_extract || opts.eliminate_dup_root {
            let names: Vec<String> = items.iter().map(|i| i.path.clone()).collect();
            resolve_smart_extract_root(
                archive_path,
                base_dest,
                &names,
                opts.smart_extract,
                opts.eliminate_dup_root,
            )
        } else {
            (base_dest.to_path_buf(), None)
        };
        fs::create_dir_all(&dest_root)?;

        let total_bytes: u64 = items.iter().filter(|i| !i.is_dir && !i.unpacked).map(|i| i.size).sum();
        let mut guard = BombGuard::new(opts.limits.clone(), file_len);
        let mut reader_file = perf::open_sequential_read(archive_path)?;
        let mut dir_cache = DirCache::default();
        let _ = dir_cache.ensure_dir(&dest_root);
        let mut extracted = 0usize;
        let mut processed = 0u64;

        for item in &items {
            ctx.check_point()?;
            if !matches_selected(&opts.selected_entries, &item.path) {
                continue;
            }
            let effective_rel = match &strip_root {
                Some(prefix) => item.path.strip_prefix(prefix).unwrap_or(&item.path),
                None => item.path.as_str(),
            };
            if effective_rel.is_empty() {
                continue;
            }

            let target = resolve_safe_destination(&dest_root, Path::new(effective_rel))?;
            if item.is_dir {
                dir_cache.ensure_dir(&target)?;
                continue;
            }
            if item.unpacked {
                continue;
            }

            let Some(final_target) = resolve_conflict_path(&target, opts.conflict_policy)? else {
                continue;
            };

            guard.record_entry()?;
            let (fast_out, mut out_file) =
                FastExtractFile::create(&final_target, item.size, &mut dir_cache)?;
            reader_file.seek(SeekFrom::Start(item.abs_offset))?;
            let mut limited = (&mut reader_file).take(item.size);
            let (written, _) = stream_copy_guarded(
                &mut limited,
                Some(&mut out_file),
                Some(&mut guard),
                ctx,
                &mut processed,
                total_bytes,
                &item.path,
            )?;
            out_file.flush()?;
            fast_out.ensure_final_len(&out_file, written)?;
            drop(out_file);
            let committed = fast_out.commit()?;
            apply_zone_identifier(&committed, zone_id.as_deref());
            extracted += 1;
        }

        Ok(ExtractResult {
            output_dir: dest_root.to_string_lossy().into_owned(),
            entries_extracted: extracted,
            bytes_written: processed,
        })
    }

    fn test_integrity(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        ctx: &JobContext,
        _password: Option<&SecretString>,
    ) -> Result<TestResult, ArchiveError> {
        let (file_len, items) = parse_asar_index(archive_path, limits)?;
        let mut guard = BombGuard::new(limits.clone(), file_len);
        let mut reader_file = File::open(archive_path)?;
        let total_bytes: u64 = items.iter().filter(|i| !i.is_dir && !i.unpacked).map(|i| i.size).sum();
        let mut processed = 0u64;
        let mut tested = 0usize;

        for item in &items {
            ctx.check_point()?;
            if item.is_dir || item.unpacked {
                tested += 1;
                continue;
            }
            guard.record_entry()?;
            reader_file.seek(SeekFrom::Start(item.abs_offset))?;
            let mut limited = (&mut reader_file).take(item.size);
            stream_copy_guarded::<_, File>(
                &mut limited,
                None,
                Some(&mut guard),
                ctx,
                &mut processed,
                total_bytes,
                &item.path,
            )?;
            tested += 1;
        }

        Ok(TestResult {
            archive_path: archive_path.to_string_lossy().into_owned(),
            entries_tested: tested,
            ok: true,
            total_uncompressed: processed,
        })
    }

    fn preview_entry(
        &self,
        archive_path: &Path,
        entry_path: &str,
        limits: &SecurityLimits,
        _password: Option<&SecretString>,
    ) -> Result<EntryPreview, ArchiveError> {
        let target_clean = path_to_forward_slash(&sanitize_entry_path(entry_path)?);
        let (_len, items) = parse_asar_index(archive_path, limits)?;
        let item = items
            .into_iter()
            .find(|i| !i.is_dir && !i.unpacked && i.path == target_clean)
            .ok_or_else(|| {
                ArchiveError::InvalidPath(format!("Entry not found in ASAR: {entry_path}"))
            })?;

        let is_img = is_image_extension(&item.path.to_lowercase());
        let cap = if is_img { PREVIEW_IMAGE_LIMIT } else { PREVIEW_TEXT_LIMIT };
        if is_img && item.size > cap as u64 {
            return Ok(EntryPreview {
                path: item.path,
                kind: PreviewKind::BinaryTooLarge,
                mime_type: "application/octet-stream".into(),
                text_content: None,
                base64_data: None,
                truncated: false,
            });
        }

        let to_read = (item.size as usize).min(cap + 1);
        let mut file = File::open(archive_path)?;
        file.seek(SeekFrom::Start(item.abs_offset))?;
        let mut buf = vec![0u8; to_read];
        file.read_exact(&mut buf)?;
        let truncated = buf.len() > cap;
        if truncated {
            buf.truncate(cap);
        }
        Ok(build_entry_preview(&item.path, &buf, truncated))
    }
}

#[cfg(test)]
pub(crate) fn build_test_asar(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut files_map = serde_json::Map::new();
    let mut offset: u64 = 0;
    let mut payload = Vec::new();

    for (name, content) in entries {
        let mut obj = serde_json::Map::new();
        obj.insert("size".into(), Value::from(content.len() as u64));
        obj.insert("offset".into(), Value::String(offset.to_string()));
        files_map.insert((*name).to_string(), Value::Object(obj));
        offset += content.len() as u64;
        payload.extend_from_slice(content);
    }

    let mut root = serde_json::Map::new();
    root.insert("files".into(), Value::Object(files_map));
    let json_bytes = serde_json::to_vec(&Value::Object(root)).unwrap();

    let pad = (4 - (json_bytes.len() % 4)) % 4;
    let header_payload_size = 4 + json_bytes.len() + pad;
    let header_pickle_size = 4 + header_payload_size;

    let mut out = Vec::new();
    out.extend_from_slice(&4u32.to_le_bytes());
    out.extend_from_slice(&(header_pickle_size as u32).to_le_bytes());
    out.extend_from_slice(&(header_payload_size as u32).to_le_bytes());
    out.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
    out.extend_from_slice(&json_bytes);
    out.extend(std::iter::repeat_n(0u8, pad));
    out.extend_from_slice(&payload);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::JobKind;
    use tempfile::tempdir;

    #[test]
    fn asar_lists_previews_and_extracts_valid_entries() {
        let tmp = tempdir().unwrap();
        let asar_path = tmp.path().join("app.asar");
        let bytes = build_test_asar(&[
            ("package.json", br#"{"name":"archivepeak-demo"}"#),
            ("main.js", b"console.log('asar ok');"),
        ]);
        fs::write(&asar_path, bytes).unwrap();

        let entries = AsarEngine
            .list(&asar_path, &SecurityLimits::default(), None)
            .expect("list asar");
        assert_eq!(entries.len(), 2);

        let preview = AsarEngine
            .preview_entry(&asar_path, "package.json", &SecurityLimits::default(), None)
            .expect("preview asar");
        assert!(preview
            .text_content
            .as_deref()
            .unwrap()
            .contains("archivepeak-demo"));

        let out_dir = tmp.path().join("out");
        let ctx = JobContext::standalone("test-asar", JobKind::Extract, "asar", std::sync::Arc::new(|_| {}));
        let res = AsarEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: asar_path.to_string_lossy().into_owned(),
                    output_dir: out_dir.to_string_lossy().into_owned(),
                    ..ExtractArchiveOptions::default()
                },
                &ctx,
            )
            .expect("extract asar");
        assert_eq!(res.entries_extracted, 2);
        assert_eq!(
            fs::read_to_string(out_dir.join("main.js")).unwrap(),
            "console.log('asar ok');"
        );
    }

    #[test]
    fn asar_rejects_path_traversal_keys() {
        let tmp = tempdir().unwrap();
        let evil_asar = tmp.path().join("evil.asar");
        let bytes = build_test_asar(&[("../escape.txt", b"boom")]);
        fs::write(&evil_asar, bytes).unwrap();

        let res = AsarEngine.list(&evil_asar, &SecurityLimits::default(), None);
        assert!(matches!(res, Err(ArchiveError::PathTraversal(_))));
    }
}
