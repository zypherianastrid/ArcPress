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
        if self.entries_seen > self.limits.max_entries {
            return Err(ArchiveError::ZipBombDetected(format!(
                "Entry count {} exceeds limit {}",
                self.entries_seen, self.limits.max_entries
            )));
        }
        Ok(())
    }

    pub fn record_bytes(&mut self, bytes: u64) -> Result<(), ArchiveError> {
        self.total_uncompressed = self.total_uncompressed.saturating_add(bytes);
        if self.total_uncompressed > self.limits.max_total_uncompressed_bytes {
            return Err(ArchiveError::ZipBombDetected(format!(
                "Uncompressed size {} exceeds limit {}",
                self.total_uncompressed, self.limits.max_total_uncompressed_bytes
            )));
        }

        if self.total_uncompressed >= RATIO_CHECK_MIN_BYTES {
            let ratio = self.total_uncompressed as f64 / self.archive_compressed_bytes as f64;
            if ratio > self.limits.max_compression_ratio {
                return Err(ArchiveError::ZipBombDetected(format!(
                    "Compression ratio {:.1}x exceeds limit {:.1}x",
                    ratio, self.limits.max_compression_ratio
                )));
            }
        }
        Ok(())
    }

    pub fn total_uncompressed(&self) -> u64 {
        self.total_uncompressed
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
}
