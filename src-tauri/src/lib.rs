pub mod commands;
pub mod engine;
pub mod error;
pub mod jobs;
pub mod security;
pub mod system;

use commands::archive::BackendState;
use system::StartupActionState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(BackendState::default())
        .manage(StartupActionState::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            system::handle_second_instance(app, args, cwd);
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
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
            commands::tools::compute_checksum,
            commands::tools::convert_archive_job,
            commands::tools::merge_archives_job,
            commands::tools::benchmark_compression,
            commands::system::take_startup_action,
            commands::system::get_os_integration_status,
            commands::system::set_explorer_context_menu,
            commands::system::set_file_associations,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ArchivePeak");
}
