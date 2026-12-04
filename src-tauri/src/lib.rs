pub mod commands;
pub mod e2e;
pub mod engine;
pub mod error;
pub mod jobs;
pub mod security;
pub mod system;

use commands::archive::BackendState;
use system::StartupActionState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut win_state_builder = tauri_plugin_window_state::Builder::default()
        .with_state_flags(
            tauri_plugin_window_state::StateFlags::all()
                - tauri_plugin_window_state::StateFlags::VISIBLE,
        );
    if system::is_compact_cli_launch() || e2e::is_e2e_mode() {
        win_state_builder = win_state_builder.with_denylist(&["main"]);
    }

    let builder = tauri::Builder::default()
        .manage(BackendState::default())
        .manage(StartupActionState::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            system::handle_second_instance(app, args, cwd);
        }))
        .plugin(win_state_builder.build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            system::configure_main_window(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_meta,
            commands::archive::create_archive_job,
            commands::archive::extract_archive_job,
            commands::archive::test_archive_job,
            commands::archive::list_archive,
            commands::archive::estimate_archive,
            commands::archive::pause_job,
            commands::archive::resume_job,
            commands::archive::cancel_job,
            commands::archive::list_jobs,
            commands::archive::set_max_concurrency,
            commands::archive::preview_archive_entry,
            commands::archive::add_archive_entries,
            commands::archive::rename_archive_entry,
            commands::archive::delete_archive_entries,
            commands::archive::get_archive_comment,
            commands::archive::set_archive_comment,
            commands::tools::compute_checksum,
            commands::tools::save_sha256_checksum_file,
            commands::tools::verify_checksum_manifest_cmd,
            commands::tools::save_history_csv,
            commands::tools::convert_archive_job,
            commands::tools::merge_archives_job,
            commands::tools::benchmark_compression,
            commands::tools::get_perf_hardware_profile,
            commands::tools::get_gpu_capabilities,
            commands::tools::run_gpu_compute_benchmark,
            commands::tools::set_gpu_acceleration_policy,
            commands::tools::get_gpu_acceleration_policy,
            commands::tools::generate_ed25519_keypair,
            commands::tools::sign_archive_ed25519,
            commands::tools::verify_archive_ed25519,
            commands::tools::cascade_vault_encrypt,
            commands::tools::cascade_vault_decrypt,
            commands::tools::run_backup_profile,
            commands::tools::verify_update_manifest,
            commands::system::take_startup_action,
            commands::system::get_os_integration_status,
            commands::system::set_explorer_context_menu,
            commands::system::set_file_associations,
            commands::system::reveal_in_explorer,
            commands::system::inspect_paths_metadata,
            commands::system::list_local_directory,
            commands::system::get_windows_accent_color,
            commands::system::show_main_window,
            e2e::is_e2e_harness_active,
            e2e::e2e_resolve_dialog,
        ]);

    // [OPTIMASI-01] Log fatal runtime startup error cleanly instead of uninformative expect panic
    if let Err(err) = builder.run(tauri::generate_context!()) {
        eprintln!("ArchivePeak failed to start: {err}");
    }
}
