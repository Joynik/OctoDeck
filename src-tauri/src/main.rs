#[cfg(not(all(target_os = "macos", target_arch = "aarch64")))]
compile_error!("OctoDeck requires Apple Silicon.");

mod auth;
mod backup;
mod brew;
mod diagnostics;
mod disk;
mod github;
mod global;
mod insights;
mod local_paths;
mod locations;
mod mac_apps;
mod receipts;
mod storage;

#[tauri::command]
fn reveal_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.show().map_err(|error| error.to_string())?;
    window.set_focus().map_err(|error| error.to_string())
}

fn main() -> tauri::Result<()> {
    tauri::Builder::default()
        .manage(brew::Store::default())
        .on_window_event(|_, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && brew::journal::prevent_close()
            {
                api.prevent_close()
            }
        })
        .invoke_handler(tauri::generate_handler![
            reveal_window,
            insights::manager_paths,
            insights::command_conflicts,
            disk::space_candidates,
            global::resident_models,
            auth::security_rules,
            brew::remote::remote_inventory,
            brew::remote::remote_action,
            backup::github_backup,
            auth::authorize_restore,
            auth::authorize_batch,
            brew::catalog::release_quarantine,
            diagnostics::diagnostic,
            storage::preferences,
            storage::configure_preferences,
            storage::export_data,
            github::github_status,
            github::github_login,
            storage::previous_settings,
            locations::package_location,
            local_paths::local_paths,
            mac_apps::mac_apps,
            global::availability::manager_status,
            global::versions::manager_versions,
            global::availability::start_ollama,
            global::inventory_global,
            global::registry::registry_info,
            global::registry::registry_stats,
            global::access::disk_access,
            global::access::disk_settings,
            global::global_action,
            global::preview_global_upgrades,
            brew::preview_brew_upgrades,
            global::store_info,
            global::skill_info::skill_info,
            global::search_global,
            storage::persist,
            storage::snapshot,
            disk::disk_usage,
            receipts::receipt_changes,
            brew::inventory::load,
            brew::managers::manager_offers,
            brew::managers::install_manager,
            brew::tools::tool,
            brew::service::service_file,
            brew::catalog::applications,
            brew::catalog::media,
            brew::catalog::show_application,
            brew::catalog::open_website,
            brew::catalog::release_notes,
            brew::catalog::local_info,
            brew::catalog::app_icon,
            brew::catalog::protection,
            brew::catalog::discovery,
            brew::provider::catalog_metadata,
            brew::journal::activity,
            brew::journal::tool_output,
            brew::change,
            brew::manage,
            brew::versions::version_options,
            brew::versions::version_history,
            brew::versions::apply_version,
            brew::upgrade_selected,
            brew::details,
            brew::bootstrap
        ])
        .run(tauri::generate_context!())
}
