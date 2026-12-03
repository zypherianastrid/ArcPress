use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use crate::engine::io_helpers::AtomicOutputFile;
use crate::error::ArchiveError;

/// Returns true if `path` ends with a multi-volume numeric part extension like `.001`.
pub fn is_split_volume_path(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    ext.len() == 3 && ext.chars().all(|c| c.is_ascii_digit())
}

/// Strips a `.001` split volume suffix so underlying format (e.g. `.7z`, `.zip`, `.tar.zst`) can be inferred.
pub fn strip_split_suffix(path: &Path) -> PathBuf {
    if is_split_volume_path(path) {
        if let Some(stem) = path.file_stem() {
            return path.with_file_name(stem);
        }
    }
    path.to_path_buf()
}

/// Discovers ordered volume files (`base.001`, `base.002`, ...) from any part or base path.
pub fn discover_volume_parts(first_part_or_base: &Path) -> Result<Vec<PathBuf>, ArchiveError> {
    let base = if is_split_volume_path(first_part_or_base) {
        strip_split_suffix(first_part_or_base)
    } else {
        first_part_or_base.to_path_buf()
    };

    let base_str = base.to_string_lossy();
    let mut parts = Vec::new();
    for idx in 1..=999 {
        let candidate = PathBuf::from(format!("{base_str}.{idx:03}"));
        if candidate.exists() {
            parts.push(candidate);
        } else {
            break;
        }
    }

    if parts.is_empty() {
        return Err(ArchiveError::InvalidPath(format!(
            "No split volume parts found for {}",
            first_part_or_base.display()
        )));
    }
    Ok(parts)
}

/// Virtual `Read + Seek` stream spanning sequential multi-volume archive files (`.001`, `.002`, ...).
pub struct MultiVolumeReader {
    parts: Vec<(File, u64, u64)>, // (file, len, cursor)
    ends: Vec<u64>,               // cumulative end offsets for O(log N) lookup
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

        let mut parts = Vec::with_capacity(paths.len());
        let mut ends = Vec::with_capacity(paths.len());
        let mut total_len = 0u64;
        for p in paths {
            let f = File::open(&p)?;
            let len = f.metadata()?.len();
            total_len = total_len.saturating_add(len);
            parts.push((f, len, 0));
            ends.push(total_len);
        }

        Ok(Self {
            parts,
            ends,
            total_len,
            pos: 0,
        })
    }

    pub fn total_len(&self) -> u64 {
        self.total_len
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
}
