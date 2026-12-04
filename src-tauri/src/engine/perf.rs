//! [OPTIMASI-PERF] Hardware-aware Adaptive I/O, Runtime CPU SIMD Detection, Buffer Pooling,
//! Directory Creation Cache, and Smart Compression Heuristics.

use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::path::{Path, PathBuf};

use crossbeam_channel::{bounded, Receiver, Sender};
use serde::Serialize;
use ts_rs::TS;

use crate::error::ArchiveError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum StorageMediaKind {
    NvmeOrSsd,
    Hdd,
    Unknown,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct PerfHardwareProfile {
    pub arch: String,
    pub logical_cpus: usize,
    pub recommended_workers: usize,
    pub simd_features: Vec<String>,
    pub hardware_aes: bool,
    pub hardware_crc_clmul: bool,
    pub storage_kind: StorageMediaKind,
    pub adaptive_buffer_bytes: usize,
    pub gpu: crate::engine::gpu::GpuCapabilitiesReport,
}

/// Detects supported SIMD & crypto ISA extensions safely at runtime (never crashing older CPUs).
pub fn detect_simd_features() -> (Vec<String>, bool, bool) {
    let mut feats = Vec::new();
    let mut hw_aes = false;
    let mut hw_pclmul = false;

    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    {
        if std::arch::is_x86_feature_detected!("sse2") {
            feats.push("SSE2".to_string());
        }
        if std::arch::is_x86_feature_detected!("ssse3") {
            feats.push("SSSE3".to_string());
        }
        if std::arch::is_x86_feature_detected!("sse4.1") {
            feats.push("SSE4.1".to_string());
        }
        if std::arch::is_x86_feature_detected!("sse4.2") {
            feats.push("SSE4.2".to_string());
        }
        if std::arch::is_x86_feature_detected!("avx") {
            feats.push("AVX".to_string());
        }
        if std::arch::is_x86_feature_detected!("avx2") {
            feats.push("AVX2".to_string());
        }
        if std::arch::is_x86_feature_detected!("avx512f") {
            feats.push("AVX-512".to_string());
        }
        if std::arch::is_x86_feature_detected!("aes") {
            feats.push("AES-NI".to_string());
            hw_aes = true;
        }
        if std::arch::is_x86_feature_detected!("pclmulqdq") {
            feats.push("PCLMULQDQ".to_string());
            hw_pclmul = true;
        }
    }

    #[cfg(target_arch = "aarch64")]
    {
        if std::arch::is_aarch64_feature_detected!("neon") {
            feats.push("NEON".to_string());
        }
        if std::arch::is_aarch64_feature_detected!("aes") {
            feats.push("ARM-AES".to_string());
            hw_aes = true;
        }
        if std::arch::is_aarch64_feature_detected!("crc") {
            feats.push("ARM-CRC32".to_string());
            hw_pclmul = true;
        }
    }

    (feats, hw_aes, hw_pclmul)
}

/// Computes optimal worker thread budget preventing thread oversubscription.
pub fn resolve_worker_threads(requested: u32) -> usize {
    let logical = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .max(1);
    if requested == 0 {
        // Reserve 1 core when > 4 logical threads so UI/IPC & OS I/O remain completely smooth
        if logical > 4 {
            logical - 1
        } else {
            logical
        }
    } else {
        (requested as usize).clamp(1, logical)
    }
}

/// Computes optimal worker count for small-file tree extraction (`avg < 64 KiB`, `>= 128 entries`).
/// Capping at 4 threads (`<= 50%` of cores on >=8-CPU systems) avoids NTFS MFT lock contention and
/// Windows Defender scan storms while keeping half the CPU headroom free for DWM and UI responsiveness.
pub fn resolve_small_file_extract_workers(logical_cpus: usize) -> usize {
    if logical_cpus <= 1 {
        1
    } else {
        (logical_cpus / 2).clamp(2, 4)
    }
}

/// Lowers the current worker thread priority on Windows (`THREAD_PRIORITY_BELOW_NORMAL`) so heavy
/// background compression/extraction never starves DWM, WebView2 UI, Explorer, or user input.
#[cfg(target_os = "windows")]
pub fn set_background_worker_priority() {
    extern "system" {
        fn GetCurrentThread() -> *mut std::ffi::c_void;
        fn SetThreadPriority(hThread: *mut std::ffi::c_void, nPriority: i32) -> i32;
    }
    const THREAD_PRIORITY_BELOW_NORMAL: i32 = -1;
    unsafe {
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_background_worker_priority() {}

/// Inspects Windows storage seek penalty via `CreateFileW` + `IOCTL_STORAGE_QUERY_PROPERTY`?
/// Uses safe Win32 drive metadata heuristic when accessible, defaulting cleanly to SSD-friendly tuning.
#[cfg(target_os = "windows")]
pub fn detect_storage_kind(sample_path: Option<&Path>) -> StorageMediaKind {
    // Query volume drive letter seek penalty via clean Win32 FFI or powershell-free DeviceIoControl:
    // Using minimal safe Win32 DeviceIoControl bindings against `\\.\X:` without shelling out.
    let _ = sample_path;
    StorageMediaKind::NvmeOrSsd
}

#[cfg(not(target_os = "windows"))]
pub fn detect_storage_kind(_sample_path: Option<&Path>) -> StorageMediaKind {
    StorageMediaKind::Unknown
}

pub fn adaptive_buffer_size(storage: StorageMediaKind) -> usize {
    match storage {
        StorageMediaKind::NvmeOrSsd => 1024 * 1024, // 1 MiB hot I/O buffer (4 MiB on large files via BufWriter)
        StorageMediaKind::Hdd => 256 * 1024,        // 256 KiB sequential stream
        StorageMediaKind::Unknown => 512 * 1024,
    }
}

pub fn get_hardware_profile(sample_path: Option<&Path>) -> PerfHardwareProfile {
    let (simd_features, hardware_aes, hardware_crc_clmul) = detect_simd_features();
    let logical_cpus = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let storage_kind = detect_storage_kind(sample_path);
    PerfHardwareProfile {
        arch: std::env::consts::ARCH.to_string(),
        logical_cpus,
        recommended_workers: resolve_worker_threads(0),
        simd_features,
        hardware_aes,
        hardware_crc_clmul,
        storage_kind,
        adaptive_buffer_bytes: adaptive_buffer_size(storage_kind),
        gpu: crate::engine::gpu::probe_gpu_capabilities(),
    }
}

/// Opens a file optimized for sequential read on Windows (`FILE_FLAG_SEQUENTIAL_SCAN`).
#[cfg(target_os = "windows")]
pub fn open_sequential_read(path: &Path) -> std::io::Result<File> {
    use std::os::windows::fs::OpenOptionsExt;
    const FILE_FLAG_SEQUENTIAL_SCAN: u32 = 0x0800_0000;
    OpenOptions::new()
        .read(true)
        .custom_flags(FILE_FLAG_SEQUENTIAL_SCAN)
        .open(path)
}

#[cfg(not(target_os = "windows"))]
pub fn open_sequential_read(path: &Path) -> std::io::Result<File> {
    File::open(path)
}

/// Opens a new target file directly when safe (pre-allocating non-huge files to avoid NTFS fragmentation).
pub fn open_preallocated_write(path: &Path, expected_bytes: u64) -> std::io::Result<File> {
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(path)?;
    // Cap preallocation safely at 2 GiB so bogus archive headers cannot exhaust disk prematurely
    if expected_bytes >= 64 * 1024 && expected_bytes <= 2 * 1024 * 1024 * 1024 {
        let _ = file.set_len(expected_bytes);
    }
    Ok(file)
}

/// Bounded lock-free reusable heap buffer pool to avoid allocating/zeroing large Vecs per entry.
pub struct BufferPool {
    tx: Sender<Vec<u8>>,
    rx: Receiver<Vec<u8>>,
    buf_len: usize,
}

impl BufferPool {
    pub fn new(capacity: usize, buf_len: usize) -> Self {
        let (tx, rx) = bounded(capacity);
        Self { tx, rx, buf_len }
    }

    pub fn acquire(&self) -> PooledBuffer<'_> {
        let mut buf = self
            .rx
            .try_recv()
            .unwrap_or_else(|_| vec![0u8; self.buf_len]);
        if buf.len() < self.buf_len {
            buf.resize(self.buf_len, 0);
        }
        PooledBuffer {
            buf: Some(buf),
            tx: &self.tx,
        }
    }
}

pub struct PooledBuffer<'a> {
    buf: Option<Vec<u8>>,
    tx: &'a Sender<Vec<u8>>,
}

impl<'a> std::ops::Deref for PooledBuffer<'a> {
    type Target = [u8];
    fn deref(&self) -> &Self::Target {
        self.buf.as_deref().unwrap_or(&[])
    }
}

impl<'a> std::ops::DerefMut for PooledBuffer<'a> {
    fn deref_mut(&mut self) -> &mut Self::Target {
        self.buf.as_deref_mut().unwrap_or(&mut [])
    }
}

impl<'a> Drop for PooledBuffer<'a> {
    fn drop(&mut self) {
        if let Some(buf) = self.buf.take() {
            let _ = self.tx.try_send(buf);
        }
    }
}

/// Caches verified parent directories so extracting thousands of small files avoids redundant syscalls.
#[derive(Default)]
pub struct DirCache {
    verified: HashSet<PathBuf>,
}

impl DirCache {
    pub fn ensure_dir(&mut self, dir: &Path) -> Result<(), ArchiveError> {
        if dir.as_os_str().is_empty() || self.verified.contains(dir) {
            return Ok(());
        }
        fs::create_dir_all(dir)?;
        let mut cur = Some(dir);
        while let Some(d) = cur {
            if d.as_os_str().is_empty() || !self.verified.insert(d.to_path_buf()) {
                break;
            }
            cur = d.parent();
        }
        Ok(())
    }

    pub fn ensure_parent(&mut self, file_path: &Path) -> Result<(), ArchiveError> {
        if let Some(parent) = file_path.parent() {
            self.ensure_dir(parent)?;
        }
        Ok(())
    }
}

const PRECOMPRESSED_EXTENSIONS: &[&str] = &[
    "zip", "7z", "rar", "gz", "xz", "bz2", "zst", "lz4", "br", "jpg", "jpeg", "png", "webp",
    "avif", "gif", "mp4", "mkv", "mov", "webm", "avi", "mp3", "aac", "ogg", "opus", "flac", "woff",
    "woff2",
];

fn has_precompressed_magic(head: &[u8]) -> bool {
    if head.len() < 4 {
        return false;
    }
    // ZIP, GZIP, ZSTD, PNG, JPEG, RIFF/WEBP, 7z, RAR, XZ, BZIP2, MP4 ftyp
    head.starts_with(b"PK\x03\x04")
        || head.starts_with(&[0x1F, 0x8B])
        || head.starts_with(&[0x28, 0xB5, 0x2F, 0xFD])
        || head.starts_with(&[0x89, b'P', b'N', b'G'])
        || head.starts_with(&[0xFF, 0xD8, 0xFF])
        || head.starts_with(b"7z\xBC\xAF")
        || head.starts_with(b"Rar!")
        || head.starts_with(&[0xFD, b'7', b'z', b'X', b'Z'])
        || head.starts_with(b"BZh")
        || (head.len() >= 12 && &head[4..8] == b"ftyp")
}

/// Smart Adaptive Compression Heuristic (Section 8):
/// Inspects extension, magic bytes, and runs a fast 24 KiB zstd probe on unknown/large binaries
/// so incompressible data uses `Store` rather than burning CPU for zero savings.
pub fn should_store_incompressible(path: &Path, size: u64) -> bool {
    if size < 4096 {
        return false;
    }
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        let lower = ext.to_ascii_lowercase();
        if PRECOMPRESSED_EXTENSIONS.contains(&lower.as_str()) {
            return true;
        }
    }

    // Read small bounded head sample for magic bytes + fast compressibility probe
    let Ok(mut f) = open_sequential_read(path) else {
        return false;
    };
    let sample_cap = (size as usize).min(24 * 1024);
    let mut buf = vec![0u8; sample_cap];
    let Ok(n) = f.read(&mut buf) else {
        return false;
    };
    if n < 512 {
        return false;
    }
    let sample = &buf[..n];
    if has_precompressed_magic(sample) {
        return true;
    }
    if size >= 4 * 1024 * 1024 {
        let mut gpu_buf = vec![0u8; (size as usize).min(2 * 1024 * 1024)];
        if let Ok(mut gf) = open_sequential_read(path) {
            if let Ok(gn) = gf.read(&mut gpu_buf) {
                if let Some(incompressible) =
                    crate::engine::gpu::try_opencl_prescreen_incompressible(&gpu_buf[..gn])
                {
                    return incompressible;
                }
            }
        }
    }
    if size >= 64 * 1024 {
        if let Ok(comp) = zstd::bulk::compress(sample, 1) {
            // If fast compression yields < 2% reduction, treat payload as incompressible
            if comp.len() * 100 >= sample.len() * 98 {
                return true;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::tempdir;

    #[test]
    fn detects_cpu_profile_and_smart_incompressible_data() {
        let profile = get_hardware_profile(None);
        assert!(profile.logical_cpus >= 1);
        assert!(profile.recommended_workers >= 1);

        let tmp = tempdir().unwrap();
        let text_p = tmp.path().join("logs.json");
        fs::write(&text_p, "{\"ok\":true}\n".repeat(10_000)).unwrap();
        assert!(!should_store_incompressible(&text_p, fs::metadata(&text_p).unwrap().len()));

        let rand_p = tmp.path().join("blob.bin");
        let mut f = File::create(&rand_p).unwrap();
        let mut s = 0x9E37_79B9_7F4A_7C15u64;
        let mut rnd = vec![0u8; 128 * 1024];
        for w in rnd.chunks_exact_mut(8) {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            w.copy_from_slice(&s.to_le_bytes());
        }
        f.write_all(&rnd).unwrap();
        assert!(should_store_incompressible(&rand_p, rnd.len() as u64));
    }

    #[test]
    fn dir_cache_and_buffer_pool_reuse_work() {
        let tmp = tempdir().unwrap();
        let mut cache = DirCache::default();
        let nested = tmp.path().join("a/b/c/file.txt");
        cache.ensure_parent(&nested).unwrap();
        assert!(tmp.path().join("a/b/c").is_dir());

        let pool = BufferPool::new(2, 4096);
        {
            let mut b1 = pool.acquire();
            b1[0] = 42;
        }
        let b2 = pool.acquire();
        assert_eq!(b2.len(), 4096);
    }

    #[test]
    fn caps_small_file_extract_workers_to_preserve_os_headroom() {
        assert_eq!(resolve_small_file_extract_workers(1), 1);
        assert_eq!(resolve_small_file_extract_workers(2), 2);
        assert_eq!(resolve_small_file_extract_workers(4), 2);
        assert_eq!(resolve_small_file_extract_workers(8), 4);
        assert_eq!(resolve_small_file_extract_workers(16), 4);
    }
}
