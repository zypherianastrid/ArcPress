use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File};
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use crate::engine::io_helpers::{
    collect_source_files, resolve_conflict_path, stream_copy_guarded, AtomicOutputFile,
    FastExtractFile,
};
use crate::engine::perf::{self, DirCache};
use crate::engine::split_volume::split_file_into_volumes;
use crate::engine::{
    apply_zone_identifier, build_entry_preview, is_image_extension, matches_selected,
    path_to_forward_slash, read_archive_zone_id, remove_sources_if_requested,
    resolve_smart_extract_root, ArchiveEntryInfo, ArchiveFormat, ArchiveFormatKind,
    CreateArchiveOptions, CreateResult, EntryPreview, ExtractArchiveOptions, ExtractResult,
    PreviewKind, TestResult, PREVIEW_IMAGE_LIMIT, PREVIEW_TEXT_LIMIT,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::{
    resolve_safe_destination, sanitize_entry_path, BombGuard, SecretString, SecurityLimits,
};

/// [OPTIMASI-16] Pure-Rust read-only ISO 9660 + Joliet (UTF-16BE) engine supporting listing,
/// streaming sector extraction, integrity checks, and bounded entry preview.
pub struct IsoEngine;

const SECTOR_SIZE: u64 = 2048;
const MAX_VD_SECTORS: u64 = 64;
const MAX_DIR_EXTENT_BYTES: usize = 16 * 1024 * 1024;
const MAX_ISO_DEPTH: usize = 128;

#[derive(Debug, Clone)]
struct IsoItem {
    path: String,
    name: String,
    is_dir: bool,
    size: u64,
    extent_lba: u32,
}

fn read_u32_le(slice: &[u8]) -> u32 {
    u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]])
}

fn is_joliet_escape(vd: &[u8]) -> bool {
    // ECMA-119 / Joliet Level 1, 2, or 3 escape sequences at offset 88..91
    vd[88] == 0x25 && vd[89] == 0x2F && matches!(vd[90], 0x40 | 0x43 | 0x45)
}

fn decode_iso_name(raw: &[u8], joliet: bool) -> String {
    let decoded = if joliet {
        let mut units = Vec::with_capacity(raw.len() / 2);
        for &chunk in raw.as_chunks::<2>().0 {
            units.push(u16::from_be_bytes(chunk));
        }
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(raw).into_owned()
    };

    let without_ver = match decoded.rfind(';') {
        Some(idx) if decoded[idx + 1..].chars().all(|c| c.is_ascii_digit()) => &decoded[..idx],
        _ => &decoded,
    };
    without_ver.trim_end_matches('.').to_string()
}

fn parse_iso_entries(
    archive_path: &Path,
    limits: &SecurityLimits,
) -> Result<(u64, bool, Vec<IsoItem>), ArchiveError> {
    let file_len = fs::metadata(archive_path)?.len();
    if file_len < 17 * SECTOR_SIZE {
        return Err(ArchiveError::IntegrityFailed(
            "Invalid ISO 9660 image: smaller than 17 sectors".into(),
        ));
    }

    let mut file = File::open(archive_path)?;
    let mut pvd_root: Option<(u32, u32)> = None;
    let mut joliet_root: Option<(u32, u32)> = None;

    for idx in 0..MAX_VD_SECTORS {
        let off = (16 + idx) * SECTOR_SIZE;
        if off + SECTOR_SIZE > file_len {
            break;
        }
        file.seek(SeekFrom::Start(off))?;
        let mut vd = [0u8; SECTOR_SIZE as usize];
        file.read_exact(&mut vd)?;

        if &vd[1..6] == b"BEA01" {
            return Err(ArchiveError::UnsupportedFormat(
                "Pure UDF (ISO 13346) image without an ISO 9660/Joliet bridge descriptor is not supported yet".into(),
            ));
        }
        if &vd[1..6] != b"CD001" {
            return Err(ArchiveError::IntegrityFailed(
                "Missing ISO 9660 CD001 standard identifier".into(),
            ));
        }

        let vd_type = vd[0];
        if vd_type == 1 && pvd_root.is_none() {
            let lba = read_u32_le(&vd[158..162]);
            let len = read_u32_le(&vd[166..170]);
            pvd_root = Some((lba, len));
        } else if vd_type == 2 && is_joliet_escape(&vd) {
            let lba = read_u32_le(&vd[158..162]);
            let len = read_u32_le(&vd[166..170]);
            joliet_root = Some((lba, len));
        } else if vd_type == 255 {
            break;
        }
    }

    let (root_lba, root_len, use_joliet) = match joliet_root.or(pvd_root) {
        Some((lba, len)) => (lba, len, joliet_root.is_some()),
        None => {
            return Err(ArchiveError::IntegrityFailed(
                "ISO 9660 Primary Volume Descriptor not found".into(),
            ));
        }
    };

    let mut guard = BombGuard::new(limits.clone(), file_len);
    let mut visited_dirs = HashSet::new();
    let mut items = Vec::new();
    walk_iso_directory(
        &mut file,
        file_len,
        root_lba,
        root_len,
        "",
        use_joliet,
        0,
        &mut visited_dirs,
        &mut guard,
        &mut items,
    )?;

    Ok((file_len, use_joliet, items))
}

#[allow(clippy::too_many_arguments)]
fn walk_iso_directory(
    file: &mut File,
    file_len: u64,
    dir_lba: u32,
    dir_len: u32,
    prefix: &str,
    joliet: bool,
    depth: usize,
    visited_dirs: &mut HashSet<u32>,
    guard: &mut BombGuard,
    out: &mut Vec<IsoItem>,
) -> Result<(), ArchiveError> {
    if depth > MAX_ISO_DEPTH {
        return Err(ArchiveError::ZipBombDetected(
            "ISO directory depth exceeds limit".into(),
        ));
    }
    if !visited_dirs.insert(dir_lba) {
        return Err(ArchiveError::IntegrityFailed(
            "Cyclic ISO 9660 directory extent detected".into(),
        ));
    }

    let len = dir_len as usize;
    if len == 0 || len > MAX_DIR_EXTENT_BYTES {
        return Err(ArchiveError::IntegrityFailed(
            "Invalid or oversized ISO directory extent".into(),
        ));
    }
    let start = (dir_lba as u64)
        .checked_mul(SECTOR_SIZE)
        .ok_or_else(|| ArchiveError::IntegrityFailed("ISO sector offset overflow".into()))?;
    let end = start
        .checked_add(len as u64)
        .ok_or_else(|| ArchiveError::IntegrityFailed("ISO extent end overflow".into()))?;
    if end > file_len {
        return Err(ArchiveError::IntegrityFailed(
            "ISO directory extent exceeds image bounds".into(),
        ));
    }

    let mut buf = vec![0u8; len];
    file.seek(SeekFrom::Start(start))?;
    file.read_exact(&mut buf)?;

    let mut pos = 0usize;
    while pos < buf.len() {
        let rec_len = buf[pos] as usize;
        if rec_len == 0 {
            let next_sector = ((pos / SECTOR_SIZE as usize) + 1) * (SECTOR_SIZE as usize);
            pos = next_sector;
            continue;
        }
        if rec_len < 34 || pos + rec_len > buf.len() {
            return Err(ArchiveError::IntegrityFailed(
                "Malformed ISO directory record".into(),
            ));
        }

        let extent_lba = read_u32_le(&buf[pos + 2..pos + 6]);
        let data_len = read_u32_le(&buf[pos + 10..pos + 14]) as u64;
        let flags = buf[pos + 25];
        let is_dir = (flags & 0x02) != 0;
        let id_len = buf[pos + 32] as usize;

        if 33 + id_len > rec_len {
            return Err(ArchiveError::IntegrityFailed(
                "Malformed ISO identifier length".into(),
            ));
        }
        let id_bytes = &buf[pos + 33..pos + 33 + id_len];
        pos += rec_len;

        // Skip "." (0x00) and ".." (0x01) self/parent directory entries
        if id_bytes == [0] || id_bytes == [1] {
            continue;
        }

        let item_name = decode_iso_name(id_bytes, joliet);
        if item_name.is_empty() {
            continue;
        }
        let joined = if prefix.is_empty() {
            item_name
        } else {
            format!("{prefix}/{item_name}")
        };
        let clean = sanitize_entry_path(&joined)?;
        let path_str = path_to_forward_slash(&clean);
        let name = clean
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path_str.clone());

        guard.record_entry()?;
        if is_dir {
            out.push(IsoItem {
                path: path_str.clone(),
                name,
                is_dir: true,
                size: 0,
                extent_lba,
            });
            walk_iso_directory(
                file,
                file_len,
                extent_lba,
                data_len as u32,
                &path_str,
                joliet,
                depth + 1,
                visited_dirs,
                guard,
                out,
            )?;
        } else {
            guard.record_bytes(data_len)?;
            let data_off = (extent_lba as u64)
                .checked_mul(SECTOR_SIZE)
                .ok_or_else(|| ArchiveError::IntegrityFailed("ISO file extent overflow".into()))?;
            let data_end = data_off
                .checked_add(data_len)
                .ok_or_else(|| ArchiveError::IntegrityFailed("ISO file end overflow".into()))?;
            if data_end > file_len {
                return Err(ArchiveError::IntegrityFailed(format!(
                    "ISO file '{path_str}' exceeds image length"
                )));
            }
            out.push(IsoItem {
                path: path_str,
                name,
                is_dir: false,
                size: data_len,
                extent_lba,
            });
        }
    }

    Ok(())
}

impl ArchiveFormat for IsoEngine {
    fn kind(&self) -> ArchiveFormatKind {
        ArchiveFormatKind::Iso
    }

    fn list(
        &self,
        archive_path: &Path,
        limits: &SecurityLimits,
        _password: Option<&SecretString>,
    ) -> Result<Vec<ArchiveEntryInfo>, ArchiveError> {
        let (_len, use_joliet, items) = parse_iso_entries(archive_path, limits)?;
        let method = if use_joliet {
            "ISO 9660 + Joliet".to_string()
        } else {
            "ISO 9660".to_string()
        };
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
                method: method.clone(),
            })
            .collect())
    }

    fn create(
        &self,
        opts: &CreateArchiveOptions,
        ctx: &JobContext,
    ) -> Result<CreateResult, ArchiveError> {
        create_iso_9660_joliet(opts, ctx)
    }

    fn extract(
        &self,
        opts: &ExtractArchiveOptions,
        ctx: &JobContext,
    ) -> Result<ExtractResult, ArchiveError> {
        let archive_path = Path::new(&opts.archive_path);
        let base_dest = Path::new(&opts.output_dir);
        fs::create_dir_all(base_dest)?;

        let (file_len, _joliet, items) = parse_iso_entries(archive_path, &opts.limits)?;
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

        let total_bytes: u64 = items.iter().filter(|i| !i.is_dir).map(|i| i.size).sum();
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

            let Some(final_target) = resolve_conflict_path(&target, opts.conflict_policy)? else {
                continue;
            };

            guard.record_entry()?;
            let (fast_out, mut out_file) =
                FastExtractFile::create(&final_target, item.size, &mut dir_cache)?;
            reader_file.seek(SeekFrom::Start(item.extent_lba as u64 * SECTOR_SIZE))?;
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
        let (file_len, _joliet, items) = parse_iso_entries(archive_path, limits)?;
        let mut guard = BombGuard::new(limits.clone(), file_len);
        let mut reader_file = File::open(archive_path)?;
        let total_bytes: u64 = items.iter().filter(|i| !i.is_dir).map(|i| i.size).sum();
        let mut processed = 0u64;
        let mut tested = 0usize;

        for item in &items {
            ctx.check_point()?;
            if item.is_dir {
                tested += 1;
                continue;
            }
            guard.record_entry()?;
            reader_file.seek(SeekFrom::Start(item.extent_lba as u64 * SECTOR_SIZE))?;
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
        let (_len, _joliet, items) = parse_iso_entries(archive_path, limits)?;
        let item = items
            .into_iter()
            .find(|i| !i.is_dir && i.path == target_clean)
            .ok_or_else(|| {
                ArchiveError::InvalidPath(format!("Entry not found in ISO: {entry_path}"))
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
        file.seek(SeekFrom::Start(item.extent_lba as u64 * SECTOR_SIZE))?;
        let mut buf = vec![0u8; to_read];
        file.read_exact(&mut buf)?;
        let truncated = buf.len() > cap;
        if truncated {
            buf.truncate(cap);
        }
        Ok(build_entry_preview(&item.path, &buf, truncated))
    }
}

struct IsoWriteFile {
    abs_path: PathBuf,
    orig_name: String,
    pvd_name: String,
    joliet_bytes: Vec<u8>,
    size: u32,
    extent_lba: u32,
}

struct IsoWriteDir {
    parent_idx: usize,
    orig_name: String,
    pvd_name: String,
    joliet_bytes: Vec<u8>,
    children_dirs: Vec<usize>,
    child_lookup: HashMap<String, usize>,
    files: Vec<usize>,
    pvd_lba: u32,
    pvd_len: u32,
    joliet_lba: u32,
    joliet_len: u32,
}

fn write_u16_both(dst: &mut [u8], val: u16) {
    dst[0..2].copy_from_slice(&val.to_le_bytes());
    dst[2..4].copy_from_slice(&val.to_be_bytes());
}

fn write_u32_both(dst: &mut [u8], val: u32) {
    dst[0..4].copy_from_slice(&val.to_le_bytes());
    dst[4..8].copy_from_slice(&val.to_be_bytes());
}

fn encode_utf16be_clamped(text: &str, max_units: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len().min(max_units) * 2);
    for unit in text.encode_utf16().take(max_units) {
        out.extend_from_slice(&unit.to_be_bytes());
    }
    out
}

fn sanitize_pvd_token(raw: &str, max_len: usize) -> String {
    let mut out = String::with_capacity(raw.len().min(max_len));
    for ch in raw.chars() {
        let up = ch.to_ascii_uppercase();
        if up.is_ascii_alphanumeric() || up == '_' {
            out.push(up);
        } else {
            out.push('_');
        }
        if out.len() >= max_len {
            break;
        }
    }
    if out.is_empty() {
        out.push_str("ITEM");
    }
    out
}

fn make_unique_pvd_name(orig: &str, is_dir: bool, used: &mut HashSet<String>) -> String {
    for attempt in 0usize..10_000 {
        let suffix = if attempt == 0 {
            String::new()
        } else {
            format!("_{attempt}")
        };
        let base_str = if is_dir {
            let max_base = 30usize.saturating_sub(suffix.len()).max(1);
            format!("{}{suffix}", sanitize_pvd_token(orig, max_base))
        } else if let Some(dot) = orig.rfind('.').filter(|&d| d > 0 && d + 1 < orig.len()) {
            let ext = sanitize_pvd_token(&orig[dot + 1..], 6);
            let max_stem = (29usize.saturating_sub(ext.len() + suffix.len())).max(1);
            let stem = sanitize_pvd_token(&orig[..dot], max_stem);
            format!("{stem}{suffix}.{ext}")
        } else {
            let max_base = 30usize.saturating_sub(suffix.len()).max(1);
            format!("{}{suffix}", sanitize_pvd_token(orig, max_base))
        };
        if used.insert(base_str.clone()) {
            return if is_dir {
                base_str
            } else {
                format!("{base_str};1")
            };
        }
    }
    if is_dir {
        "DIR_X".into()
    } else {
        "FILE_X;1".into()
    }
}

fn record_padded_len(id_len: usize) -> usize {
    let raw = 33 + id_len;
    if raw % 2 == 1 {
        raw + 1
    } else {
        raw
    }
}

fn append_dir_record_bytes(buf: &mut Vec<u8>, lba: u32, size: u32, is_dir: bool, id: &[u8]) {
    let rec_len = record_padded_len(id.len());
    let rem = buf.len() % SECTOR_SIZE as usize;
    if rem + rec_len > SECTOR_SIZE as usize {
        buf.resize(buf.len() + (SECTOR_SIZE as usize - rem), 0);
    }
    let start = buf.len();
    buf.resize(start + rec_len, 0);
    buf[start] = rec_len as u8;
    write_u32_both(&mut buf[start + 2..start + 10], lba);
    write_u32_both(&mut buf[start + 10..start + 18], size);
    // Fixed deterministic ISO9660 recording date (2026-01-01 00:00:00 UTC)
    buf[start + 18] = 126;
    buf[start + 19] = 1;
    buf[start + 20] = 1;
    buf[start + 25] = if is_dir { 0x02 } else { 0x00 };
    write_u16_both(&mut buf[start + 28..start + 32], 1);
    buf[start + 32] = id.len() as u8;
    buf[start + 33..start + 33 + id.len()].copy_from_slice(id);
}

fn simulate_dir_extent_len(
    dir: &IsoWriteDir,
    dirs: &[IsoWriteDir],
    files: &[IsoWriteFile],
    joliet: bool,
) -> u32 {
    let mut cur = 0usize;
    for id_len in [1usize, 1usize] {
        let rec = record_padded_len(id_len);
        let rem = cur % SECTOR_SIZE as usize;
        if rem + rec > SECTOR_SIZE as usize {
            cur += SECTOR_SIZE as usize - rem;
        }
        cur += rec;
    }
    for &cidx in &dir.children_dirs {
        let id_len = if joliet {
            dirs[cidx].joliet_bytes.len()
        } else {
            dirs[cidx].pvd_name.len()
        };
        let rec = record_padded_len(id_len);
        let rem = cur % SECTOR_SIZE as usize;
        if rem + rec > SECTOR_SIZE as usize {
            cur += SECTOR_SIZE as usize - rem;
        }
        cur += rec;
    }
    for &fidx in &dir.files {
        let id_len = if joliet {
            files[fidx].joliet_bytes.len()
        } else {
            files[fidx].pvd_name.len()
        };
        let rec = record_padded_len(id_len);
        let rem = cur % SECTOR_SIZE as usize;
        if rem + rec > SECTOR_SIZE as usize {
            cur += SECTOR_SIZE as usize - rem;
        }
        cur += rec;
    }
    let sectors = cur.max(1).div_ceil(SECTOR_SIZE as usize);
    (sectors * SECTOR_SIZE as usize) as u32
}

fn build_dir_extent(
    dir_idx: usize,
    dirs: &[IsoWriteDir],
    files: &[IsoWriteFile],
    joliet: bool,
) -> Vec<u8> {
    let d = &dirs[dir_idx];
    let p = &dirs[d.parent_idx];
    let (self_lba, self_len, parent_lba, parent_len) = if joliet {
        (d.joliet_lba, d.joliet_len, p.joliet_lba, p.joliet_len)
    } else {
        (d.pvd_lba, d.pvd_len, p.pvd_lba, p.pvd_len)
    };
    let expected = self_len as usize;
    let mut buf = Vec::with_capacity(expected);
    append_dir_record_bytes(&mut buf, self_lba, self_len, true, &[0]);
    append_dir_record_bytes(&mut buf, parent_lba, parent_len, true, &[1]);

    for &cidx in &d.children_dirs {
        let c = &dirs[cidx];
        if joliet {
            append_dir_record_bytes(&mut buf, c.joliet_lba, c.joliet_len, true, &c.joliet_bytes);
        } else {
            append_dir_record_bytes(&mut buf, c.pvd_lba, c.pvd_len, true, c.pvd_name.as_bytes());
        }
    }
    for &fidx in &d.files {
        let f = &files[fidx];
        if joliet {
            append_dir_record_bytes(&mut buf, f.extent_lba, f.size, false, &f.joliet_bytes);
        } else {
            append_dir_record_bytes(&mut buf, f.extent_lba, f.size, false, f.pvd_name.as_bytes());
        }
    }
    if buf.len() < expected {
        buf.resize(expected, 0);
    }
    buf
}

fn build_path_table(
    bfs_order: &[usize],
    pt_num_of_dir: &[u16],
    dirs: &[IsoWriteDir],
    big_endian: bool,
    joliet: bool,
) -> (Vec<u8>, u32) {
    let mut raw = Vec::new();
    for &dir_idx in bfs_order {
        let d = &dirs[dir_idx];
        let id: &[u8] = if dir_idx == 0 {
            &[0]
        } else if joliet {
            &d.joliet_bytes
        } else {
            d.pvd_name.as_bytes()
        };
        let lba = if joliet { d.joliet_lba } else { d.pvd_lba };
        let parent_num = pt_num_of_dir[d.parent_idx];
        raw.push(id.len() as u8);
        raw.push(0);
        raw.extend_from_slice(&if big_endian {
            lba.to_be_bytes()
        } else {
            lba.to_le_bytes()
        });
        raw.extend_from_slice(&if big_endian {
            parent_num.to_be_bytes()
        } else {
            parent_num.to_le_bytes()
        });
        raw.extend_from_slice(id);
        if id.len() % 2 == 1 {
            raw.push(0);
        }
    }
    let data_len = raw.len() as u32;
    let rem = raw.len() % SECTOR_SIZE as usize;
    if rem != 0 {
        raw.resize(raw.len() + (SECTOR_SIZE as usize - rem), 0);
    }
    (raw, data_len)
}

struct IsoDescriptorLayout {
    vol_space_sectors: u32,
    pt_size_bytes: u32,
    l_path_lba: u32,
    m_path_lba: u32,
    root_dir_lba: u32,
    root_dir_len: u32,
}

fn write_pvd_or_svd_sector(
    buf: &mut [u8; SECTOR_SIZE as usize],
    is_joliet: bool,
    layout: &IsoDescriptorLayout,
) {
    buf.fill(0);
    buf[0] = if is_joliet { 2 } else { 1 };
    buf[1..6].copy_from_slice(b"CD001");
    buf[6] = 1; // Version 1

    if is_joliet {
        let sys_id = encode_utf16be_clamped("ARCHIVEPEAK", 16);
        let mut s_slot = [0u8; 32];
        for c in s_slot.as_chunks_mut::<2>().0 {
            c[1] = b' ';
        }
        s_slot[..sys_id.len()].copy_from_slice(&sys_id);
        buf[8..40].copy_from_slice(&s_slot);

        let vol_id = encode_utf16be_clamped("ArchivePeak", 16);
        let mut v_slot = [0u8; 32];
        for c in v_slot.as_chunks_mut::<2>().0 {
            c[1] = b' ';
        }
        v_slot[..vol_id.len()].copy_from_slice(&vol_id);
        buf[40..72].copy_from_slice(&v_slot);

        // Joliet UCS-2 / UTF-16BE Level 3 escape sequence
        buf[88] = 0x25;
        buf[89] = 0x2F;
        buf[90] = 0x45;
    } else {
        buf[8..40].fill(b' ');
        let sys = b"ARCHIVEPEAK";
        buf[8..8 + sys.len()].copy_from_slice(sys);

        buf[40..72].fill(b' ');
        let vol = b"ARCHIVEPEAK";
        buf[40..40 + vol.len()].copy_from_slice(vol);
    }

    write_u32_both(&mut buf[80..88], layout.vol_space_sectors);
    write_u16_both(&mut buf[120..124], 1); // Volume Set Size
    write_u16_both(&mut buf[124..128], 1); // Volume Sequence Number
    write_u16_both(&mut buf[128..132], SECTOR_SIZE as u16);
    write_u32_both(&mut buf[132..140], layout.pt_size_bytes);
    buf[140..144].copy_from_slice(&layout.l_path_lba.to_le_bytes());
    buf[148..152].copy_from_slice(&layout.m_path_lba.to_be_bytes());

    // Root directory record (fixed 34 bytes at offset 156..190)
    let root = &mut buf[156..190];
    root[0] = 34;
    write_u32_both(&mut root[2..10], layout.root_dir_lba);
    write_u32_both(&mut root[10..18], layout.root_dir_len);
    root[18] = 126;
    root[19] = 1;
    root[20] = 1;
    root[25] = 0x02;
    write_u16_both(&mut root[28..32], 1);
    root[32] = 1;
    root[33] = 0;

    buf[190..813].fill(b' ');
    buf[813..830].copy_from_slice(b"2026010100000000\0");
    buf[830..847].copy_from_slice(b"2026010100000000\0");
    buf[847..864].copy_from_slice(b"0000000000000000\0");
    buf[864..881].copy_from_slice(b"2026010100000000\0");
    buf[881] = 1; // File structure version
}

fn create_iso_9660_joliet(
    opts: &CreateArchiveOptions,
    ctx: &JobContext,
) -> Result<CreateResult, ArchiveError> {
    let (items, total_bytes) = collect_source_files(
        &opts.sources,
        &opts.include_patterns,
        &opts.exclude_patterns,
        opts.ignore_hidden,
    )?;

    let mut dirs = vec![IsoWriteDir {
        parent_idx: 0,
        orig_name: String::new(),
        pvd_name: String::new(),
        joliet_bytes: vec![0],
        children_dirs: Vec::new(),
        child_lookup: HashMap::new(),
        files: Vec::new(),
        pvd_lba: 0,
        pvd_len: 0,
        joliet_lba: 0,
        joliet_len: 0,
    }];
    let mut files = Vec::<IsoWriteFile>::new();

    for item in &items {
        ctx.check_point()?;
        let rel = path_to_forward_slash(&item.rel_path);
        let comps: Vec<&str> = rel.split('/').filter(|s| !s.is_empty()).collect();
        if comps.is_empty() {
            continue;
        }
        let mut cur_dir = 0usize;
        let dir_depth = if item.is_dir {
            comps.len()
        } else {
            comps.len() - 1
        };
        for comp in &comps[..dir_depth] {
            let key = comp.to_string();
            if let Some(&existing) = dirs[cur_dir].child_lookup.get(&key) {
                cur_dir = existing;
            } else {
                let new_idx = dirs.len();
                if new_idx >= 65_530 {
                    return Err(ArchiveError::Internal(
                        "ISO 9660 Path Table limit exceeded (max 65,530 directories)".into(),
                    ));
                }
                dirs.push(IsoWriteDir {
                    parent_idx: cur_dir,
                    orig_name: key.clone(),
                    pvd_name: String::new(),
                    joliet_bytes: encode_utf16be_clamped(&key, 64),
                    children_dirs: Vec::new(),
                    child_lookup: HashMap::new(),
                    files: Vec::new(),
                    pvd_lba: 0,
                    pvd_len: 0,
                    joliet_lba: 0,
                    joliet_len: 0,
                });
                dirs[cur_dir].child_lookup.insert(key, new_idx);
                dirs[cur_dir].children_dirs.push(new_idx);
                cur_dir = new_idx;
            }
        }
        if !item.is_dir {
            if item.size > u32::MAX as u64 {
                return Err(ArchiveError::InvalidPath(format!(
                    "File exceeds single-extent 4 GiB ISO 9660 limit: {}",
                    item.abs_path.display()
                )));
            }
            let fname = comps.last().unwrap().to_string();
            let f_idx = files.len();
            files.push(IsoWriteFile {
                abs_path: item.abs_path.clone(),
                orig_name: fname.clone(),
                pvd_name: String::new(),
                joliet_bytes: encode_utf16be_clamped(&fname, 64),
                size: item.size as u32,
                extent_lba: 0,
            });
            dirs[cur_dir].files.push(f_idx);
        }
    }

    // Assign unique PVD names per directory and sort deterministically
    for d_idx in 0..dirs.len() {
        let mut used = HashSet::new();
        let mut child_dirs = std::mem::take(&mut dirs[d_idx].children_dirs);
        for &c_idx in &child_dirs {
            let pvd = make_unique_pvd_name(&dirs[c_idx].orig_name, true, &mut used);
            dirs[c_idx].pvd_name = pvd;
        }
        child_dirs.sort_by(|&a, &b| {
            dirs[a]
                .orig_name
                .to_lowercase()
                .cmp(&dirs[b].orig_name.to_lowercase())
        });
        dirs[d_idx].children_dirs = child_dirs;

        let dir_files = std::mem::take(&mut dirs[d_idx].files);
        for &f_idx in &dir_files {
            let pvd = make_unique_pvd_name(&files[f_idx].orig_name, false, &mut used);
            files[f_idx].pvd_name = pvd;
        }
        dirs[d_idx].files = dir_files;
        dirs[d_idx].files.sort_by(|&a, &b| {
            files[a]
                .orig_name
                .to_lowercase()
                .cmp(&files[b].orig_name.to_lowercase())
        });
    }

    // Build ECMA-119 BFS directory order for Path Tables
    let mut bfs_order = Vec::with_capacity(dirs.len());
    let mut pt_num_of_dir = vec![1u16; dirs.len()];
    let mut q = VecDeque::new();
    q.push_back(0usize);
    while let Some(d_idx) = q.pop_front() {
        pt_num_of_dir[d_idx] = (bfs_order.len() + 1) as u16;
        bfs_order.push(d_idx);
        for &c_idx in &dirs[d_idx].children_dirs {
            q.push_back(c_idx);
        }
    }

    // Pass 1: Compute exact byte lengths and sector LBAs
    for d_idx in 0..dirs.len() {
        dirs[d_idx].pvd_len = simulate_dir_extent_len(&dirs[d_idx], &dirs, &files, false);
        dirs[d_idx].joliet_len = simulate_dir_extent_len(&dirs[d_idx], &dirs, &files, true);
    }

    let (dummy_pvd_pt, pvd_pt_len) = build_path_table(&bfs_order, &pt_num_of_dir, &dirs, false, false);
    let pvd_pt_sectors = (dummy_pvd_pt.len() / SECTOR_SIZE as usize) as u32;
    let (dummy_jol_pt, jol_pt_len) = build_path_table(&bfs_order, &pt_num_of_dir, &dirs, false, true);
    let jol_pt_sectors = (dummy_jol_pt.len() / SECTOR_SIZE as usize) as u32;

    let mut cur_lba = 19u32; // 0..15 sys area, 16 PVD, 17 Joliet SVD, 18 VDST
    let pvd_l_pt_lba = cur_lba;
    cur_lba += pvd_pt_sectors;
    let pvd_m_pt_lba = cur_lba;
    cur_lba += pvd_pt_sectors;
    let jol_l_pt_lba = cur_lba;
    cur_lba += jol_pt_sectors;
    let jol_m_pt_lba = cur_lba;
    cur_lba += jol_pt_sectors;

    for &d_idx in &bfs_order {
        dirs[d_idx].pvd_lba = cur_lba;
        cur_lba += dirs[d_idx].pvd_len / SECTOR_SIZE as u32;
    }
    for &d_idx in &bfs_order {
        dirs[d_idx].joliet_lba = cur_lba;
        cur_lba += dirs[d_idx].joliet_len / SECTOR_SIZE as u32;
    }

    let mut ordered_files = Vec::with_capacity(files.len());
    for &d_idx in &bfs_order {
        for &f_idx in &dirs[d_idx].files {
            if files[f_idx].size > 0 {
                files[f_idx].extent_lba = cur_lba;
                let sectors = (files[f_idx].size as u64).div_ceil(SECTOR_SIZE) as u32;
                cur_lba = cur_lba
                    .checked_add(sectors)
                    .ok_or_else(|| ArchiveError::Internal("ISO image exceeds 32-bit LBA limit".into()))?;
            }
            ordered_files.push(f_idx);
        }
    }
    let vol_space_sectors = cur_lba;

    // Pass 2: Stream ISO image to AtomicOutputFile
    let out_path = Path::new(&opts.output_path);
    let (atomic, file) = AtomicOutputFile::create(out_path)?;
    let mut writer = BufWriter::with_capacity(2 * 1024 * 1024, file);

    let zeros = [0u8; SECTOR_SIZE as usize];
    for _ in 0..16 {
        writer.write_all(&zeros)?;
    }

    let mut vd_buf = [0u8; SECTOR_SIZE as usize];
    write_pvd_or_svd_sector(
        &mut vd_buf,
        false,
        &IsoDescriptorLayout {
            vol_space_sectors,
            pt_size_bytes: pvd_pt_len,
            l_path_lba: pvd_l_pt_lba,
            m_path_lba: pvd_m_pt_lba,
            root_dir_lba: dirs[0].pvd_lba,
            root_dir_len: dirs[0].pvd_len,
        },
    );
    writer.write_all(&vd_buf)?;

    write_pvd_or_svd_sector(
        &mut vd_buf,
        true,
        &IsoDescriptorLayout {
            vol_space_sectors,
            pt_size_bytes: jol_pt_len,
            l_path_lba: jol_l_pt_lba,
            m_path_lba: jol_m_pt_lba,
            root_dir_lba: dirs[0].joliet_lba,
            root_dir_len: dirs[0].joliet_len,
        },
    );
    writer.write_all(&vd_buf)?;

    vd_buf.fill(0);
    vd_buf[0] = 255;
    vd_buf[1..6].copy_from_slice(b"CD001");
    vd_buf[6] = 1;
    writer.write_all(&vd_buf)?;

    let (pvd_l_pt, _) = build_path_table(&bfs_order, &pt_num_of_dir, &dirs, false, false);
    let (pvd_m_pt, _) = build_path_table(&bfs_order, &pt_num_of_dir, &dirs, true, false);
    let (jol_l_pt, _) = build_path_table(&bfs_order, &pt_num_of_dir, &dirs, false, true);
    let (jol_m_pt, _) = build_path_table(&bfs_order, &pt_num_of_dir, &dirs, true, true);
    writer.write_all(&pvd_l_pt)?;
    writer.write_all(&pvd_m_pt)?;
    writer.write_all(&jol_l_pt)?;
    writer.write_all(&jol_m_pt)?;

    for &d_idx in &bfs_order {
        let ext = build_dir_extent(d_idx, &dirs, &files, false);
        writer.write_all(&ext)?;
    }
    for &d_idx in &bfs_order {
        let ext = build_dir_extent(d_idx, &dirs, &files, true);
        writer.write_all(&ext)?;
    }

    let mut processed = 0u64;
    for f_idx in ordered_files {
        ctx.check_point()?;
        let f = &files[f_idx];
        if f.size == 0 {
            continue;
        }
        let mut src = perf::open_sequential_read(&f.abs_path)?;
        let (written, _) = stream_copy_guarded(
            &mut src,
            Some(&mut writer),
            None,
            ctx,
            &mut processed,
            total_bytes,
            &f.orig_name,
        )?;
        let tail = (SECTOR_SIZE - (written % SECTOR_SIZE)) % SECTOR_SIZE;
        if tail > 0 {
            writer.write_all(&zeros[..tail as usize])?;
        }
    }

    writer.flush()?;
    drop(writer);

    let committed = atomic.commit()?;
    let final_path = if opts.split_volume_bytes > 0 {
        let parts = split_file_into_volumes(&committed, opts.split_volume_bytes)?;
        parts.into_iter().next().unwrap_or(committed)
    } else {
        committed
    };
    let output_bytes = fs::metadata(&final_path)?.len();
    remove_sources_if_requested(&opts.sources, opts.delete_source_after);

    Ok(CreateResult {
        output_path: final_path.to_string_lossy().into_owned(),
        entries_written: dirs.len().saturating_sub(1) + files.len(),
        input_bytes: total_bytes,
        output_bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::JobKind;
    use tempfile::tempdir;

    fn write_dir_record(
        out: &mut Vec<u8>,
        lba: u32,
        len: u32,
        is_dir: bool,
        id: &[u8],
    ) {
        let rec_len = 33 + id.len() + if (33 + id.len()) % 2 == 1 { 1 } else { 0 };
        let start = out.len();
        out.resize(start + rec_len, 0);
        out[start] = rec_len as u8;
        out[start + 2..start + 6].copy_from_slice(&lba.to_le_bytes());
        out[start + 6..start + 10].copy_from_slice(&lba.to_be_bytes());
        out[start + 10..start + 14].copy_from_slice(&len.to_le_bytes());
        out[start + 14..start + 18].copy_from_slice(&len.to_be_bytes());
        out[start + 25] = if is_dir { 0x02 } else { 0x00 };
        out[start + 32] = id.len() as u8;
        out[start + 33..start + 33 + id.len()].copy_from_slice(id);
    }

    fn build_minimal_pvd_iso(file_name: &[u8], payload: &[u8]) -> Vec<u8> {
        // Sectors: 0..16 system area, 16 PVD, 17 VD terminator, 18 root dir, 19 file payload
        let mut img = vec![0u8; 20 * 2048];
        let pvd = 16 * 2048;
        img[pvd] = 1;
        img[pvd + 1..pvd + 6].copy_from_slice(b"CD001");
        img[pvd + 6] = 1;
        // Root directory record at offset 156 (34 bytes) pointing to LBA 18
        img[pvd + 156] = 34;
        img[pvd + 158..pvd + 162].copy_from_slice(&18u32.to_le_bytes());
        img[pvd + 166..pvd + 170].copy_from_slice(&2048u32.to_le_bytes());
        img[pvd + 181] = 0x02;
        img[pvd + 188] = 1;

        let term = 17 * 2048;
        img[term] = 255;
        img[term + 1..term + 6].copy_from_slice(b"CD001");
        img[term + 6] = 1;

        let mut dir_bytes = Vec::new();
        write_dir_record(&mut dir_bytes, 18, 2048, true, &[0]);
        write_dir_record(&mut dir_bytes, 18, 2048, true, &[1]);
        write_dir_record(&mut dir_bytes, 19, payload.len() as u32, false, file_name);
        img[18 * 2048..18 * 2048 + dir_bytes.len()].copy_from_slice(&dir_bytes);
        img[19 * 2048..19 * 2048 + payload.len()].copy_from_slice(payload);
        img
    }

    #[test]
    fn iso_lists_previews_and_extracts_pvd_file() {
        let tmp = tempdir().unwrap();
        let iso_path = tmp.path().join("disc.iso");
        let bytes = build_minimal_pvd_iso(b"README.TXT;1", b"ArchivePeak ISO9660 verified!");
        fs::write(&iso_path, bytes).unwrap();

        let entries = IsoEngine
            .list(&iso_path, &SecurityLimits::default(), None)
            .expect("list iso");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].path, "README.TXT");

        let preview = IsoEngine
            .preview_entry(&iso_path, "README.TXT", &SecurityLimits::default(), None)
            .expect("preview iso");
        assert_eq!(
            preview.text_content.as_deref(),
            Some("ArchivePeak ISO9660 verified!")
        );

        let out_dir = tmp.path().join("extracted");
        let ctx = JobContext::standalone("test-iso", JobKind::Extract, "iso", std::sync::Arc::new(|_| {}));
        let res = IsoEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: iso_path.to_string_lossy().into_owned(),
                    output_dir: out_dir.to_string_lossy().into_owned(),
                    ..ExtractArchiveOptions::default()
                },
                &ctx,
            )
            .expect("extract iso");
        assert_eq!(res.entries_extracted, 1);
        assert_eq!(
            fs::read_to_string(out_dir.join("README.TXT")).unwrap(),
            "ArchivePeak ISO9660 verified!"
        );
    }

    #[test]
    fn iso_create_list_test_extract_joliet_unicode_roundtrip() {
        let tmp = tempdir().unwrap();
        let src_root = tmp.path().join("src_disc");
        let sub_dir = src_root.join("Dokumentasi");
        fs::create_dir_all(&sub_dir).unwrap();
        fs::write(src_root.join("ReadMe-Utama.txt"), b"Halo ISO 9660 + Joliet!").unwrap();
        let big_payload = vec![b'A'; 4096 + 137];
        fs::write(sub_dir.join("Laporan Keuangan 2026.txt"), &big_payload).unwrap();

        let iso_out = tmp.path().join("release-v1.iso");
        let ctx_c = JobContext::standalone("iso-c", JobKind::Create, "iso", std::sync::Arc::new(|_| {}));
        let created = IsoEngine
            .create(
                &CreateArchiveOptions {
                    sources: vec![src_root.to_string_lossy().into_owned()],
                    output_path: iso_out.to_string_lossy().into_owned(),
                    format: ArchiveFormatKind::Iso,
                    level: 0,
                    method: crate::engine::CompressionMethod::Store,
                    threads: 0,
                    include_patterns: vec![],
                    exclude_patterns: vec![],
                    ignore_hidden: false,
                    delete_source_after: false,
                    password: None,
                    encrypt_filenames: false,
                    solid_archive: false,
                    dictionary_size_mb: 0,
                    split_volume_bytes: 0,
                },
                &ctx_c,
            )
            .expect("create iso");
        assert!(created.output_bytes >= 20 * 2048);

        let entries = IsoEngine
            .list(&iso_out, &SecurityLimits::default(), None)
            .expect("list created iso");
        assert!(entries.iter().any(|e| e.path.ends_with("ReadMe-Utama.txt")));
        assert!(entries
            .iter()
            .any(|e| e.path.ends_with("Dokumentasi/Laporan Keuangan 2026.txt") && e.size == big_payload.len() as u64));

        let ctx_t = JobContext::standalone("iso-t", JobKind::Test, "iso", std::sync::Arc::new(|_| {}));
        let tested = IsoEngine
            .test_integrity(&iso_out, &SecurityLimits::default(), &ctx_t, None)
            .expect("test iso integrity");
        assert!(tested.ok);

        let ext_dir = tmp.path().join("extracted_iso");
        let ctx_e = JobContext::standalone("iso-e", JobKind::Extract, "iso", std::sync::Arc::new(|_| {}));
        IsoEngine
            .extract(
                &ExtractArchiveOptions {
                    archive_path: iso_out.to_string_lossy().into_owned(),
                    output_dir: ext_dir.to_string_lossy().into_owned(),
                    ..ExtractArchiveOptions::default()
                },
                &ctx_e,
            )
            .expect("extract created iso");

        assert_eq!(
            fs::read(ext_dir.join("src_disc/Dokumentasi/Laporan Keuangan 2026.txt")).unwrap(),
            big_payload
        );
    }
}
