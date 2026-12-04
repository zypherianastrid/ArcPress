use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

use crate::error::ArchiveError;

/// Validates and normalizes an archive entry relative path to prevent Zip Slip / path traversal.
pub fn sanitize_entry_path(raw: &str) -> Result<PathBuf, ArchiveError> {
    if raw.is_empty() || raw.contains('\0') {
        return Err(ArchiveError::InvalidPath("Empty or null-byte path".into()));
    }

    let normalized_slashes = raw.replace('\\', "/");
    let candidate = Path::new(&normalized_slashes);
    let mut clean = PathBuf::new();

    for component in candidate.components() {
        match component {
            Component::Normal(part) => {
                // [OPTIMASI-09] Block Windows reserved device names and trailing dots/spaces to prevent OS path anomalies
                let s = part.to_string_lossy();
                if s.ends_with('.') || s.ends_with(' ') {
                    return Err(ArchiveError::InvalidPath(raw.to_string()));
                }
                let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
                let is_reserved = matches!(
                    stem.as_str(),
                    "CON"
                        | "PRN"
                        | "AUX"
                        | "NUL"
                        | "COM1"
                        | "COM2"
                        | "COM3"
                        | "COM4"
                        | "COM5"
                        | "COM6"
                        | "COM7"
                        | "COM8"
                        | "COM9"
                        | "LPT1"
                        | "LPT2"
                        | "LPT3"
                        | "LPT4"
                        | "LPT5"
                        | "LPT6"
                        | "LPT7"
                        | "LPT8"
                        | "LPT9"
                );
                if is_reserved {
                    return Err(ArchiveError::InvalidPath(raw.to_string()));
                }
                clean.push(part);
            }
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(ArchiveError::PathTraversal(raw.to_string()));
            }
        }
    }

    if clean.as_os_str().is_empty() {
        return Err(ArchiveError::InvalidPath(raw.to_string()));
    }

    Ok(clean)
}

fn resolve_safe_destination_impl(
    dest_root: &Path,
    relative: &Path,
    mut verified_dirs: Option<&mut HashSet<PathBuf>>,
) -> Result<PathBuf, ArchiveError> {
    if relative.is_absolute() {
        return Err(ArchiveError::PathTraversal(
            relative.to_string_lossy().into_owned(),
        ));
    }

    let root_cached = verified_dirs
        .as_deref()
        .is_some_and(|cache| cache.contains(dest_root));
    if !root_cached {
        // [OPTIMASI-01] Verify dest_root itself is not a symlink pointing outside intended workspace
        if let Ok(root_meta) = std::fs::symlink_metadata(dest_root) {
            if root_meta.file_type().is_symlink() {
                return Err(ArchiveError::SymlinkBlocked(
                    dest_root.to_string_lossy().into_owned(),
                ));
            }
        }
        if let Some(cache) = verified_dirs.as_deref_mut() {
            cache.insert(dest_root.to_path_buf());
        }
    }

    let mut normal_parts = Vec::new();
    for component in relative.components() {
        match component {
            Component::Normal(part) => normal_parts.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(ArchiveError::PathTraversal(
                    relative.to_string_lossy().into_owned(),
                ));
            }
        }
    }

    let mut current = dest_root.to_path_buf();
    for (idx, part) in normal_parts.iter().enumerate() {
        current.push(part);
        let is_last = idx + 1 == normal_parts.len();
        if !is_last
            && verified_dirs
                .as_deref()
                .is_some_and(|cache| cache.contains(&current))
        {
            continue;
        }
        if let Ok(meta) = std::fs::symlink_metadata(&current) {
            if meta.file_type().is_symlink() {
                return Err(ArchiveError::SymlinkBlocked(
                    current.to_string_lossy().into_owned(),
                ));
            }
        }
        if !is_last {
            if let Some(cache) = verified_dirs.as_deref_mut() {
                cache.insert(current.clone());
            }
        }
    }

    Ok(current)
}

/// Resolves a sanitized relative entry path under `dest_root`, rejecting any existing
/// symlink component along the destination hierarchy so extraction cannot write outside `dest_root`.
pub fn resolve_safe_destination(dest_root: &Path, relative: &Path) -> Result<PathBuf, ArchiveError> {
    resolve_safe_destination_impl(dest_root, relative, None)
}

/// Resolves a sanitized relative entry path under `dest_root` while caching verified ancestor
/// directories so multi-thousand-entry archives avoid redundant `symlink_metadata` syscalls.
pub fn resolve_safe_destination_cached(
    dest_root: &Path,
    relative: &Path,
    verified_dirs: &mut HashSet<PathBuf>,
) -> Result<PathBuf, ArchiveError> {
    resolve_safe_destination_impl(dest_root, relative, Some(verified_dirs))
}

/// Checks whether a symlink entry's link target stays strictly inside `dest_root`.
/// Any absolute target, prefix, or `..` escaping the destination root is blocked.
pub fn validate_symlink_target(
    dest_root: &Path,
    entry_rel_path: &Path,
    link_target: &Path,
) -> Result<(), ArchiveError> {
    if link_target.is_absolute() {
        return Err(ArchiveError::SymlinkBlocked(format!(
            "Absolute symlink target blocked: {}",
            link_target.display()
        )));
    }

    let normalized_target = link_target.to_string_lossy().replace('\\', "/");
    let mut depth_stack: Vec<String> = entry_rel_path
        .parent()
        .map(|p| {
            p.components()
                .filter_map(|c| match c {
                    Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
                    _ => None,
                })
                .collect()
        })
        .unwrap_or_default();

    for component in Path::new(&normalized_target).components() {
        match component {
            Component::Normal(part) => depth_stack.push(part.to_string_lossy().into_owned()),
            Component::CurDir => {}
            Component::ParentDir => {
                if depth_stack.pop().is_none() {
                    return Err(ArchiveError::SymlinkBlocked(format!(
                        "Symlink escapes destination {}: {} -> {}",
                        dest_root.display(),
                        entry_rel_path.display(),
                        link_target.display()
                    )));
                }
            }
            Component::RootDir | Component::Prefix(_) => {
                return Err(ArchiveError::SymlinkBlocked(format!(
                    "Rooted symlink target blocked: {}",
                    link_target.display()
                )));
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_parent_traversal_and_absolute_paths() {
        assert!(matches!(
            sanitize_entry_path("../secret.txt"),
            Err(ArchiveError::PathTraversal(_))
        ));
        assert!(matches!(
            sanitize_entry_path("foo/../../bar.txt"),
            Err(ArchiveError::PathTraversal(_))
        ));
        assert!(matches!(
            sanitize_entry_path("/etc/passwd"),
            Err(ArchiveError::PathTraversal(_))
        ));
        assert!(matches!(
            sanitize_entry_path("C:\\Windows\\System32\\cmd.exe"),
            Err(ArchiveError::PathTraversal(_))
        ));
        assert!(matches!(
            sanitize_entry_path("bad\0name.txt"),
            Err(ArchiveError::InvalidPath(_))
        ));
    }

    #[test]
    fn normalizes_valid_relative_paths() {
        let p = sanitize_entry_path("assets\\img\\./logo.svg").expect("valid path");
        assert_eq!(p, PathBuf::from("assets").join("img").join("logo.svg"));
    }

    #[test]
    fn rejects_escaping_and_absolute_symlinks() {
        let root = Path::new("D:\\Extract");
        assert!(matches!(
            validate_symlink_target(root, Path::new("sub/link"), Path::new("../../outside.txt")),
            Err(ArchiveError::SymlinkBlocked(_))
        ));
        assert!(matches!(
            validate_symlink_target(root, Path::new("link"), Path::new("/etc/passwd")),
            Err(ArchiveError::SymlinkBlocked(_))
        ));
        assert!(validate_symlink_target(
            root,
            Path::new("sub/link"),
            Path::new("../sibling.txt")
        )
        .is_ok());
    }

    #[test]
    fn blocks_windows_reserved_device_names_and_trailing_dots() {
        for bad in ["CON", "con.txt", "sub/NUL.log", "COM1", "LPT9.dat", "foo. ", "bar."] {
            assert!(
                sanitize_entry_path(bad).is_err(),
                "Expected Windows unsafe path {bad:?} to be rejected"
            );
        }
    }

    #[test]
    fn cached_destination_resolver_matches_and_caches_verified_parents() {
        let tmp = tempfile::TempDir::new().unwrap();
        let dest = tmp.path();
        std::fs::create_dir_all(dest.join("a/b")).unwrap();
        let mut cache = std::collections::HashSet::new();

        let p1 = resolve_safe_destination_cached(dest, Path::new("a/b/one.txt"), &mut cache).unwrap();
        let p2 = resolve_safe_destination_cached(dest, Path::new("a/b/two.txt"), &mut cache).unwrap();
        assert_eq!(p1, dest.join("a/b/one.txt"));
        assert_eq!(p2, dest.join("a/b/two.txt"));
        assert!(cache.contains(&dest.join("a")));
        assert!(cache.contains(&dest.join("a/b")));
        assert!(resolve_safe_destination_cached(dest, Path::new("../escape.txt"), &mut cache).is_err());
    }
}
