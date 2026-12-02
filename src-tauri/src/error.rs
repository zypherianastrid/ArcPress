use serde::Serialize;
use thiserror::Error;
use ts_rs::TS;

/// Structured error codes sent across the Tauri IPC boundary so the frontend
/// can render localized messages and actionable recovery hints.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub enum ErrorCode {
    InvalidPath,
    PathTraversal,
    SymlinkBlocked,
    ZipBombDetected,
    UnsupportedFormat,
    WrongPassword,
    IntegrityFailed,
    ConflictAborted,
    JobNotFound,
    IoError,
    Cancelled,
    InternalError,
}

#[derive(Debug, Error)]
pub enum ArchiveError {
    #[error("Invalid path: {0}")]
    InvalidPath(String),

    #[error("Path traversal blocked: {0}")]
    PathTraversal(String),

    #[error("Unsafe symlink blocked: {0}")]
    SymlinkBlocked(String),

    #[error("Archive safety limit exceeded: {0}")]
    ZipBombDetected(String),

    #[error("Unsupported archive format: {0}")]
    UnsupportedFormat(String),

    #[error("Incorrect password or corrupted encrypted data")]
    WrongPassword,

    #[error("Archive integrity check failed: {0}")]
    IntegrityFailed(String),

    #[error("Operation stopped due to file conflict: {0}")]
    ConflictAborted(String),

    #[error("Job not found: {0}")]
    JobNotFound(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Operation cancelled")]
    Cancelled,

    #[error("Internal error: {0}")]
    Internal(String),
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/ipc/bindings/")]
pub struct ErrorPayload {
    pub code: ErrorCode,
    pub message: String,
}

impl ArchiveError {
    pub fn code(&self) -> ErrorCode {
        match self {
            Self::InvalidPath(_) => ErrorCode::InvalidPath,
            Self::PathTraversal(_) => ErrorCode::PathTraversal,
            Self::SymlinkBlocked(_) => ErrorCode::SymlinkBlocked,
            Self::ZipBombDetected(_) => ErrorCode::ZipBombDetected,
            Self::UnsupportedFormat(_) => ErrorCode::UnsupportedFormat,
            Self::WrongPassword => ErrorCode::WrongPassword,
            Self::IntegrityFailed(_) => ErrorCode::IntegrityFailed,
            Self::ConflictAborted(_) => ErrorCode::ConflictAborted,
            Self::JobNotFound(_) => ErrorCode::JobNotFound,
            Self::Io(_) => ErrorCode::IoError,
            Self::Cancelled => ErrorCode::Cancelled,
            Self::Internal(_) => ErrorCode::InternalError,
        }
    }

    pub fn to_payload(&self) -> ErrorPayload {
        ErrorPayload {
            code: self.code(),
            message: self.to_string(),
        }
    }
}

impl Serialize for ArchiveError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        self.to_payload().serialize(serializer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_structured_error_payload() {
        let err = ArchiveError::PathTraversal("../../etc/passwd".into());
        let json = serde_json::to_value(&err).expect("serialize error");
        assert_eq!(json["code"], "PATH_TRAVERSAL");
        assert!(json["message"]
            .as_str()
            .expect("message")
            .contains("../../etc/passwd"));
    }
}
