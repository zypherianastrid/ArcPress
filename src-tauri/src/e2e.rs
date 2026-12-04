//! Conditional E2E test harness (`APP_E2E=1`) compiled ONLY in debug/test builds.
//! Production release builds (`not(debug_assertions)`) always evaluate `is_e2e_mode()` as `false`.

#[cfg(debug_assertions)]
use std::path::PathBuf;

pub fn is_e2e_mode_for(debug_build: bool, env_val: Option<&str>) -> bool {
    if !debug_build {
        return false;
    }
    matches!(env_val, Some("1"))
}

#[cfg(debug_assertions)]
pub fn is_e2e_mode() -> bool {
    let val = std::env::var("APP_E2E").ok();
    is_e2e_mode_for(true, val.as_deref())
}

#[cfg(not(debug_assertions))]
pub fn is_e2e_mode() -> bool {
    false
}

#[cfg(debug_assertions)]
fn e2e_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("APP_E2E_DATA_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            let _ = std::fs::create_dir_all(&p);
            return p;
        }
    }
    let fallback = std::env::temp_dir().join("archivepeak_e2e_data");
    let _ = std::fs::create_dir_all(&fallback);
    fallback
}

#[cfg(debug_assertions)]
fn default_fixtures_dir() -> PathBuf {
    let candidates = [
        PathBuf::from("qa").join("fixtures"),
        PathBuf::from("..").join("qa").join("fixtures"),
    ];
    for c in candidates {
        if c.is_dir() {
            return std::fs::canonicalize(&c).unwrap_or(c);
        }
    }
    e2e_data_dir()
}

#[tauri::command]
pub fn is_e2e_harness_active() -> bool {
    is_e2e_mode()
}

#[tauri::command]
pub fn e2e_resolve_dialog(kind: String, default_path: Option<String>) -> Option<Vec<String>> {
    #[cfg(not(debug_assertions))]
    {
        let _ = (kind, default_path);
        None
    }

    #[cfg(debug_assertions)]
    {
        if !is_e2e_mode() {
            return None;
        }
        let data_dir = e2e_data_dir();
        let queue_file = data_dir.join("next_dialog.json");
        if let Ok(raw) = std::fs::read_to_string(&queue_file) {
            let _ = std::fs::remove_file(&queue_file);
            if let Ok(list) = serde_json::from_str::<Vec<String>>(&raw) {
                return Some(list);
            }
        }

        let fixtures = default_fixtures_dir();
        match kind.as_str() {
            "open_dir" => {
                let out = data_dir.join("extracted_out");
                let _ = std::fs::create_dir_all(&out);
                Some(vec![out.to_string_lossy().into_owned()])
            }
            "save_archive" | "save_file" => {
                let target = match default_path.filter(|s| !s.trim().is_empty()) {
                    Some(raw) => {
                        let p = PathBuf::from(&raw);
                        if p.is_absolute() {
                            p
                        } else {
                            data_dir.join(p)
                        }
                    }
                    None => data_dir.join("e2e_output.zip"),
                };
                Some(vec![target.to_string_lossy().into_owned()])
            }
            _ => {
                let sample = fixtures.join("sample.zip");
                Some(vec![sample.to_string_lossy().into_owned()])
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn e2e_mode_is_disabled_in_release_builds() {
        assert!(!is_e2e_mode_for(false, Some("1")));
        assert!(!is_e2e_mode_for(false, Some("0")));
        assert!(!is_e2e_mode_for(false, None));
        assert!(is_e2e_mode_for(true, Some("1")));
        assert!(!is_e2e_mode_for(true, Some("0")));
        assert!(!is_e2e_mode_for(true, None));
    }

    #[test]
    fn e2e_dialog_queue_pops_one_shot_paths() {
        let prev_e2e = std::env::var("APP_E2E").ok();
        let prev_dir = std::env::var("APP_E2E_DATA_DIR").ok();
        let tmp = tempfile::TempDir::new().unwrap();
        std::env::set_var("APP_E2E", "1");
        std::env::set_var("APP_E2E_DATA_DIR", tmp.path());

        let q = tmp.path().join("next_dialog.json");
        std::fs::write(&q, r#"["C:\\tmp\\a.zip","C:\\tmp\\b.zip"]"#).unwrap();
        let first = e2e_resolve_dialog("open_files".into(), None).unwrap();
        assert_eq!(first, vec!["C:\\tmp\\a.zip", "C:\\tmp\\b.zip"]);
        assert!(!q.exists(), "One-shot queue file should be consumed");

        match prev_e2e {
            Some(v) => std::env::set_var("APP_E2E", v),
            None => std::env::remove_var("APP_E2E"),
        }
        match prev_dir {
            Some(v) => std::env::set_var("APP_E2E_DATA_DIR", v),
            None => std::env::remove_var("APP_E2E_DATA_DIR"),
        }
    }
}
