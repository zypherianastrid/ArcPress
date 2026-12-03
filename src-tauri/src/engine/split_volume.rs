use std::fs::{self, File};
use std::io::{self, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use crate::engine::io_helpers::AtomicOutputFile;
use crate::error::ArchiveError;

/// Returns true if `path` ends with a numeric multi-volume extension (`.001`..`.9999`).
pub fn is_numeric_split_path(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    (3..=4).contains(&ext.len()) && ext.bytes().all(|b| b.is_ascii_digit())
}

/// Returns true if `path` ends with a PKZIP split part extension like `.z01`, `.z02`, `.Z01`.
pub fn is_pkzip_split_part(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    let b = ext.as_bytes();
    (3..=4).contains(&b.len())
        && (b[0] == b'z' || b[0] == b'Z')
        && b[1..].iter().all(|c| c.is_ascii_digit())
}

/// Returns true if `path` is a `.zip` file that has a companion `.z01` / `.Z01` split part.
pub fn has_pkzip_split_siblings(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    if !ext.eq_ignore_ascii_case("zip") {
        return false;
    }
    path.with_extension("z01").is_file() || path.with_extension("Z01").is_file()
}

/// Returns true if `path` ends with a multi-volume split part extension (`.001`-`.9999` or `.z01`+).
pub fn is_split_volume_path(path: &Path) -> bool {
    is_numeric_split_path(path) || is_pkzip_split_part(path)
}

/// Returns true if `path` is part of a split archive (either `.001`, `.z01`, or `.zip` with `.z01`).
pub fn is_split_or_multidisk_zip(path: &Path) -> bool {
    is_split_volume_path(path) || has_pkzip_split_siblings(path)
}

/// Strips a `.001` split suffix or maps `.z01` -> `.zip` so underlying format can be inferred.
pub fn strip_split_suffix(path: &Path) -> PathBuf {
    if is_numeric_split_path(path) {
        if let Some(stem) = path.file_stem() {
            return path.with_file_name(stem);
        }
    } else if is_pkzip_split_part(path) {
        return path.with_extension("zip");
    }
    path.to_path_buf()
}

/// Discovers ordered PKZIP split volume parts (`name.z01`, `name.z02`, ..., `name.zip`).
pub fn discover_pkzip_split_parts(path: &Path) -> Result<Vec<PathBuf>, ArchiveError> {
    let zip_path = if is_pkzip_split_part(path) {
        let lower_zip = path.with_extension("zip");
        if lower_zip.is_file() {
            lower_zip
        } else {
            let upper_zip = path.with_extension("ZIP");
            if upper_zip.is_file() {
                upper_zip
            } else {
                lower_zip
            }
        }
    } else if path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("zip"))
    {
        path.to_path_buf()
    } else {
        return Err(ArchiveError::InvalidPath(format!(
            "Not a PKZIP split archive path: {}",
            path.display()
        )));
    };

    let mut parts = Vec::new();
    for idx in 1..=999 {
        let low = zip_path.with_extension(format!("z{idx:02}"));
        if low.is_file() {
            parts.push(low);
            continue;
        }
        let up = zip_path.with_extension(format!("Z{idx:02}"));
        if up.is_file() {
            parts.push(up);
            continue;
        }
        break;
    }

    if parts.is_empty() {
        return Err(ArchiveError::InvalidPath(format!(
            "First PKZIP split part (.z01) is missing for {}",
            path.display()
        )));
    }
    if is_pkzip_split_part(path) && !parts.iter().any(|p| p == path) {
        return Err(ArchiveError::InvalidPath(format!(
            "Missing earlier PKZIP split volume(s) before {}",
            path.display()
        )));
    }
    if !zip_path.is_file() {
        return Err(ArchiveError::InvalidPath(format!(
            "Final PKZIP split volume (.zip) is missing: {}",
            zip_path.display()
        )));
    }
    parts.push(zip_path);
    Ok(parts)
}

/// Discovers ordered volume files (`base.001`, `base.002`, ...) from any part or base path.
pub fn discover_volume_parts(first_part_or_base: &Path) -> Result<Vec<PathBuf>, ArchiveError> {
    if is_pkzip_split_part(first_part_or_base) || has_pkzip_split_siblings(first_part_or_base) {
        return discover_pkzip_split_parts(first_part_or_base);
    }

    let width = if is_numeric_split_path(first_part_or_base) {
        first_part_or_base
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.len())
            .unwrap_or(3)
    } else {
        3
    };
    let base = if is_numeric_split_path(first_part_or_base) {
        strip_split_suffix(first_part_or_base)
    } else {
        first_part_or_base.to_path_buf()
    };

    let base_str = base.to_string_lossy();
    let mut parts = Vec::new();
    for idx in 1..=9999 {
        let candidate = PathBuf::from(format!("{base_str}.{idx:0>width$}", width = width));
        if candidate.is_file() {
            parts.push(candidate);
        } else {
            break;
        }
    }

    if parts.is_empty()
        || (is_numeric_split_path(first_part_or_base)
            && !parts.iter().any(|p| p == first_part_or_base))
    {
        return Err(ArchiveError::InvalidPath(format!(
            "First or intermediate split volume part (.{:0>width$}) is missing for {}",
            1,
            first_part_or_base.display(),
            width = width
        )));
    }
    Ok(parts)
}

/// Virtual `Read + Seek` stream spanning sequential multi-volume archive files (`.001`, `.002`, ...).
pub struct MultiVolumeReader {
    parts: Vec<(File, u64, u64)>, // (file, len, cursor)
    ends: Vec<u64>,               // cumulative end offsets for O(log N) lookup
    lengths: Vec<u64>,
    total_len: u64,
    pos: u64,
}

impl MultiVolumeReader {
    pub fn open(path: &Path) -> Result<Self, ArchiveError> {
        let paths = if is_split_volume_path(path) {
            discover_volume_parts(path)?
        } else {
            vec![path.to_path_buf()]
        };
        Self::open_paths(paths)
    }

    pub fn open_paths(paths: Vec<PathBuf>) -> Result<Self, ArchiveError> {
        let mut parts = Vec::with_capacity(paths.len());
        let mut ends = Vec::with_capacity(paths.len());
        let mut lengths = Vec::with_capacity(paths.len());
        let mut total_len = 0u64;
        for p in paths {
            let f = File::open(&p)?;
            let len = f.metadata()?.len();
            total_len = total_len.saturating_add(len);
            parts.push((f, len, 0));
            ends.push(total_len);
            lengths.push(len);
        }

        Ok(Self {
            parts,
            ends,
            lengths,
            total_len,
            pos: 0,
        })
    }

    pub fn total_len(&self) -> u64 {
        self.total_len
    }

    pub fn part_lengths(&self) -> &[u64] {
        &self.lengths
    }
}

/// Stream adapter normalizing PKZIP multi-disk offsets (`.z01` + `.z02` + `.zip`) into a flat
/// single-disk virtual stream without copying multi-GB payloads to a temporary archive.
pub struct SplitZipReader {
    mv: MultiVolumeReader,
    cd_global_start: u64,
    tail_buf: Vec<u8>,
    pos: u64,
    total_len: u64,
}

impl SplitZipReader {
    pub fn open(path: &Path) -> Result<Self, ArchiveError> {
        let paths = discover_pkzip_split_parts(path)?;
        let last_zip = paths
            .last()
            .cloned()
            .ok_or_else(|| ArchiveError::IntegrityFailed("Empty split ZIP".into()))?;
        let mut mv = MultiVolumeReader::open_paths(paths)?;
        let total_len = mv.total_len();

        let mut disk_starts = Vec::with_capacity(mv.part_lengths().len());
        let mut acc = 0u64;
        for &len in mv.part_lengths() {
            disk_starts.push(acc);
            acc = acc.saturating_add(len);
        }

        // Locate EOCD (`PK\x05\x06`) in the final `.zip` volume tail
        let last_len = fs::metadata(&last_zip)?.len();
        let search_len = last_len.min(65_557) as usize;
        let mut search_buf = vec![0u8; search_len];
        {
            let mut zf = BufReader::new(File::open(&last_zip)?);
            zf.seek(SeekFrom::End(-(search_len as i64)))?;
            zf.read_exact(&mut search_buf)?;
        }

        let eocd_rel_search = (0..=search_len.saturating_sub(22))
            .rev()
            .find(|&i| &search_buf[i..i + 4] == b"PK\x05\x06" && {
                let comment_len =
                    u16::from_le_bytes([search_buf[i + 20], search_buf[i + 21]]) as usize;
                i + 22 + comment_len == search_len
            })
            .ok_or_else(|| {
                ArchiveError::IntegrityFailed(
                    "Invalid split ZIP: End of Central Directory not found".into(),
                )
            })?;

        let raw_cd_disk = u16::from_le_bytes([
            search_buf[eocd_rel_search + 6],
            search_buf[eocd_rel_search + 7],
        ]);
        let raw_cd_off = u32::from_le_bytes([
            search_buf[eocd_rel_search + 16],
            search_buf[eocd_rel_search + 17],
            search_buf[eocd_rel_search + 18],
            search_buf[eocd_rel_search + 19],
        ]) as u64;

        let mut cd_disk = raw_cd_disk as u32;
        let mut cd_off_in_disk = raw_cd_off;

        // Check Zip64 EOCD Locator immediately before EOCD if present
        let zip64_loc_rel = eocd_rel_search.checked_sub(20).and_then(|loc_pos| {
            if &search_buf[loc_pos..loc_pos + 4] == b"PK\x06\x07" {
                Some(loc_pos)
            } else {
                None
            }
        });
        if let Some(loc_pos) = zip64_loc_rel {
            let z64_eocd_disk = u32::from_le_bytes(
                search_buf[loc_pos + 4..loc_pos + 8].try_into().unwrap(),
            );
            let z64_eocd_rel_off = u64::from_le_bytes(
                search_buf[loc_pos + 8..loc_pos + 16].try_into().unwrap(),
            );
            if let Some(&z64_disk_start) = disk_starts.get(z64_eocd_disk as usize) {
                let z64_eocd_global = z64_disk_start.saturating_add(z64_eocd_rel_off);
                let mut z64_hdr = [0u8; 56];
                mv.seek(SeekFrom::Start(z64_eocd_global))?;
                mv.read_exact(&mut z64_hdr)?;
                if &z64_hdr[..4] == b"PK\x06\x06" {
                    cd_disk = u32::from_le_bytes(z64_hdr[20..24].try_into().unwrap());
                    cd_off_in_disk = u64::from_le_bytes(z64_hdr[48..56].try_into().unwrap());
                }
            }
        }

        let cd_disk_start = *disk_starts.get(cd_disk as usize).ok_or_else(|| {
            ArchiveError::IntegrityFailed(format!(
                "Invalid split ZIP: central directory disk {cd_disk} missing"
            ))
        })?;
        let cd_global_start = cd_disk_start.saturating_add(cd_off_in_disk);
        if cd_global_start > total_len {
            return Err(ArchiveError::IntegrityFailed(
                "Invalid split ZIP central directory offset".into(),
            ));
        }

        let tail_len = (total_len - cd_global_start) as usize;
        if tail_len > 64 * 1024 * 1024 {
            return Err(ArchiveError::IntegrityFailed(
                "Split ZIP central directory exceeds 64 MiB limit".into(),
            ));
        }
        let mut tail_buf = vec![0u8; tail_len];
        mv.seek(SeekFrom::Start(cd_global_start))?;
        mv.read_exact(&mut tail_buf)?;

        let eocd_tail_pos = tail_len - (search_len - eocd_rel_search);
        // Normalize all Central Directory headers
        let mut cursor = 0usize;
        while cursor + 46 <= eocd_tail_pos && &tail_buf[cursor..cursor + 4] == b"PK\x01\x02" {
            let usize32 = u32::from_le_bytes(tail_buf[cursor + 24..cursor + 28].try_into().unwrap());
            let csize32 = u32::from_le_bytes(tail_buf[cursor + 20..cursor + 24].try_into().unwrap());
            let name_len =
                u16::from_le_bytes(tail_buf[cursor + 28..cursor + 30].try_into().unwrap()) as usize;
            let extra_len =
                u16::from_le_bytes(tail_buf[cursor + 30..cursor + 32].try_into().unwrap()) as usize;
            let cmt_len =
                u16::from_le_bytes(tail_buf[cursor + 32..cursor + 34].try_into().unwrap()) as usize;
            let mut disk_num =
                u16::from_le_bytes(tail_buf[cursor + 34..cursor + 36].try_into().unwrap()) as u32;
            let mut rel_off =
                u32::from_le_bytes(tail_buf[cursor + 42..cursor + 46].try_into().unwrap()) as u64;

            let extra_start = cursor + 46 + name_len;
            let extra_end = (extra_start + extra_len).min(tail_buf.len());
            let mut z64_off_pos: Option<usize> = None;
            let mut z64_disk_pos: Option<usize> = None;

            if (disk_num == 0xFFFF || rel_off == 0xFFFF_FFFF) && extra_start < extra_end {
                let mut ex = extra_start;
                while ex + 4 <= extra_end {
                    let eid = u16::from_le_bytes([tail_buf[ex], tail_buf[ex + 1]]);
                    let esize = u16::from_le_bytes([tail_buf[ex + 2], tail_buf[ex + 3]]) as usize;
                    let edata = ex + 4;
                    let enext = (edata + esize).min(extra_end);
                    if eid == 0x0001 {
                        let mut p = edata;
                        if usize32 == 0xFFFF_FFFF && p + 8 <= enext {
                            p += 8;
                        }
                        if csize32 == 0xFFFF_FFFF && p + 8 <= enext {
                            p += 8;
                        }
                        if rel_off == 0xFFFF_FFFF && p + 8 <= enext {
                            rel_off = u64::from_le_bytes(tail_buf[p..p + 8].try_into().unwrap());
                            z64_off_pos = Some(p);
                            p += 8;
                        }
                        if disk_num == 0xFFFF && p + 4 <= enext {
                            disk_num = u32::from_le_bytes(tail_buf[p..p + 4].try_into().unwrap());
                            z64_disk_pos = Some(p);
                        }
                        break;
                    }
                    ex = enext;
                }
            }

            let disk_base = *disk_starts.get(disk_num as usize).ok_or_else(|| {
                ArchiveError::IntegrityFailed(format!(
                    "Missing split ZIP disk part for disk #{disk_num}"
                ))
            })?;
            let global_off = disk_base.saturating_add(rel_off);

            tail_buf[cursor + 34..cursor + 36].copy_from_slice(&0u16.to_le_bytes());
            if let Some(p) = z64_disk_pos {
                tail_buf[p..p + 4].copy_from_slice(&0u32.to_le_bytes());
            }
            if let Some(p) = z64_off_pos {
                tail_buf[p..p + 8].copy_from_slice(&global_off.to_le_bytes());
            } else if global_off <= u32::MAX as u64 {
                tail_buf[cursor + 42..cursor + 46]
                    .copy_from_slice(&(global_off as u32).to_le_bytes());
            } else {
                return Err(ArchiveError::IntegrityFailed(
                    "Split ZIP offset >4GB without Zip64 extra field".into(),
                ));
            }

            cursor += 46 + name_len + extra_len + cmt_len;
        }

        // Normalize EOCD disk numbers and central directory offset
        let total_entries_bytes = [tail_buf[eocd_tail_pos + 10], tail_buf[eocd_tail_pos + 11]];
        tail_buf[eocd_tail_pos + 4..eocd_tail_pos + 6].copy_from_slice(&0u16.to_le_bytes());
        tail_buf[eocd_tail_pos + 6..eocd_tail_pos + 8].copy_from_slice(&0u16.to_le_bytes());
        tail_buf[eocd_tail_pos + 8..eocd_tail_pos + 10].copy_from_slice(&total_entries_bytes);
        if cd_global_start <= u32::MAX as u64 {
            tail_buf[eocd_tail_pos + 16..eocd_tail_pos + 20]
                .copy_from_slice(&(cd_global_start as u32).to_le_bytes());
        }

        // Normalize Zip64 EOCD & Locator if present inside tail_buf
        if let Some(loc_off_in_tail) = eocd_tail_pos.checked_sub(20) {
            if &tail_buf[loc_off_in_tail..loc_off_in_tail + 4] == b"PK\x06\x07" {
                let z64_disk = u32::from_le_bytes(
                    tail_buf[loc_off_in_tail + 4..loc_off_in_tail + 8]
                        .try_into()
                        .unwrap(),
                );
                let z64_rel = u64::from_le_bytes(
                    tail_buf[loc_off_in_tail + 8..loc_off_in_tail + 16]
                        .try_into()
                        .unwrap(),
                );
                let z64_global = disk_starts
                    .get(z64_disk as usize)
                    .copied()
                    .unwrap_or(0)
                    .saturating_add(z64_rel);
                tail_buf[loc_off_in_tail + 4..loc_off_in_tail + 8]
                    .copy_from_slice(&0u32.to_le_bytes());
                tail_buf[loc_off_in_tail + 8..loc_off_in_tail + 16]
                    .copy_from_slice(&z64_global.to_le_bytes());
                tail_buf[loc_off_in_tail + 16..loc_off_in_tail + 20]
                    .copy_from_slice(&1u32.to_le_bytes());
                if let Some(z64_tail_off) = z64_global.checked_sub(cd_global_start) {
                    let zi = z64_tail_off as usize;
                    if zi + 56 <= tail_len && &tail_buf[zi..zi + 4] == b"PK\x06\x06" {
                        let tot = tail_buf[zi + 32..zi + 40].to_vec();
                        tail_buf[zi + 16..zi + 20].copy_from_slice(&0u32.to_le_bytes());
                        tail_buf[zi + 20..zi + 24].copy_from_slice(&0u32.to_le_bytes());
                        tail_buf[zi + 24..zi + 32].copy_from_slice(&tot);
                        tail_buf[zi + 48..zi + 56].copy_from_slice(&cd_global_start.to_le_bytes());
                    }
                }
            }
        }

        mv.seek(SeekFrom::Start(0))?;
        Ok(Self {
            mv,
            cd_global_start,
            tail_buf,
            pos: 0,
            total_len,
        })
    }

    pub fn total_len(&self) -> u64 {
        self.total_len
    }
}

impl Read for SplitZipReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.total_len || buf.is_empty() {
            return Ok(0);
        }
        if self.pos < self.cd_global_start {
            let max_mv = (self.cd_global_start - self.pos).min(buf.len() as u64) as usize;
            let n = self.mv.read(&mut buf[..max_mv])?;
            self.pos += n as u64;
            return Ok(n);
        }
        let tail_off = (self.pos - self.cd_global_start) as usize;
        let avail = self.tail_buf.len().saturating_sub(tail_off);
        let to_copy = avail.min(buf.len());
        buf[..to_copy].copy_from_slice(&self.tail_buf[tail_off..tail_off + to_copy]);
        self.pos += to_copy as u64;
        Ok(to_copy)
    }
}

impl Seek for SplitZipReader {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        let next: i128 = match style {
            SeekFrom::Start(n) => n as i128,
            SeekFrom::Current(d) => self.pos as i128 + d as i128,
            SeekFrom::End(d) => self.total_len as i128 + d as i128,
        };
        if next < 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Negative seek position",
            ));
        }
        let next_u64 = (next as u64).min(self.total_len);
        self.pos = next_u64;
        if next_u64 < self.cd_global_start {
            self.mv.seek(SeekFrom::Start(next_u64))?;
        }
        Ok(next_u64)
    }
}

/// Unified seekable stream for single ZIP, `.zip.001` split ZIP, and PKZIP `.z01`+`.zip` sets.
pub enum ZipStreamReader {
    Multi(MultiVolumeReader),
    SplitZip(SplitZipReader),
}

impl ZipStreamReader {
    pub fn open(path: &Path) -> Result<Self, ArchiveError> {
        if is_pkzip_split_part(path) || has_pkzip_split_siblings(path) {
            Ok(Self::SplitZip(SplitZipReader::open(path)?))
        } else {
            Ok(Self::Multi(MultiVolumeReader::open(path)?))
        }
    }

    pub fn total_len(&self) -> u64 {
        match self {
            Self::Multi(mv) => mv.total_len(),
            Self::SplitZip(sz) => sz.total_len(),
        }
    }
}

impl Read for ZipStreamReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::Multi(mv) => mv.read(buf),
            Self::SplitZip(sz) => sz.read(buf),
        }
    }
}

impl Seek for ZipStreamReader {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        match self {
            Self::Multi(mv) => mv.seek(pos),
            Self::SplitZip(sz) => sz.seek(pos),
        }
    }
}

impl Read for MultiVolumeReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() || self.pos >= self.total_len {
            return Ok(0);
        }

        // [OPTIMASI-05] Binary search part index and avoid redundant seek syscalls during sequential reads
        let idx = self.ends.partition_point(|&end| end <= self.pos);
        if idx >= self.parts.len() {
            return Ok(0);
        }
        let start = if idx == 0 { 0 } else { self.ends[idx - 1] };
        let local_offset = self.pos - start;
        let (file, len, cursor) = &mut self.parts[idx];
        if *cursor != local_offset {
            file.seek(SeekFrom::Start(local_offset))?;
            *cursor = local_offset;
        }
        let max_in_part = (*len - local_offset).min(buf.len() as u64) as usize;
        let n = file.read(&mut buf[..max_in_part])?;
        *cursor += n as u64;
        self.pos += n as u64;
        Ok(n)
    }
}

impl Seek for MultiVolumeReader {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        let next: i128 = match style {
            SeekFrom::Start(v) => v as i128,
            SeekFrom::Current(delta) => self.pos as i128 + delta as i128,
            SeekFrom::End(delta) => self.total_len as i128 + delta as i128,
        };
        if next < 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Seek before start of multi-volume stream",
            ));
        }
        self.pos = (next as u64).min(self.total_len);
        Ok(self.pos)
    }
}

/// Splits a completed archive file atomically into `.001`, `.002`, ... volumes of `part_size_bytes`
/// and removes the unsplit temporary file once all parts are committed.
pub fn split_file_into_volumes(
    source_archive: &Path,
    part_size_bytes: u64,
) -> Result<Vec<PathBuf>, ArchiveError> {
    if part_size_bytes == 0 {
        return Ok(vec![source_archive.to_path_buf()]);
    }
    let total = fs::metadata(source_archive)?.len();
    if total <= part_size_bytes {
        let first_part = PathBuf::from(format!("{}.001", source_archive.to_string_lossy()));
        if first_part.exists() {
            let _ = fs::remove_file(&first_part);
        }
        fs::rename(source_archive, &first_part)?;
        return Ok(vec![first_part]);
    }

    let mut reader = io::BufReader::new(File::open(source_archive)?);
    let mut part_paths = Vec::new();
    let mut buf = [0u8; 64 * 1024];
    let mut idx = 1usize;

    let write_res: Result<(), ArchiveError> = (|| {
        loop {
            let part_path = PathBuf::from(format!("{}.{:03}", source_archive.to_string_lossy(), idx));
            let (atomic, mut out) = AtomicOutputFile::create(&part_path)?;
            let mut written_in_part = 0u64;

            while written_in_part < part_size_bytes {
                let to_read = (part_size_bytes - written_in_part).min(buf.len() as u64) as usize;
                let n = reader.read(&mut buf[..to_read])?;
                if n == 0 {
                    break;
                }
                out.write_all(&buf[..n])?;
                written_in_part += n as u64;
            }

            out.flush()?;
            drop(out);

            if written_in_part == 0 {
                drop(atomic);
                break;
            }

            let committed = atomic.commit()?;
            part_paths.push(committed);
            idx += 1;
        }
        Ok(())
    })();

    if let Err(err) = write_res {
        // [OPTIMASI-05] Roll back already-committed partial volumes if splitting fails mid-way
        for p in &part_paths {
            let _ = fs::remove_file(p);
        }
        return Err(err);
    }

    drop(reader);
    let _ = fs::remove_file(source_archive);
    Ok(part_paths)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn splits_and_reads_back_via_multivolume_reader() {
        let tmp = TempDir::new().unwrap();
        let src = tmp.path().join("payload.bin");
        let original: Vec<u8> = (0..5000).map(|i| (i % 251) as u8).collect();
        fs::write(&src, &original).unwrap();

        let parts = split_file_into_volumes(&src, 1500).expect("split");
        assert_eq!(parts.len(), 4);
        assert!(parts[0].to_string_lossy().ends_with(".001"));
        assert!(!src.exists());

        let mut reader = MultiVolumeReader::open(&parts[0]).expect("open multi-volume");
        assert_eq!(reader.total_len(), 5000);

        let mut reassembled = Vec::new();
        reader.read_to_end(&mut reassembled).unwrap();
        assert_eq!(reassembled, original);

        // Seek across volume boundaries
        reader.seek(SeekFrom::Start(1498)).unwrap();
        let mut slice = [0u8; 6];
        reader.read_exact(&mut slice).unwrap();
        assert_eq!(&slice, &original[1498..1504]);
    }

    #[test]
    fn discovers_parts_from_arbitrary_part_and_handles_pkzip_split() {
        let tmp = TempDir::new().unwrap();
        let src = tmp.path().join("bundle.bin");
        let original: Vec<u8> = (0..4000).map(|i| (i % 241) as u8).collect();
        fs::write(&src, &original).unwrap();
        let parts = split_file_into_volumes(&src, 1500).expect("split");

        // Opening from .002 discovers all parts [.001, .002, .003]
        let mut reader = MultiVolumeReader::open(&parts[1]).expect("open from part 002");
        assert_eq!(reader.total_len(), 4000);
        let mut out = Vec::new();
        reader.read_to_end(&mut out).unwrap();
        assert_eq!(out, original);

        // Missing .001 when opening .002 fails cleanly
        fs::remove_file(&parts[0]).unwrap();
        assert!(MultiVolumeReader::open(&parts[1]).is_err());

        // PKZIP .z01 / .z02 detection & discovery
        let z01 = tmp.path().join("archive.z01");
        let z02 = tmp.path().join("archive.z02");
        let zip_last = tmp.path().join("archive.zip");
        fs::write(&z01, b"part1").unwrap();
        fs::write(&z02, b"part2").unwrap();
        fs::write(&zip_last, b"part3").unwrap();
        let pk_parts = discover_pkzip_split_parts(&z02).expect("discover from .z02");
        assert_eq!(pk_parts, vec![z01.clone(), z02.clone(), zip_last.clone()]);
        assert_eq!(
            discover_pkzip_split_parts(&zip_last).expect("discover from .zip"),
            vec![z01, z02, zip_last]
        );
    }
}
