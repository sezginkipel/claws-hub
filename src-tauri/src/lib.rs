mod compx;

use compx::{
    compute_diff_chunks, default_preview_config, encode_config_onto_eeprom, ensure_factory_backup,
    factory_backup_path, load_factory_backup, parse_eeprom, CompXDriver, CompXError,
    DeviceInfoSummary, HardwareMacro, MouseConfig,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};

fn app_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
}

fn backup_dir(app: &AppHandle) -> PathBuf {
    app_dir(app).join("backups")
}

fn profiles_path(app: &AppHandle) -> PathBuf {
    app_dir(app).join("profiles.json")
}

#[derive(Serialize)]
struct SyncResponse {
    device: DeviceInfoSummary,
    config: MouseConfig,
    is_live_data: bool,
    message: String,
}

#[derive(Serialize)]
struct BatteryPollResponse {
    connected: bool,
    awake: bool,
    connection_mode: String,
    battery_percent: Option<u8>,
    charging: bool,
    voltage_mv: Option<u16>,
}

#[derive(Serialize)]
struct ApplyResponse {
    written_chunks: usize,
    written_bytes: usize,
    config: MouseConfig,
    message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SavedProfile {
    id: String,
    name: String,
    description: String,
    config: MouseConfig,
}

fn update_tray_tooltip(app: &AppHandle, pct: Option<u8>, charging: bool, mode: &str) {
    if let Some(tray) = app.tray_by_id("claws-tray") {
        let tip = match pct {
            Some(p) if charging => format!("Claws Hub • %{p} (Şarj Oluyor) • {mode}"),
            Some(p) => format!("Claws Hub • Pil %{p} • {mode}"),
            None => format!("Claws Hub • Uyku / Bağlı Değil"),
        };
        let _ = tray.set_tooltip(Some(tip));
    }
}

#[tauri::command]
fn get_device_and_config(app: AppHandle) -> Result<SyncResponse, String> {
    let dir = backup_dir(&app);

    let driver = match CompXDriver::open() {
        Ok(d) => d,
        Err(e) => {
            update_tray_tooltip(&app, None, false, "Bağlı Değil");
            return Ok(SyncResponse {
                device: DeviceInfoSummary {
                    connected: false,
                    awake: false,
                    connection_mode: "Bağlı Değil".into(),
                    vendor_id: 0x3554,
                    product_id: 0xF512,
                    product_name: "Claws Crossfire Air v1".into(),
                    manufacturer: "CompX".into(),
                    path: String::new(),
                    battery_percent: None,
                    charging: false,
                    voltage_mv: None,
                    factory_backup_exists: false,
                    factory_backup_path: dir.to_string_lossy().to_string(),
                },
                config: default_preview_config(),
                is_live_data: false,
                message: e.to_string(),
            });
        }
    };

    let conn_mode = driver.connection_mode();
    let bpath = factory_backup_path(&dir, driver.vendor_id, driver.product_id);

    let (battery_percent, charging, voltage_mv, awake) = match driver.read_battery() {
        Ok((pct, chg, mv)) => (Some(pct), chg, mv, true),
        Err(CompXError::MouseAsleep) => (None, false, None, false),
        Err(_) => (None, false, None, driver.check_online().unwrap_or(false)),
    };

    update_tray_tooltip(&app, battery_percent, charging, &conn_mode);

    if !awake {
        return Ok(SyncResponse {
            device: DeviceInfoSummary {
                connected: true,
                awake: false,
                connection_mode: conn_mode,
                vendor_id: driver.vendor_id,
                product_id: driver.product_id,
                product_name: driver.product_name,
                manufacturer: driver.manufacturer,
                path: driver.path,
                battery_percent,
                charging,
                voltage_mv,
                factory_backup_exists: bpath.exists(),
                factory_backup_path: bpath.to_string_lossy().to_string(),
            },
            config: default_preview_config(),
            is_live_data: false,
            message: "Alıcı bağlı ancak mouse şu an uyku modunda. Verileri okumak için mouse'u hareket ettirin veya tıklayın ve Yenile'ye basın.".into(),
        });
    }

    match driver.read_eeprom() {
        Ok(raw) => {
            let saved_path = ensure_factory_backup(&dir, driver.vendor_id, driver.product_id, &raw)
                .unwrap_or(bpath.clone());
            let cfg = parse_eeprom(&raw);
            Ok(SyncResponse {
                device: DeviceInfoSummary {
                    connected: true,
                    awake: true,
                    connection_mode: conn_mode,
                    vendor_id: driver.vendor_id,
                    product_id: driver.product_id,
                    product_name: driver.product_name,
                    manufacturer: driver.manufacturer,
                    path: driver.path,
                    battery_percent,
                    charging,
                    voltage_mv,
                    factory_backup_exists: saved_path.exists(),
                    factory_backup_path: saved_path.to_string_lossy().to_string(),
                },
                config: cfg,
                is_live_data: true,
                message: "Mouse donanımından canlı ayarlar okundu ve fabrika yedeği güvenceye alındı.".into(),
            })
        }
        Err(e) => Ok(SyncResponse {
            device: DeviceInfoSummary {
                connected: true,
                awake: false,
                connection_mode: conn_mode,
                vendor_id: driver.vendor_id,
                product_id: driver.product_id,
                product_name: driver.product_name,
                manufacturer: driver.manufacturer,
                path: driver.path,
                battery_percent,
                charging,
                voltage_mv,
                factory_backup_exists: bpath.exists(),
                factory_backup_path: bpath.to_string_lossy().to_string(),
            },
            config: default_preview_config(),
            is_live_data: false,
            message: e.to_string(),
        }),
    }
}

#[tauri::command]
fn poll_battery_only(app: AppHandle) -> Result<BatteryPollResponse, String> {
    let driver = match CompXDriver::open() {
        Ok(d) => d,
        Err(_) => {
            update_tray_tooltip(&app, None, false, "Bağlı Değil");
            return Ok(BatteryPollResponse {
                connected: false,
                awake: false,
                connection_mode: "Bağlı Değil".into(),
                battery_percent: None,
                charging: false,
                voltage_mv: None,
            });
        }
    };
    let mode = driver.connection_mode();
    match driver.read_battery() {
        Ok((pct, chg, mv)) => {
            update_tray_tooltip(&app, Some(pct), chg, &mode);
            Ok(BatteryPollResponse {
                connected: true,
                awake: true,
                connection_mode: mode,
                battery_percent: Some(pct),
                charging: chg,
                voltage_mv: mv,
            })
        }
        Err(_) => {
            update_tray_tooltip(&app, None, false, &mode);
            Ok(BatteryPollResponse {
                connected: true,
                awake: false,
                connection_mode: mode,
                battery_percent: None,
                charging: false,
                voltage_mv: None,
            })
        }
    }
}

#[tauri::command]
fn apply_config_safe(
    app: AppHandle,
    config: MouseConfig,
    read_only_mode: bool,
) -> Result<ApplyResponse, String> {
    if read_only_mode {
        return Err("Salt-Okunur Güvenlik Modu aktif! Donanıma yazmak için üst bardaki Güvenlik Kilidini açın.".into());
    }

    let dir = backup_dir(&app);
    let driver = CompXDriver::open().map_err(|e| e.to_string())?;
    let current_eeprom = driver.read_eeprom().map_err(|e| e.to_string())?;

    ensure_factory_backup(&dir, driver.vendor_id, driver.product_id, &current_eeprom)
        .map_err(|e| e.to_string())?;

    let target_eeprom =
        encode_config_onto_eeprom(&current_eeprom, &config).map_err(|e| e.to_string())?;
    let diffs = compute_diff_chunks(&current_eeprom, &target_eeprom);

    if diffs.is_empty() {
        return Ok(ApplyResponse {
            written_chunks: 0,
            written_bytes: 0,
            config: parse_eeprom(&current_eeprom),
            message: "Değişiklik yok — mouse ayarları zaten güncel.".into(),
        });
    }

    let mut total_bytes = 0usize;
    for (addr, bytes) in &diffs {
        driver
            .write_eeprom_chunk_verified(*addr, bytes)
            .map_err(|e| e.to_string())?;
        total_bytes += bytes.len();
    }

    let verified_eeprom = driver.read_eeprom().map_err(|e| e.to_string())?;
    Ok(ApplyResponse {
        written_chunks: diffs.len(),
        written_bytes: total_bytes,
        config: parse_eeprom(&verified_eeprom),
        message: format!(
            "{} blok ({} byte) güvenli şekilde yazıldı ve geri okunarak doğrulandı.",
            diffs.len(),
            total_bytes
        ),
    })
}

#[tauri::command]
fn restore_factory_backup(app: AppHandle, read_only_mode: bool) -> Result<ApplyResponse, String> {
    if read_only_mode {
        return Err("Geri yükleme için önce Salt-Okunur Güvenlik Kilidini kapatın.".into());
    }
    let dir = backup_dir(&app);
    let driver = CompXDriver::open().map_err(|e| e.to_string())?;
    let backup =
        load_factory_backup(&dir, driver.vendor_id, driver.product_id).map_err(|e| e.to_string())?;
    let current_eeprom = driver.read_eeprom().map_err(|e| e.to_string())?;
    let diffs = compute_diff_chunks(&current_eeprom, &backup.raw_eeprom);

    let mut total_bytes = 0usize;
    for (addr, bytes) in &diffs {
        driver
            .write_eeprom_chunk_verified(*addr, bytes)
            .map_err(|e| e.to_string())?;
        total_bytes += bytes.len();
    }

    let verified_eeprom = driver.read_eeprom().map_err(|e| e.to_string())?;
    Ok(ApplyResponse {
        written_chunks: diffs.len(),
        written_bytes: total_bytes,
        config: parse_eeprom(&verified_eeprom),
        message: format!("Fabrika yedeği ({total_bytes} byte) başarıyla geri yüklendi."),
    })
}

#[tauri::command]
fn read_hardware_macro(slot: usize) -> Result<HardwareMacro, String> {
    let driver = CompXDriver::open().map_err(|e| e.to_string())?;
    driver.read_macro_slot(slot).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_hardware_macro(
    macro_def: HardwareMacro,
    read_only_mode: bool,
) -> Result<String, String> {
    if read_only_mode {
        return Err("Salt-Okunur Güvenlik Modu aktif! Makro yazmak için üst bardaki kilidi açın.".into());
    }
    let driver = CompXDriver::open().map_err(|e| e.to_string())?;
    let bytes = driver
        .write_macro_slot_verified(&macro_def)
        .map_err(|e| e.to_string())?;
    Ok(format!(
        "Slot #{} ('{}', {} adım, {} byte) mouse hafızasına yazıldı ve doğrulandı.",
        macro_def.slot + 1,
        macro_def.name,
        macro_def.steps.len(),
        bytes
    ))
}

fn default_profiles() -> Vec<SavedProfile> {
    let mut fps = default_preview_config();
    fps.polling_rate_hz = 1000;
    fps.dpi_count = 3;
    fps.active_dpi = 0;
    fps.dpi_stages[0].dpi_x = 800;
    fps.dpi_stages[0].dpi_y = 800;
    fps.dpi_stages[1].dpi_x = 1600;
    fps.dpi_stages[1].dpi_y = 1600;
    fps.debounce_ms = 2;
    fps.angle_snapping = false;
    fps.motion_sync = true;

    let mut work = default_preview_config();
    work.polling_rate_hz = 500;
    work.dpi_count = 3;
    work.active_dpi = 1;
    work.debounce_ms = 6;
    work.sleep_time_sec = 300;

    let mut eco = default_preview_config();
    eco.polling_rate_hz = 250;
    eco.main_light.mode = 4; // RGB Off
    eco.wheel_led_brightness = 2;
    eco.sleep_time_sec = 60;

    vec![
        SavedProfile {
            id: "preset-fps".into(),
            name: "FPS Rekabetçi".into(),
            description: "1000 Hz • 800 DPI • 2ms Debounce • Motion Sync".into(),
            config: fps,
        },
        SavedProfile {
            id: "preset-work".into(),
            name: "Günlük Çalışma".into(),
            description: "500 Hz • 1600 DPI • Dengeli Pil".into(),
            config: work,
        },
        SavedProfile {
            id: "preset-eco".into(),
            name: "Maksimum Pil".into(),
            description: "250 Hz • RGB Kapalı • 60s Uyku".into(),
            config: eco,
        },
    ]
}

#[tauri::command]
fn list_profiles(app: AppHandle) -> Result<Vec<SavedProfile>, String> {
    let path = profiles_path(&app);
    if !path.exists() {
        let defaults = default_profiles();
        let _ = fs::create_dir_all(app_dir(&app));
        let _ = fs::write(&path, serde_json::to_string_pretty(&defaults).unwrap_or_default());
        return Ok(defaults);
    }
    let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let profiles: Vec<SavedProfile> = serde_json::from_str(&text).unwrap_or_else(|_| default_profiles());
    Ok(profiles)
}

#[tauri::command]
fn save_profile(app: AppHandle, profile: SavedProfile) -> Result<Vec<SavedProfile>, String> {
    let mut profiles = list_profiles(app.clone())?;
    if let Some(existing) = profiles.iter_mut().find(|p| p.id == profile.id) {
        *existing = profile;
    } else {
        profiles.push(profile);
    }
    let _ = fs::create_dir_all(app_dir(&app));
    let json = serde_json::to_string_pretty(&profiles).map_err(|e| e.to_string())?;
    fs::write(profiles_path(&app), json).map_err(|e| e.to_string())?;
    Ok(profiles)
}

#[tauri::command]
fn delete_profile(app: AppHandle, id: String) -> Result<Vec<SavedProfile>, String> {
    let mut profiles = list_profiles(app.clone())?;
    profiles.retain(|p| p.id != id);
    let json = serde_json::to_string_pretty(&profiles).map_err(|e| e.to_string())?;
    fs::write(profiles_path(&app), json).map_err(|e| e.to_string())?;
    Ok(profiles)
}

#[tauri::command]
fn get_autostart() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::*;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(run) = hkcu.open_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Run") {
            let val: Result<String, _> = run.get_value("ClawsHub");
            return Ok(val.is_ok());
        }
        Ok(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(false)
    }
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::*;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (run, _) = hkcu
            .create_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Run")
            .map_err(|e| e.to_string())?;
        if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let cmd = format!("\"{}\"", exe.to_string_lossy());
            run.set_value("ClawsHub", &cmd).map_err(|e| e.to_string())?;
        } else {
            let _ = run.delete_value("ClawsHub");
        }
        Ok(enabled)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = enabled;
        Ok(false)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let open_i = MenuItem::with_id(app, "open", "Claws Hub'ı Aç", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "Tamamen Çık", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_i, &quit_i])?;

            let icon_bytes = include_bytes!("../icons/icon.png");
            let icon = Image::from_bytes(icon_bytes)?;

            let _tray = TrayIconBuilder::with_id("claws-tray")
                .icon(icon)
                .menu(&menu)
                .tooltip("Claws Hub — Crossfire Air v1")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                })
                .build(app)?;

            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_device_and_config,
            poll_battery_only,
            apply_config_safe,
            restore_factory_backup,
            read_hardware_macro,
            write_hardware_macro,
            list_profiles,
            save_profile,
            delete_profile,
            get_autostart,
            set_autostart
        ])
        .run(tauri::generate_context!())
        .expect("Claws Hub başlatılırken hata oluştu");
}
