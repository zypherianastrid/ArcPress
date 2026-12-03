use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::ArchiveError;

/// Configurable archive safety limits to defend against Zip Bombs / decompression bombs.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct SecurityLimits {
    pub max_entries: usize,
    #[ts(type = "number")]
    pub max_total_uncompressed_bytes: u64,
    pub max_compression_ratio: f64,
}

impl Default for SecurityLimits {
    fn default() -> Self {
        Self {
            max_entries: 100_000,
            max_total_uncompressed_bytes: 16 * 1024 * 1024 * 1024, // 16 GiB
            max_compression_ratio: 100.0,
        }
    }
}

/// Minimum uncompressed byte threshold before compression ratio enforcement triggers,
/// preventing false positives on small repetitive metadata/text files.
const RATIO_CHECK_MIN_BYTES: u64 = 1024 * 1024; // 1 MiB

fn validate_entry_count(entries_seen: usize, limits: &SecurityLimits) -> Result<(), ArchiveError> {
    if entries_seen > limits.max_entries {
        return Err(ArchiveError::ZipBombDetected(format!(
            "Entry count {} exceeds limit {}",
            entries_seen, limits.max_entries
        )));
    }
    Ok(())
}

fn validate_byte_totals(
    total_uncompressed: u64,
    archive_compressed_bytes: u64,
    limits: &SecurityLimits,
) -> Result<(), ArchiveError> {
    if total_uncompressed > limits.max_total_uncompressed_bytes {
        return Err(ArchiveError::ZipBombDetected(format!(
            "Uncompressed size {} exceeds limit {}",
            total_uncompressed, limits.max_total_uncompressed_bytes
        )));
    }

    if total_uncompressed >= RATIO_CHECK_MIN_BYTES {
        let ratio = total_uncompressed as f64 / archive_compressed_bytes as f64;
        if ratio > limits.max_compression_ratio {
            return Err(ArchiveError::ZipBombDetected(format!(
                "Compression ratio {:.1}x exceeds limit {:.1}x",
                ratio, limits.max_compression_ratio
            )));
        }
    }
    Ok(())
}

/// Tracks streamed entries and uncompressed bytes against `SecurityLimits`.
#[derive(Debug)]
pub struct BombGuard {
    limits: SecurityLimits,
    entries_seen: usize,
    total_uncompressed: u64,
    archive_compressed_bytes: u64,
}

impl BombGuard {
    pub fn new(limits: SecurityLimits, archive_compressed_bytes: u64) -> Self {
        Self {
            limits,
            entries_seen: 0,
            total_uncompressed: 0,
            archive_compressed_bytes: archive_compressed_bytes.max(1),
        }
    }

    pub fn record_entry(&mut self) -> Result<(), ArchiveError> {
        self.entries_seen += 1;
        validate_entry_count(self.entries_seen, &self.limits)
    }

    pub fn record_bytes(&mut self, bytes: u64) -> Result<(), ArchiveError> {
        self.total_uncompressed = self.total_uncompressed.saturating_add(bytes);
        validate_byte_totals(
            self.total_uncompressed,
            self.archive_compressed_bytes,
            &self.limits,
        )
    }

    pub fn total_uncompressed(&self) -> u64 {
        self.total_uncompressed
    }
}

/// Lock-free thread-safe `BombGuard` for parallel multi-worker archive extraction.
#[derive(Debug)]
pub struct AtomicBombGuard {
    limits: SecurityLimits,
    entries_seen: AtomicUsize,
    total_uncompressed: AtomicU64,
    archive_compressed_bytes: u64,
}

impl AtomicBombGuard {
    pub fn new(limits: SecurityLimits, archive_compressed_bytes: u64) -> Self {
        Self {
            limits,
            entries_seen: AtomicUsize::new(0),
            total_uncompressed: AtomicU64::new(0),
            archive_compressed_bytes: archive_compressed_bytes.max(1),
        }
    }

    pub fn record_entry(&self) -> Result<(), ArchiveError> {
        let next = self.entries_seen.fetch_add(1, Ordering::Relaxed) + 1;
        validate_entry_count(next, &self.limits)
    }

    pub fn record_bytes(&self, bytes: u64) -> Result<(), ArchiveError> {
        let next = self
            .total_uncompressed
            .fetch_add(bytes, Ordering::Relaxed)
            .saturating_add(bytes);
        validate_byte_totals(next, self.archive_compressed_bytes, &self.limits)
    }

    pub fn total_uncompressed(&self) -> u64 {
        self.total_uncompressed.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_excessive_entries() {
        let limits = SecurityLimits {
            max_entries: 2,
            ..Default::default()
        };
        let mut guard = BombGuard::new(limits, 1024);
        assert!(guard.record_entry().is_ok());
        assert!(guard.record_entry().is_ok());
        assert!(matches!(
            guard.record_entry(),
            Err(ArchiveError::ZipBombDetected(_))
        ));
    }

    #[test]
    fn blocks_excessive_total_size() {
        let limits = SecurityLimits {
            max_total_uncompressed_bytes: 1000,
            ..Default::default()
        };
        let mut guard = BombGuard::new(limits, 500);
        assert!(guard.record_bytes(600).is_ok());
        assert!(matches!(
            guard.record_bytes(500),
            Err(ArchiveError::ZipBombDetected(_))
        ));
    }

    #[test]
    fn blocks_excessive_compression_ratio_above_threshold() {
        let limits = SecurityLimits {
            max_compression_ratio: 50.0,
            ..Default::default()
        };
        let mut guard = BombGuard::new(limits, 1024); // 1 KB compressed
        // 2 MiB uncompressed from 1 KB compressed => ~2048x ratio
        assert!(matches!(
            guard.record_bytes(2 * 1024 * 1024),
            Err(ArchiveError::ZipBombDetected(_))
        ));
    }

    #[test]
    fn atomic_bomb_guard_enforces_limits_across_threads() {
        let limits = SecurityLimits {
            max_entries: 100,
            max_total_uncompressed_bytes: 4 * 1024 * 1024,
            max_compression_ratio: 10.0,
        };
        let guard = AtomicBombGuard::new(limits, 1024 * 1024);
        assert!(guard.record_entry().is_ok());
        assert!(guard.record_bytes(2 * 1024 * 1024).is_ok());
        assert!(matches!(
            guard.record_bytes(3 * 1024 * 1024),
            Err(ArchiveError::ZipBombDetected(_))
        ));
    }
}
