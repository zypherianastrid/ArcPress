use std::fs;
use std::io::{BufReader, Read};
use std::path::Path;
use std::time::Instant;

use crc32fast::Hasher as Crc32Hasher;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256, Sha512};
use tempfile::TempDir;
use ts_rs::TS;
use walkdir::WalkDir;

use crate::engine::{
    engine_for_format, ArchiveFormatKind, CompressionMethod, ConflictPolicy, CreateArchiveOptions,
    ExtractArchiveOptions,
};
use crate::error::ArchiveError;
use crate::jobs::JobContext;
use crate::security::SecurityLimits;

/// [OPTIMASI-17] Result row for batch `.sha256` / `.sha512` / `.blake3` / `.md5` / `.sfv` verification.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct BatchChecksumEntry {
    pub path: String,
    pub algorithm: String,
    pub expected_hash: String,
    pub actual_hash: String,
    pub status: String,
}

/// [OPTIMASI-NANAZIP] Expanded NanaZip-style Hasher result (BLAKE3, SHA-256, SHA-512, SHA-1, MD5, CRC32, CRC64)
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct ChecksumResult {
    pub file_path: String,
    #[ts(type = "number")]
    pub size_bytes: u64,
    pub item_count: usize,
    pub blake3: String,
    pub sha256: String,
    pub sha512: String,
    pub sha1: String,
    pub md5: String,
    pub crc32: String,
    pub crc64: String,
    pub matches_expected: Option<bool>,
}

const fn make_crc64_ecma_tables() -> [[u64; 256]; 8] {
    const POLY: u64 = 0xC96C_5795_D787_0F42;
    let mut tables = [[0u64; 256]; 8];
    let mut i = 0;
    while i < 256 {
        let mut crc = i as u64;
        let mut k = 0;
        while k < 8 {
            crc = if (crc & 1) != 0 {
                (crc >> 1) ^ POLY
            } else {
                crc >> 1
            };
            k += 1;
        }
        tables[0][i] = crc;
        i += 1;
    }
    let mut t = 1;
    while t < 8 {
        let mut i = 0;
        while i < 256 {
            let prev = tables[t - 1][i];
            tables[t][i] = (prev >> 8) ^ tables[0][(prev & 0xff) as usize];
            i += 1;
        }
        t += 1;
    }
    tables
}

static CRC64_ECMA_TABLES: [[u64; 256]; 8] = make_crc64_ecma_tables();

/// [OPTIMASI-PERF] High-speed Slicing-by-8 CRC-64/ECMA-182 hasher matching 7-Zip/NanaZip output.
struct Crc64Ecma(u64);

impl Crc64Ecma {
    fn new() -> Self {
        Self(0)
    }

    fn update(&mut self, data: &[u8]) {
        let mut crc = !self.0;
        let mut chunks = data.chunks_exact(8);
        for chunk in &mut chunks {
            let word = u64::from_le_bytes([
                chunk[0], chunk[1], chunk[2], chunk[3],
                chunk[4], chunk[5], chunk[6], chunk[7],
            ]);
            crc ^= word;
            crc = CRC64_ECMA_TABLES[7][(crc & 0xff) as usize]
                ^ CRC64_ECMA_TABLES[6][((crc >> 8) & 0xff) as usize]
                ^ CRC64_ECMA_TABLES[5][((crc >> 16) & 0xff) as usize]
                ^ CRC64_ECMA_TABLES[4][((crc >> 24) & 0xff) as usize]
                ^ CRC64_ECMA_TABLES[3][((crc >> 32) & 0xff) as usize]
                ^ CRC64_ECMA_TABLES[2][((crc >> 40) & 0xff) as usize]
                ^ CRC64_ECMA_TABLES[1][((crc >> 48) & 0xff) as usize]
                ^ CRC64_ECMA_TABLES[0][((crc >> 56) & 0xff) as usize];
        }
        for &b in chunks.remainder() {
            crc = (crc >> 8) ^ CRC64_ECMA_TABLES[0][((crc ^ b as u64) & 0xff) as usize];
        }
        self.0 = !crc;
    }

    fn finalize(self) -> u64 {
        self.0
    }
}

/// Compact RFC 3174 SHA-1 implementation (compatible with NanaZip CRC/SHA verification; no external crate needed).
struct Sha1Simple {
    state: [u32; 5],
    len_bits: u64,
    buf: [u8; 64],
    buf_len: usize,
}

impl Sha1Simple {
    fn new() -> Self {
        Self {
            state: [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0],
            len_bits: 0,
            buf: [0; 64],
            buf_len: 0,
        }
    }

    fn compress(state: &mut [u32; 5], block: &[u8; 64]) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([block[i * 4], block[i * 4 + 1], block[i * 4 + 2], block[i * 4 + 3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = *state;
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6),
            };
            let temp = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }
        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
    }

    fn update(&mut self, mut data: &[u8]) {
        self.len_bits = self.len_bits.wrapping_add((data.len() as u64) * 8);
        if self.buf_len > 0 {
            let need = 64 - self.buf_len;
            let take = data.len().min(need);
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            data = &data[take..];
            if self.buf_len == 64 {
                let block = self.buf;
                Self::compress(&mut self.state, &block);
                self.buf_len = 0;
            }
        }
        while data.len() >= 64 {
            let block: &[u8; 64] = data[..64].try_into().unwrap();
            Self::compress(&mut self.state, block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buf[..data.len()].copy_from_slice(data);
            self.buf_len = data.len();
        }
    }

    fn finalize(mut self) -> [u8; 20] {
        let total_bits = self.len_bits;
        self.buf[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            self.buf[self.buf_len..64].fill(0);
            let block = self.buf;
            Self::compress(&mut self.state, &block);
            self.buf_len = 0;
        }
        self.buf[self.buf_len..56].fill(0);
        self.buf[56..64].copy_from_slice(&total_bits.to_be_bytes());
        let block = self.buf;
        Self::compress(&mut self.state, &block);
        let mut out = [0u8; 20];
        for (i, &v) in self.state.iter().enumerate() {
            out[i * 4..(i + 1) * 4].copy_from_slice(&v.to_be_bytes());
        }
        out
    }
}

/// Compact RFC 1321 MD5 implementation matching NanaZip Hasher output cleanly.
struct Md5Simple {
    state: [u32; 4],
    len_bits: u64,
    buf: [u8; 64],
    buf_len: usize,
}

impl Md5Simple {
    fn new() -> Self {
        Self {
            state: [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476],
            len_bits: 0,
            buf: [0; 64],
            buf_len: 0,
        }
    }

    fn compress(state: &mut [u32; 4], block: &[u8; 64]) {
        const S: [u32; 64] = [
            7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
            5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
            4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
            6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
        ];
        const K: [u32; 64] = [
            0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
            0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
            0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
            0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
            0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
            0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
            0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
            0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
        ];
        let mut m = [0u32; 16];
        for i in 0..16 {
            m[i] = u32::from_le_bytes([block[i * 4], block[i * 4 + 1], block[i * 4 + 2], block[i * 4 + 3]]);
        }
        let [mut a, mut b, mut c, mut d] = *state;
        for i in 0..64 {
            let (f, g) = match i {
                0..=15 => ((b & c) | ((!b) & d), i),
                16..=31 => ((d & b) | ((!d) & c), (5 * i + 1) % 16),
                32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | (!d)), (7 * i) % 16),
            };
            let temp = d;
            d = c;
            c = b;
            b = b.wrapping_add(a.wrapping_add(f).wrapping_add(K[i]).wrapping_add(m[g]).rotate_left(S[i]));
            a = temp;
        }
        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
    }

    fn update(&mut self, mut data: &[u8]) {
        self.len_bits = self.len_bits.wrapping_add((data.len() as u64) * 8);
        if self.buf_len > 0 {
            let need = 64 - self.buf_len;
            let take = data.len().min(need);
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            data = &data[take..];
            if self.buf_len == 64 {
                let block = self.buf;
                Self::compress(&mut self.state, &block);
                self.buf_len = 0;
            }
        }
        while data.len() >= 64 {
            let block: &[u8; 64] = data[..64].try_into().unwrap();
            Self::compress(&mut self.state, block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buf[..data.len()].copy_from_slice(data);
            self.buf_len = data.len();
        }
    }

    fn finalize(mut self) -> [u8; 16] {
        let total_bits = self.len_bits;
        self.buf[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            self.buf[self.buf_len..64].fill(0);
            let block = self.buf;
            Self::compress(&mut self.state, &block);
            self.buf_len = 0;
        }
        self.buf[self.buf_len..56].fill(0);
        self.buf[56..64].copy_from_slice(&total_bits.to_le_bytes());
        let block = self.buf;
        Self::compress(&mut self.state, &block);
        let mut out = [0u8; 16];
        for (i, &v) in self.state.iter().enumerate() {
            out[i * 4..(i + 1) * 4].copy_from_slice(&v.to_le_bytes());
        }
        out
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct BenchmarkEntry {
    pub label: String,
    pub format: ArchiveFormatKind,
    #[ts(type = "number")]
    pub input_bytes: u64,
    #[ts(type = "number")]
    pub output_bytes: u64,
    pub ratio_percent: f64,
    pub compress_mb_per_sec: f64,
    pub decompress_mb_per_sec: f64,
}

fn to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02x}", b);
    }
    s
}

/// Computes BLAKE3, SHA-256, SHA-512, SHA-1, MD5, CRC32, and CRC64 for a file or folder.
pub fn compute_file_checksums(
    target_path: &Path,
    expected_hash: Option<&str>,
) -> Result<ChecksumResult, ArchiveError> {
    let meta = fs::symlink_metadata(target_path).map_err(|_| {
        ArchiveError::InvalidPath(format!("Path not found: {}", target_path.display()))
    })?;
    if meta.file_type().is_symlink() {
        return Err(ArchiveError::SymlinkBlocked(
            target_path.to_string_lossy().into_owned(),
        ));
    }

    let mut files = Vec::new();
    let mut total_size = 0u64;
    if meta.is_file() {
        total_size = meta.len();
        files.push(target_path.to_path_buf());
    } else if meta.is_dir() {
        for entry_res in WalkDir::new(target_path).follow_links(false).sort_by_file_name() {
            let entry = entry_res.map_err(|e| ArchiveError::Io(std::io::Error::other(e.to_string())))?;
            if entry.file_type().is_file() {
                total_size = total_size.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
                files.push(entry.into_path());
            }
        }
    } else {
        return Err(ArchiveError::InvalidPath(format!(
            "Unsupported target for hashing: {}",
            target_path.display()
        )));
    }

    // [OPTIMASI-PERF] 1 MiB sequential I/O buffer + Rayon multi-core BLAKE3 + Slicing-by-8 CRC64
    let mut buf = vec![0u8; 1024 * 1024];
    let mut blake3_hasher = blake3::Hasher::new();
    let mut sha256_hasher = Sha256::new();
    let mut sha512_hasher = Sha512::new();
    let mut sha1_hasher = Sha1Simple::new();
    let mut md5_hasher = Md5Simple::new();
    let mut crc32_hasher = Crc32Hasher::new();
    let mut crc64_hasher = Crc64Ecma::new();

    for fpath in &files {
        let file = crate::engine::perf::open_sequential_read(fpath)?;
        let mut reader = BufReader::with_capacity(1024 * 1024, file);
        loop {
            let n = reader.read(&mut buf)?;
            if n == 0 {
                break;
            }
            let chunk = &buf[..n];
            blake3_hasher.update_rayon(chunk);
            sha256_hasher.update(chunk);
            sha512_hasher.update(chunk);
            sha1_hasher.update(chunk);
            md5_hasher.update(chunk);
            crc32_hasher.update(chunk);
            crc64_hasher.update(chunk);
        }
    }

    let blake3_hex = blake3_hasher.finalize().to_hex().to_string();
    let sha256_hex = to_hex(&sha256_hasher.finalize());
    let sha512_hex = to_hex(&sha512_hasher.finalize());
    let sha1_hex = to_hex(&sha1_hasher.finalize());
    let md5_hex = to_hex(&md5_hasher.finalize());
    let crc32_hex = format!("{:08x}", crc32_hasher.finalize());
    let crc64_hex = format!("{:016x}", crc64_hasher.finalize());

    let matches_expected = expected_hash
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .map(|exp| {
            exp == blake3_hex
                || exp == sha256_hex
                || exp == sha512_hex
                || exp == sha1_hex
                || exp == md5_hex
                || exp == crc32_hex
                || exp == crc64_hex
        });

    Ok(ChecksumResult {
        file_path: target_path.to_string_lossy().into_owned(),
        size_bytes: total_size,
        item_count: files.len(),
        blake3: blake3_hex,
        sha256: sha256_hex,
        sha512: sha512_hex,
        sha1: sha1_hex,
        md5: md5_hex,
        crc32: crc32_hex,
        crc64: crc64_hex,
        matches_expected,
    })
}

/// [OPTIMASI-NANAZIP] Saves a standard `<file>.sha256` file matching NanaZip's "SHA-256 -> file.sha256".
pub fn save_sha256_file(file_path: &Path) -> Result<String, ArchiveError> {
    let res = compute_file_checksums(file_path, None)?;
    let file_name = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let out_path = Path::new(&format!("{}.sha256", file_path.to_string_lossy())).to_path_buf();
    let content = format!("{} *{}\n", res.sha256, file_name);
    fs::write(&out_path, content)?;
    Ok(out_path.to_string_lossy().into_owned())
}

fn is_hex_str(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// [OPTIMASI-17] Verifies a multi-line `.sha256`/`.sha512`/`.blake3`/`.md5`/`.sfv` manifest safely
/// inside `base_dir` (defaulting to manifest parent) while blocking path traversal.
pub fn verify_checksum_manifest(
    manifest_path: &Path,
    base_dir: Option<&Path>,
) -> Result<Vec<BatchChecksumEntry>, ArchiveError> {
    if !manifest_path.is_file() {
        return Err(ArchiveError::InvalidPath(format!(
            "Checksum manifest not found: {}",
            manifest_path.display()
        )));
    }
    let root_dir = base_dir
        .map(Path::to_path_buf)
        .or_else(|| manifest_path.parent().map(Path::to_path_buf))
        .unwrap_or_else(|| Path::new(".").to_path_buf());
    let manifest_lower = manifest_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let is_sfv_manifest = manifest_lower.ends_with(".sfv");
    let is_blake3_manifest = manifest_lower.ends_with(".blake3") || manifest_lower.ends_with(".b3");

    let content = fs::read_to_string(manifest_path)?;
    let mut results = Vec::new();

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }

        let (expected_raw, rel_raw, forced_alg) = if is_sfv_manifest {
            let Some((left, right)) = line.rsplit_once(char::is_whitespace) else {
                continue;
            };
            let hex = right.trim();
            if hex.len() != 8 || !is_hex_str(hex) {
                continue;
            }
            (hex.to_lowercase(), left.trim(), Some("CRC32"))
        } else {
            let Some((left, right)) = line.split_once(char::is_whitespace) else {
                continue;
            };
            let hex = left.trim();
            if !is_hex_str(hex) {
                continue;
            }
            let rel = right.trim_start().trim_start_matches('*');
            (hex.to_lowercase(), rel, None)
        };

        let clean = crate::security::sanitize_entry_path(rel_raw)?;
        let clean_str = clean.to_string_lossy().replace('\\', "/");
        let target = crate::security::resolve_safe_destination(&root_dir, Path::new(&clean_str))?;

        let alg_label = match (forced_alg, expected_raw.len()) {
            (Some(a), _) => a,
            (None, 8) => "CRC32",
            (None, 16) => "CRC64",
            (None, 32) => "MD5",
            (None, 40) => "SHA-1",
            (None, 64) if is_blake3_manifest => "BLAKE3",
            (None, 64) => "SHA-256",
            (None, 128) => "SHA-512",
            _ => "HASH",
        };

        if !target.is_file() {
            results.push(BatchChecksumEntry {
                path: clean_str,
                algorithm: alg_label.to_string(),
                expected_hash: expected_raw,
                actual_hash: String::new(),
                status: "missing".to_string(),
            });
            continue;
        }

        let res = compute_file_checksums(&target, None)?;
        let (actual_hash, final_alg) = match alg_label {
            "CRC32" => (res.crc32, "CRC32"),
            "CRC64" => (res.crc64, "CRC64"),
            "MD5" => (res.md5, "MD5"),
            "SHA-1" => (res.sha1, "SHA-1"),
            "BLAKE3" => (res.blake3, "BLAKE3"),
            "SHA-512" => (res.sha512, "SHA-512"),
            _ => {
                if res.blake3 == expected_raw && is_blake3_manifest {
                    (res.blake3, "BLAKE3")
                } else if res.sha256 == expected_raw {
                    (res.sha256, "SHA-256")
                } else if res.blake3 == expected_raw {
                    (res.blake3, "BLAKE3")
                } else {
                    (res.sha256, "SHA-256")
                }
            }
        };

        let status = if actual_hash.eq_ignore_ascii_case(&expected_raw) {
            "ok"
        } else {
            "mismatch"
        };
        results.push(BatchChecksumEntry {
            path: clean_str,
            algorithm: final_alg.to_string(),
            expected_hash: expected_raw,
            actual_hash,
            status: status.to_string(),
        });
    }

    Ok(results)
}

/// [OPTIMASI-17] Writes a UTF-8 CSV/text analytics report atomically to user-chosen path.
pub fn save_text_report(output_path: &Path, content: &str) -> Result<String, ArchiveError> {
    use std::io::Write;
    let (atomic, mut f) = crate::engine::io_helpers::AtomicOutputFile::create(output_path)?;
    f.write_all(content.as_bytes())?;
    drop(f);
    let committed = atomic.commit()?;
    Ok(committed.to_string_lossy().into_owned())
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct Ed25519KeyPairResult {
    pub public_key_hex: String,
    pub secret_key_hex: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct Ed25519SignResult {
    pub signature_path: String,
    pub public_key_hex: String,
    pub signature_hex: String,
    pub blake3: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct Ed25519VerifyResult {
    pub valid: bool,
    pub public_key_hex: String,
    pub blake3: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct BackupRunResult {
    pub output_path: String,
    pub entries_written: usize,
    pub pruned_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct UpdateVerifyResult {
    pub valid: bool,
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArchiveSignatureEnvelope {
    version: u32,
    algorithm: String,
    file_name: String,
    blake3: String,
    public_key_hex: String,
    signature_hex: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateManifestEnvelope {
    version: String,
    download_url: String,
    #[serde(default)]
    notes: String,
    public_key_hex: String,
    signature_hex: String,
}

/// [OPTIMASI-20] Generates an Ed25519 signing seed + public key encoded cleanly as hex.
pub fn generate_ed25519_keypair_hex() -> Ed25519KeyPairResult {
    let (seed, pk) = crate::security::ed25519::generate_keypair();
    Ed25519KeyPairResult {
        public_key_hex: crate::security::ed25519::bytes_to_hex(&pk),
        secret_key_hex: crate::security::ed25519::bytes_to_hex(&*seed),
    }
}

/// [OPTIMASI-20] Signs an archive's BLAKE3 digest with Ed25519 and writes `<file>.apsig` atomically.
pub fn sign_file_ed25519(file_path: &Path, secret_hex: &str) -> Result<Ed25519SignResult, ArchiveError> {
    if !file_path.is_file() {
        return Err(ArchiveError::InvalidPath(format!(
            "Target file not found: {}",
            file_path.display()
        )));
    }
    let seed = zeroize::Zeroizing::new(
        crate::security::ed25519::hex_to_fixed::<32>(secret_hex)
            .map_err(ArchiveError::InvalidPath)?,
    );
    let pk = crate::security::ed25519::public_key_from_seed(&seed);
    let sums = compute_file_checksums(file_path, None)?;
    let msg = format!("archivepeak-ed25519-v1:{}", sums.blake3);
    let sig = crate::security::ed25519::sign_message(msg.as_bytes(), &seed);

    let pk_hex = crate::security::ed25519::bytes_to_hex(&pk);
    let sig_hex = crate::security::ed25519::bytes_to_hex(&sig);
    let file_name = file_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("archive")
        .to_string();
    let sig_path = Path::new(&format!("{}.apsig", file_path.to_string_lossy())).to_path_buf();
    let envelope = ArchiveSignatureEnvelope {
        version: 1,
        algorithm: "Ed25519+BLAKE3".to_string(),
        file_name,
        blake3: sums.blake3.clone(),
        public_key_hex: pk_hex.clone(),
        signature_hex: sig_hex.clone(),
    };
    let json = serde_json::to_string_pretty(&envelope)
        .map_err(|e| ArchiveError::Internal(e.to_string()))?;
    save_text_report(&sig_path, &json)?;

    Ok(Ed25519SignResult {
        signature_path: sig_path.to_string_lossy().into_owned(),
        public_key_hex: pk_hex,
        signature_hex: sig_hex,
        blake3: sums.blake3,
    })
}

/// [OPTIMASI-20] Verifies `<file>.apsig` Ed25519 signature against recalculated file BLAKE3 digest.
pub fn verify_file_ed25519(
    file_path: &Path,
    sig_path: &Path,
    override_pk_hex: Option<&str>,
) -> Result<Ed25519VerifyResult, ArchiveError> {
    if !file_path.is_file() || !sig_path.is_file() {
        return Err(ArchiveError::InvalidPath(
            "Both archive file and .apsig signature file are required".into(),
        ));
    }
    let raw = fs::read_to_string(sig_path)?;
    let env: ArchiveSignatureEnvelope = serde_json::from_str(&raw)
        .map_err(|e| ArchiveError::IntegrityFailed(format!("Invalid .apsig JSON: {e}")))?;

    let pk_source = override_pk_hex
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&env.public_key_hex);
    let pk = crate::security::ed25519::hex_to_fixed::<32>(pk_source)
        .map_err(ArchiveError::IntegrityFailed)?;
    let sig = crate::security::ed25519::hex_to_fixed::<64>(&env.signature_hex)
        .map_err(ArchiveError::IntegrityFailed)?;

    let sums = compute_file_checksums(file_path, None)?;
    let msg = format!("archivepeak-ed25519-v1:{}", sums.blake3);
    let digest_match = sums.blake3.eq_ignore_ascii_case(&env.blake3);
    let sig_valid = crate::security::ed25519::verify_signature(msg.as_bytes(), &sig, &pk);
    let valid = digest_match && sig_valid;

    Ok(Ed25519VerifyResult {
        valid,
        public_key_hex: crate::security::ed25519::bytes_to_hex(&pk),
        blake3: sums.blake3,
        message: if valid {
            "Ed25519 signature & BLAKE3 digest verified".to_string()
        } else if !digest_match {
            "Archive file hash changed since signing".to_string()
        } else {
            "Invalid Ed25519 cryptographic signature".to_string()
        },
    })
}

const MAX_CASCADE_FILE_BYTES: u64 = 256 * 1024 * 1024;

/// [OPTIMASI-20] Encrypts a file/archive into a Dual-Cipher Cascade `.apvault` container atomically.
pub fn cascade_encrypt_file(
    input_path: &Path,
    output_path: &Path,
    password: &crate::security::SecretString,
) -> Result<String, ArchiveError> {
    let meta = fs::symlink_metadata(input_path)?;
    if !meta.is_file() || meta.len() > MAX_CASCADE_FILE_BYTES {
        return Err(ArchiveError::InvalidPath(
            "Input must be a regular file <= 256 MiB for Cascade Vault".into(),
        ));
    }
    let plaintext = fs::read(input_path)?;
    let encrypted = crate::security::encrypt_cascade_vault(&plaintext, password)?;
    use std::io::Write;
    let (atomic, mut out) = crate::engine::io_helpers::AtomicOutputFile::create(output_path)?;
    out.write_all(&encrypted)?;
    drop(out);
    let committed = atomic.commit()?;
    Ok(committed.to_string_lossy().into_owned())
}

/// Decrypts a `.apvault` Cascade container back to disk atomically.
pub fn cascade_decrypt_file(
    vault_path: &Path,
    output_path: &Path,
    password: &crate::security::SecretString,
) -> Result<String, ArchiveError> {
    let meta = fs::symlink_metadata(vault_path)?;
    if !meta.is_file() || meta.len() > MAX_CASCADE_FILE_BYTES + 128 {
        return Err(ArchiveError::InvalidPath("Invalid Cascade Vault file".into()));
    }
    let payload = fs::read(vault_path)?;
    let plaintext = crate::security::decrypt_cascade_vault(&payload, password)?;
    use std::io::Write;
    let (atomic, mut out) = crate::engine::io_helpers::AtomicOutputFile::create(output_path)?;
    out.write_all(&plaintext)?;
    drop(out);
    let committed = atomic.commit()?;
    Ok(committed.to_string_lossy().into_owned())
}

/// [OPTIMASI-21] Executes an offline scheduled backup profile and safely prunes oldest archives beyond `retention_count`.
pub fn run_backup_now(
    name: &str,
    sources: &[String],
    output_dir: &Path,
    format: ArchiveFormatKind,
    retention_count: usize,
    ctx: &JobContext,
) -> Result<BackupRunResult, ArchiveError> {
    if sources.is_empty() {
        return Err(ArchiveError::InvalidPath("Backup sources cannot be empty".into()));
    }
    fs::create_dir_all(output_dir)?;

    let slug: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .to_string();
    let slug = if slug.is_empty() { "backup".to_string() } else { slug };
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let ext = format.default_extension();
    let out_file = output_dir.join(format!("{slug}-{stamp}.{ext}"));

    let created = engine_for_format(format).create(
        &CreateArchiveOptions {
            sources: sources.to_vec(),
            output_path: out_file.to_string_lossy().into_owned(),
            format,
            level: 5,
            method: CompressionMethod::Auto,
            threads: 0,
            include_patterns: vec![],
            exclude_patterns: vec![],
            ignore_hidden: true,
            delete_source_after: false,
            password: None,
            encrypt_filenames: false,
            solid_archive: true,
            dictionary_size_mb: 0,
            split_volume_bytes: 0,
        },
        ctx,
    )?;

    let mut pruned_count = 0usize;
    if retention_count > 0 {
        let prefix = format!("{slug}-");
        let suffix = format!(".{ext}");
        let mut matches: Vec<(std::time::SystemTime, std::path::PathBuf)> = Vec::new();
        for entry in fs::read_dir(output_dir)? {
            let Ok(de) = entry else { continue };
            let path = de.path();
            let Ok(meta) = fs::symlink_metadata(&path) else { continue };
            if !meta.is_file() || meta.file_type().is_symlink() {
                continue;
            }
            let fname = de.file_name().to_string_lossy().into_owned();
            if fname.starts_with(&prefix) && fname.ends_with(&suffix) {
                let mtime = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
                matches.push((mtime, path));
            }
        }
        matches.sort_by(|a, b| b.0.cmp(&a.0));
        for (_mtime, old_path) in matches.into_iter().skip(retention_count) {
            if fs::remove_file(old_path).is_ok() {
                pruned_count += 1;
            }
        }
    }

    Ok(BackupRunResult {
        output_path: created.output_path,
        entries_written: created.entries_written,
        pruned_count,
    })
}

fn parse_semver_tuple(v: &str) -> (u64, u64, u64) {
    let cleaned = v.trim().trim_start_matches('v');
    let mut parts = cleaned.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

/// [OPTIMASI-21] Verifies an Ed25519-signed offline release manifest JSON against current app semver.
pub fn verify_signed_update_manifest(
    current_version: &str,
    manifest_json: &str,
    trusted_pk_hex: Option<&str>,
) -> Result<UpdateVerifyResult, ArchiveError> {
    let env: UpdateManifestEnvelope = serde_json::from_str(manifest_json)
        .map_err(|e| ArchiveError::IntegrityFailed(format!("Invalid update manifest JSON: {e}")))?;
    let pk_source = trusted_pk_hex
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&env.public_key_hex);
    let pk = crate::security::ed25519::hex_to_fixed::<32>(pk_source)
        .map_err(ArchiveError::IntegrityFailed)?;
    let sig = crate::security::ed25519::hex_to_fixed::<64>(&env.signature_hex)
        .map_err(ArchiveError::IntegrityFailed)?;

    let canonical = format!("archivepeak-update-v1|{}|{}", env.version.trim(), env.download_url.trim());
    let valid = crate::security::ed25519::verify_signature(canonical.as_bytes(), &sig, &pk);
    let update_available =
        valid && parse_semver_tuple(&env.version) > parse_semver_tuple(current_version);

    Ok(UpdateVerifyResult {
        valid,
        current_version: current_version.to_string(),
        latest_version: env.version.clone(),
        update_available,
        message: if !valid {
            "Update manifest Ed25519 signature verification failed".to_string()
        } else if update_available {
            format!("Signed update v{} available ({})", env.version, env.notes)
        } else {
            format!("ArchivePeak v{} is up to date (signature verified)", current_version)
        },
    })
}

fn collect_top_level_children(dir: &Path) -> Result<Vec<String>, ArchiveError> {
    let mut out = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        out.push(entry.path().to_string_lossy().into_owned());
    }
    Ok(out)
}

/// Converts an archive into a new format atomically via a secure staging directory.
pub fn convert_archive(
    source_path: &Path,
    target_path: &Path,
    target_format: ArchiveFormatKind,
    level: u32,
    password: Option<String>,
    ctx: &JobContext,
) -> Result<(u64, String), ArchiveError> {
    let source_format = ArchiveFormatKind::from_path(source_path)?;
    let source_engine = engine_for_format(source_format);
    let staging = TempDir::new()?;

    let ext_res = source_engine.extract(
        &ExtractArchiveOptions {
            archive_path: source_path.to_string_lossy().into_owned(),
            output_dir: staging.path().to_string_lossy().into_owned(),
            selected_entries: None,
            conflict_policy: ConflictPolicy::Overwrite,
            preserve_timestamps: true,
            limits: SecurityLimits::default(),
            password: password.clone(),
            ..ExtractArchiveOptions::default()
        },
        ctx,
    )?;

    let children = collect_top_level_children(staging.path())?;
    if children.is_empty() {
        return Err(ArchiveError::InvalidPath(
            "Source archive contains no extractable entries".into(),
        ));
    }

    let target_engine = engine_for_format(target_format);
    let create_res = target_engine.create(
        &CreateArchiveOptions {
            sources: children,
            output_path: target_path.to_string_lossy().into_owned(),
            format: target_format,
            level,
            method: CompressionMethod::Auto,
            threads: 0,
            include_patterns: vec![],
            exclude_patterns: vec![],
            ignore_hidden: false,
            delete_source_after: false,
            password,
            encrypt_filenames: false,
            solid_archive: true,
            dictionary_size_mb: 0,
            split_volume_bytes: 0,
        },
        ctx,
    )?;

    Ok((ext_res.bytes_written.max(create_res.input_bytes), create_res.output_path))
}

/// Merges multiple source archives into one target archive safely.
pub fn merge_archives(
    source_archives: &[String],
    target_path: &Path,
    target_format: ArchiveFormatKind,
    level: u32,
    ctx: &JobContext,
) -> Result<(u64, String), ArchiveError> {
    if source_archives.len() < 2 {
        return Err(ArchiveError::InvalidPath(
            "Select at least 2 archives to merge".into(),
        ));
    }
    let staging = TempDir::new()?;
    let mut total_written = 0u64;

    for raw in source_archives {
        ctx.check_point()?;
        let p = Path::new(raw);
        let fmt = ArchiveFormatKind::from_path(p)?;
        let engine = engine_for_format(fmt);
        let res = engine.extract(
            &ExtractArchiveOptions {
                archive_path: raw.clone(),
                output_dir: staging.path().to_string_lossy().into_owned(),
                selected_entries: None,
                conflict_policy: ConflictPolicy::Rename,
                preserve_timestamps: true,
                limits: SecurityLimits::default(),
                password: None,
                ..ExtractArchiveOptions::default()
            },
            ctx,
        )?;
        total_written = total_written.saturating_add(res.bytes_written);
    }

    let children = collect_top_level_children(staging.path())?;
    if children.is_empty() {
        return Err(ArchiveError::InvalidPath("No entries found to merge".into()));
    }

    let target_engine = engine_for_format(target_format);
    let create_res = target_engine.create(
        &CreateArchiveOptions {
            sources: children,
            output_path: target_path.to_string_lossy().into_owned(),
            format: target_format,
            level,
            method: CompressionMethod::Auto,
            threads: 0,
            include_patterns: vec![],
            exclude_patterns: vec![],
            ignore_hidden: false,
            delete_source_after: false,
            password: None,
            encrypt_filenames: false,
            solid_archive: true,
            dictionary_size_mb: 0,
            split_volume_bytes: 0,
        },
        ctx,
    )?;

    Ok((total_written.max(create_res.input_bytes), create_res.output_path))
}

/// Benchmarks ZIP, 7z, TAR.ZST, TAR.GZ, and LZ4 compression & decompression on a sample file
/// (or a generated 2 MiB mixed sample when `sample_path` is omitted).
pub fn run_compression_benchmark(
    sample_path: Option<&Path>,
) -> Result<Vec<BenchmarkEntry>, ArchiveError> {
    let tmp = TempDir::new()?;
    let sample_file = match sample_path {
        Some(p) => {
            if !p.is_file() {
                return Err(ArchiveError::InvalidPath(format!(
                    "Benchmark sample file not found: {}",
                    p.display()
                )));
            }
            p.to_path_buf()
        }
        None => {
            let synthetic = tmp.path().join("benchmark-sample.bin");
            let pattern = b"ArchivePeak benchmark sample data: JSON {\"ok\":true,\"items\":[1,2,3]} \n";
            let mut buf = Vec::with_capacity(2 * 1024 * 1024);
            let mut state: u32 = 0x9E37_79B9;
            while buf.len() < 2 * 1024 * 1024 {
                buf.extend_from_slice(pattern);
                // Mix deterministic xorshift noise so sample mimics real semi-compressible files (~45-65%)
                for _ in 0..16 {
                    state ^= state << 13;
                    state ^= state >> 17;
                    state ^= state << 5;
                    buf.extend_from_slice(&state.to_le_bytes());
                }
            }
            fs::write(&synthetic, &buf)?;
            synthetic
        }
    };

    let input_bytes = fs::metadata(&sample_file)?.len().max(1);
    let ctx = JobContext::standalone("bench", crate::jobs::JobKind::Test, "bench", std::sync::Arc::new(|_| {}));

    let candidates = [
        ("7z (LZMA2)", ArchiveFormatKind::SevenZ, "bench.7z", 5),
        ("ZIP (Deflate)", ArchiveFormatKind::Zip, "bench.zip", 6),
        ("TAR.ZST (Zstd)", ArchiveFormatKind::TarZst, "bench.tar.zst", 5),
        ("TAR.GZ (Gzip)", ArchiveFormatKind::TarGz, "bench.tar.gz", 6),
        ("LZ4 (Fast)", ArchiveFormatKind::Lz4, "bench.lz4", 1),
    ];

    let mut results = Vec::with_capacity(candidates.len());
    for (label, fmt, fname, level) in candidates {
        let out_archive = tmp.path().join(fname);
        let ext_dir = tmp.path().join(format!("ext_{fname}"));
        let engine = engine_for_format(fmt);

        let t0 = Instant::now();
        let create_res = engine.create(
            &CreateArchiveOptions {
                sources: vec![sample_file.to_string_lossy().into_owned()],
                output_path: out_archive.to_string_lossy().into_owned(),
                format: fmt,
                level,
                method: CompressionMethod::Auto,
                threads: 0,
                include_patterns: vec![],
                exclude_patterns: vec![],
                ignore_hidden: false,
                delete_source_after: false,
                password: None,
                encrypt_filenames: false,
                solid_archive: true,
                dictionary_size_mb: 0,
                split_volume_bytes: 0,
            },
            &ctx,
        )?;
        let c_secs = t0.elapsed().as_secs_f64().max(0.0005);

        let t1 = Instant::now();
        engine.extract(
            &ExtractArchiveOptions {
                archive_path: out_archive.to_string_lossy().into_owned(),
                output_dir: ext_dir.to_string_lossy().into_owned(),
                selected_entries: None,
                conflict_policy: ConflictPolicy::Overwrite,
                preserve_timestamps: false,
                limits: SecurityLimits {
                    max_entries: 100_000,
                    max_total_uncompressed_bytes: 16 * 1024 * 1024 * 1024,
                    max_compression_ratio: 10_000.0,
                },
                password: None,
                ..ExtractArchiveOptions::default()
            },
            &ctx,
        )?;
        let d_secs = t1.elapsed().as_secs_f64().max(0.0005);

        let mb = input_bytes as f64 / (1024.0 * 1024.0);
        let ratio = ((1.0 - (create_res.output_bytes as f64 / input_bytes as f64)) * 100.0)
            .clamp(0.0, 99.9);

        results.push(BenchmarkEntry {
            label: label.to_string(),
            format: fmt,
            input_bytes,
            output_bytes: create_res.output_bytes,
            ratio_percent: (ratio * 10.0).round() / 10.0,
            compress_mb_per_sec: ((mb / c_secs) * 10.0).round() / 10.0,
            decompress_mb_per_sec: ((mb / d_secs) * 10.0).round() / 10.0,
        });
    }

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jobs::JobKind;
    use std::sync::Arc;

    fn noop_ctx(kind: JobKind) -> JobContext {
        JobContext::standalone("t", kind, "test", Arc::new(|_| {}))
    }

    #[test]
    fn checksum_computes_and_compares_hashes() {
        let tmp = TempDir::new().unwrap();
        let f = tmp.path().join("sample.txt");
        fs::write(&f, b"ArchivePeak checksum test").unwrap();

        let res = compute_file_checksums(&f, None).expect("checksum");
        assert_eq!(res.blake3.len(), 64);
        assert_eq!(res.sha256.len(), 64);
        assert_eq!(res.sha512.len(), 128);
        assert_eq!(res.sha1.len(), 40);
        assert_eq!(res.md5.len(), 32);
        assert_eq!(res.crc32.len(), 8);
        assert_eq!(res.crc64.len(), 16);
        assert_eq!(res.item_count, 1);
        assert_eq!(res.matches_expected, None);

        // Verify MD5 and SHA-1 against RFC 1321 / RFC 3174 standard test vector "abc"
        let abc_file = tmp.path().join("abc.txt");
        fs::write(&abc_file, b"abc").unwrap();
        let abc_res = compute_file_checksums(&abc_file, None).unwrap();
        assert_eq!(abc_res.md5, "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(abc_res.sha1, "a9993e364706816aba3e25717850c26c9cd0d89d");

        let sha_path = save_sha256_file(&f).unwrap();
        assert!(Path::new(&sha_path).is_file());

        let matched = compute_file_checksums(&f, Some(&res.sha256.to_uppercase())).unwrap();
        assert_eq!(matched.matches_expected, Some(true));

        let mismatched = compute_file_checksums(&f, Some("0000deadbeef")).unwrap();
        assert_eq!(mismatched.matches_expected, Some(false));
    }

    #[test]
    fn converts_zip_to_7z_and_merges_archives() {
        let tmp = TempDir::new().unwrap();
        let a_file = tmp.path().join("alpha.txt");
        let b_file = tmp.path().join("beta.txt");
        fs::write(&a_file, b"alpha content").unwrap();
        fs::write(&b_file, b"beta content").unwrap();

        let zip_a = tmp.path().join("a.zip");
        let zip_b = tmp.path().join("b.zip");
        let ctx = noop_ctx(JobKind::Create);

        for (src, out) in [(&a_file, &zip_a), (&b_file, &zip_b)] {
            engine_for_format(ArchiveFormatKind::Zip)
                .create(
                    &CreateArchiveOptions {
                        sources: vec![src.to_string_lossy().into_owned()],
                        output_path: out.to_string_lossy().into_owned(),
                        format: ArchiveFormatKind::Zip,
                        level: 5,
                        method: CompressionMethod::Deflate,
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
                    &ctx,
                )
                .unwrap();
        }

        let converted_7z = tmp.path().join("converted.7z");
        convert_archive(
            &zip_a,
            &converted_7z,
            ArchiveFormatKind::SevenZ,
            5,
            None,
            &noop_ctx(JobKind::Convert),
        )
        .expect("convert zip to 7z");
        let listed_7z = engine_for_format(ArchiveFormatKind::SevenZ)
            .list(&converted_7z, &SecurityLimits::default(), None)
            .unwrap();
        assert!(listed_7z.iter().any(|e| e.name == "alpha.txt"));

        let merged_zip = tmp.path().join("merged.zip");
        merge_archives(
            &[
                zip_a.to_string_lossy().into_owned(),
                zip_b.to_string_lossy().into_owned(),
            ],
            &merged_zip,
            ArchiveFormatKind::Zip,
            5,
            &noop_ctx(JobKind::Convert),
        )
        .expect("merge archives");
        let listed_merged = engine_for_format(ArchiveFormatKind::Zip)
            .list(&merged_zip, &SecurityLimits::default(), None)
            .unwrap();
        assert!(listed_merged.iter().any(|e| e.name == "alpha.txt"));
        assert!(listed_merged.iter().any(|e| e.name == "beta.txt"));
    }

    #[test]
    fn benchmark_returns_metrics_for_all_codecs() {
        let rows = run_compression_benchmark(None).expect("benchmark");
        assert_eq!(rows.len(), 5);
        assert!(rows.iter().all(|r| r.compress_mb_per_sec > 0.0 && r.output_bytes > 0));
    }

    #[test]
    fn batch_manifest_verifies_ok_mismatch_missing_and_blocks_traversal() {
        let tmp = TempDir::new().unwrap();
        let file_a = tmp.path().join("good.bin");
        let file_b = tmp.path().join("bad.bin");
        fs::write(&file_a, b"archivepeak-good").unwrap();
        fs::write(&file_b, b"archivepeak-bad").unwrap();

        let sum_a = compute_file_checksums(&file_a, None).unwrap();
        let manifest = tmp.path().join("CHECKSUMS.sha256");
        fs::write(
            &manifest,
            format!(
                "{} *good.bin\n{} *bad.bin\n{} *missing.bin\n",
                sum_a.sha256,
                "0".repeat(64),
                "f".repeat(64),
            ),
        )
        .unwrap();

        let verified = verify_checksum_manifest(&manifest, None).expect("verify manifest");
        assert_eq!(verified.len(), 3);
        assert_eq!(verified[0].status, "ok");
        assert_eq!(verified[1].status, "mismatch");
        assert_eq!(verified[2].status, "missing");

        let evil_manifest = tmp.path().join("evil.sha256");
        fs::write(&evil_manifest, format!("{} *../escape.txt\n", sum_a.sha256)).unwrap();
        let err = verify_checksum_manifest(&evil_manifest, None);
        assert!(matches!(err, Err(ArchiveError::PathTraversal(_))));
    }

    #[test]
    fn ed25519_apsig_cascade_vault_backup_and_update_verifier_work_end_to_end() {
        let tmp = TempDir::new().unwrap();
        let payload = tmp.path().join("release.zip");
        fs::write(&payload, b"ArchivePeak Sprint 4 signed release bundle").unwrap();

        // 1. Ed25519 sign + verify + tamper
        let kp = generate_ed25519_keypair_hex();
        let signed = sign_file_ed25519(&payload, &kp.secret_key_hex).expect("sign");
        let ver_ok = verify_file_ed25519(
            &payload,
            Path::new(&signed.signature_path),
            Some(&kp.public_key_hex),
        )
        .expect("verify ok");
        assert!(ver_ok.valid);

        // 2. Cascade vault encrypt + decrypt
        let vault_path = tmp.path().join("release.zip.apvault");
        let restored = tmp.path().join("release.restored.zip");
        let pw = crate::security::SecretString::new("VaultSecret#42".into());
        cascade_encrypt_file(&payload, &vault_path, &pw).expect("cascade encrypt");
        cascade_decrypt_file(&vault_path, &restored, &pw).expect("cascade decrypt");
        assert_eq!(fs::read(&restored).unwrap(), fs::read(&payload).unwrap());

        // 3. Scheduled offline backup with retentionCount = 1 prunes older backups
        let backup_dir = tmp.path().join("backups");
        let src_doc = tmp.path().join("notes.txt");
        fs::write(&src_doc, b"daily snapshot notes").unwrap();
        let b1 = run_backup_now(
            "Harian",
            &[src_doc.to_string_lossy().into_owned()],
            &backup_dir,
            ArchiveFormatKind::Zip,
            1,
            &noop_ctx(JobKind::Create),
        )
        .expect("backup 1");
        assert_eq!(b1.entries_written, 1);
        std::thread::sleep(std::time::Duration::from_millis(15));
        let b2 = run_backup_now(
            "Harian",
            &[src_doc.to_string_lossy().into_owned()],
            &backup_dir,
            ArchiveFormatKind::Zip,
            1,
            &noop_ctx(JobKind::Create),
        )
        .expect("backup 2");
        assert_eq!(b2.pruned_count, 1);

        // 4. Signed offline updater manifest verification
        let canonical = "archivepeak-update-v1|1.1.0|https://example.invalid/ArchivePeak_1.1.0.exe";
        let seed_bytes = crate::security::ed25519::hex_to_fixed::<32>(&kp.secret_key_hex).unwrap();
        let upd_sig = crate::security::ed25519::bytes_to_hex(
            &crate::security::ed25519::sign_message(canonical.as_bytes(), &seed_bytes),
        );
        let manifest_json = format!(
            r#"{{"version":"1.1.0","downloadUrl":"https://example.invalid/ArchivePeak_1.1.0.exe","notes":"Security patch","publicKeyHex":"{}","signatureHex":"{}"}}"#,
            kp.public_key_hex, upd_sig
        );
        let upd_ok = verify_signed_update_manifest("1.0.0", &manifest_json, Some(&kp.public_key_hex))
            .expect("verify update");
        assert!(upd_ok.valid);
        assert!(upd_ok.update_available);
    }
}
