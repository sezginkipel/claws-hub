use hidapi::{HidApi, HidDevice};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;
use thiserror::Error;

/// Known CompX Vendor IDs (0x3554 = Shenzhen Jiangmeng / Claws Crossfire Air v1)
pub const COMPX_VIDS: &[u16] = &[0x3554, 0x25A7];
pub const COMPX_USAGE_PAGE: u16 = 0xFF02;
pub const COMPX_USAGE: u16 = 0x0002;
pub const REPORT_ID_OUT: u8 = 0x08;
pub const EEPROM_CONFIG_SIZE: usize = 0xC0; // 192 bytes (0x00..=0xBF)
pub const MACRO_ZONE_START: u16 = 0x0300;
pub const MACRO_SLOT_STRIDE: u16 = 0x0180; // 384 bytes per slot
pub const MACRO_MAX_SLOTS: usize = 6;
pub const MACRO_MAX_STEPS: usize = 70;

#[derive(Debug, Error)]
pub enum CompXError {
    #[error("HID API hatası: {0}")]
    Hid(#[from] hidapi::HidError),
    #[error("Claws / CompX uyumlu mouse bulunamadı (VID 0x3554, UsagePage 0xFF02).")]
    DeviceNotFound,
    #[error("Mouse şu an uyku modunda veya 2.4GHz bağlantısı aktif değil. Lütfen mouse'u hareket ettirin veya tıklayın.")]
    MouseAsleep,
    #[error("Cihaz yanıt vermedi (zaman aşımı).")]
    Timeout,
    #[error("Güvenlik engeli: {0}")]
    SafetyViolation(String),
    #[error("Dosya I/O hatası: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON hatası: {0}")]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceInfoSummary {
    pub connected: bool,
    pub awake: bool,
    pub connection_mode: String,
    pub vendor_id: u16,
    pub product_id: u16,
    pub product_name: String,
    pub manufacturer: String,
    pub path: String,
    pub battery_percent: Option<u8>,
    pub charging: bool,
    pub voltage_mv: Option<u16>,
    pub factory_backup_exists: bool,
    pub factory_backup_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MacroStep {
    /// 1 = Key/Button Down, 2 = Key/Button Up
    pub event_type: u8,
    /// 0 = Keyboard HID key, 4 = Mouse button, 5 = Pure delay
    pub category: u8,
    /// USB HID scancode or mouse button bitmask
    pub code: u8,
    /// Delay after this event in milliseconds
    pub delay_ms: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HardwareMacro {
    pub slot: usize,
    pub name: String,
    /// 1..=255 = repeat N times, 0xFE = while held, 0xFF = toggle
    pub repeat_mode: u8,
    pub steps: Vec<MacroStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DpiStage {
    pub index: usize,
    pub dpi_x: u16,
    pub dpi_y: u16,
    pub color_r: u8,
    pub color_g: u8,
    pub color_b: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ButtonMapping {
    pub slot: usize,
    pub label: String,
    pub action_type: u8,
    pub param_a: u8,
    pub param_b: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MainLightConfig {
    pub mode: u8,
    pub r: u8,
    pub g: u8,
    pub b: u8,
    pub speed: u8,
    pub brightness: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MouseConfig {
    pub polling_rate_hz: u16,
    pub dpi_count: u8,
    pub active_dpi: u8,
    pub lod_mm: u8,
    pub dpi_stages: Vec<DpiStage>,
    pub wheel_led_mode: u8,
    pub wheel_led_brightness: u8,
    pub buttons: Vec<ButtonMapping>,
    pub main_light: MainLightConfig,
    pub debounce_ms: u8,
    pub motion_sync: bool,
    pub sleep_time_sec: u16,
    pub angle_snapping: bool,
    pub ripple_control: bool,
    pub raw_eeprom: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FactoryBackupFile {
    pub created_at: String,
    pub vendor_id: u16,
    pub product_id: u16,
    pub raw_eeprom: Vec<u8>,
}

/// CompX checksum for outgoing 17-byte report (bytes 0..16 summed, subtracted from 0x55)
fn build_packet(cmd: u8, addr: u16, data: &[u8]) -> [u8; 17] {
    let mut pkt = [0u8; 17];
    pkt[0] = REPORT_ID_OUT;
    pkt[1] = cmd;
    pkt[2] = 0x00;
    pkt[3] = ((addr >> 8) & 0xFF) as u8;
    pkt[4] = (addr & 0xFF) as u8;
    let len = data.len().min(10);
    pkt[5] = len as u8;
    pkt[6..6 + len].copy_from_slice(&data[..len]);
    let sum: u8 = pkt[0..16].iter().fold(0u8, |acc, &b| acc.wrapping_add(b));
    pkt[16] = 0x55u8.wrapping_sub(sum);
    pkt
}

/// CompX read-memory request packet (cmd = 0x08)
fn build_read_packet(addr: u16, len: u8) -> [u8; 17] {
    let mut pkt = [0u8; 17];
    pkt[0] = REPORT_ID_OUT;
    pkt[1] = 0x08;
    pkt[2] = 0x00;
    pkt[3] = ((addr >> 8) & 0xFF) as u8;
    pkt[4] = (addr & 0xFF) as u8;
    pkt[5] = len.min(10);
    let sum: u8 = pkt[0..16].iter().fold(0u8, |acc, &b| acc.wrapping_add(b));
    pkt[16] = 0x55u8.wrapping_sub(sum);
    pkt
}

fn ctrl_byte(bytes: &[u8]) -> u8 {
    let sum = bytes.iter().fold(0u8, |acc, &b| acc.wrapping_add(b));
    0x55u8.wrapping_sub(sum)
}

fn pair_bytes(v: u8) -> [u8; 2] {
    [v, 0x55u8.wrapping_sub(v)]
}

pub struct CompXDriver {
    device: HidDevice,
    pub vendor_id: u16,
    pub product_id: u16,
    pub product_name: String,
    pub manufacturer: String,
    pub path: String,
}

impl CompXDriver {
    pub fn open() -> Result<Self, CompXError> {
        let api = HidApi::new()?;
        for info in api.device_list() {
            if COMPX_VIDS.contains(&info.vendor_id())
                && info.usage_page() == COMPX_USAGE_PAGE
                && info.usage() == COMPX_USAGE
            {
                let path = info.path().to_string_lossy().to_string();
                let device = info.open_device(&api)?;
                return Ok(Self {
                    device,
                    vendor_id: info.vendor_id(),
                    product_id: info.product_id(),
                    product_name: info
                        .product_string()
                        .unwrap_or("Claws Crossfire Air v1")
                        .to_string(),
                    manufacturer: info
                        .manufacturer_string()
                        .unwrap_or("CompX / Claws")
                        .to_string(),
                    path,
                });
            }
        }
        Err(CompXError::DeviceNotFound)
    }

    fn exchange(&self, pkt: &[u8; 17], expect_cmd: u8, expect_addr: Option<u16>) -> Result<[u8; 17], CompXError> {
        // Flush any stale queued input packets before sending
        let mut drain = [0u8; 17];
        while self.device.read_timeout(&mut drain, 5).unwrap_or(0) > 0 {}

        for _attempt in 0..4 {
            self.device.write(pkt)?;
            let mut resp = [0u8; 17];
            let n = self.device.read_timeout(&mut resp, 450)?;
            if n == 0 {
                thread::sleep(Duration::from_millis(25));
                continue;
            }
            // Some OS/HID backends omit report ID in read buffer (16 bytes vs 17 bytes)
            let aligned = if n == 16 && resp[0] == expect_cmd {
                let mut shifted = [0u8; 17];
                shifted[0] = REPORT_ID_OUT;
                shifted[1..17].copy_from_slice(&resp[0..16]);
                shifted
            } else {
                resp
            };

            if aligned[1] != expect_cmd {
                thread::sleep(Duration::from_millis(20));
                continue;
            }
            if let Some(addr) = expect_addr {
                let resp_addr = ((aligned[3] as u16) << 8) | (aligned[4] as u16);
                if resp_addr != addr {
                    thread::sleep(Duration::from_millis(20));
                    continue;
                }
            }
            // Status 0x01 indicates dongle is connected but mouse is asleep / not linked
            if aligned[2] == 0x01 {
                return Err(CompXError::MouseAsleep);
            }
            return Ok(aligned);
        }
        Err(CompXError::Timeout)
    }

    /// Read-only: Query connection/online status (cmd 0x03)
    pub fn check_online(&self) -> Result<bool, CompXError> {
        let pkt = build_packet(0x03, 0, &[]);
        match self.exchange(&pkt, 0x03, None) {
            Ok(resp) => Ok(resp[2] == 0x00 && resp[6] == 0x01),
            Err(CompXError::MouseAsleep) => Ok(false),
            Err(e) => Err(e),
        }
    }

    /// Read-only: Query battery level, charging state, and voltage (cmd 0x04)
    pub fn read_battery(&self) -> Result<(u8, bool, Option<u16>), CompXError> {
        let pkt = build_packet(0x04, 0, &[]);
        let resp = self.exchange(&pkt, 0x04, None)?;
        let raw_pct = resp[6];
        let charging = resp[7] != 0;
        let pct = if charging && raw_pct == 1 {
            100
        } else {
            raw_pct.min(100)
        };
        let mv = ((resp[8] as u16) << 8) | (resp[9] as u16);
        let voltage_mv = if (2500..=4500).contains(&mv) {
            Some(mv)
        } else {
            None
        };
        Ok((pct, charging, voltage_mv))
    }

    /// Read-only: Dump 192-byte configuration EEPROM (0x0000..0x00C0) using cmd 0x08
    pub fn read_eeprom(&self) -> Result<Vec<u8>, CompXError> {
        let mut out = vec![0u8; EEPROM_CONFIG_SIZE];
        let mut addr: usize = 0;
        while addr < EEPROM_CONFIG_SIZE {
            let chunk = (EEPROM_CONFIG_SIZE - addr).min(10);
            let pkt = build_read_packet(addr as u16, chunk as u8);
            let resp = self.exchange(&pkt, 0x08, Some(addr as u16))?;
            out[addr..addr + chunk].copy_from_slice(&resp[6..6 + chunk]);
            addr += chunk;
            thread::sleep(Duration::from_millis(8));
        }
        Ok(out)
    }

    /// SAFE WRITE: Only allows writing whitelisted user-config EEPROM range (0x00..0xC0).
    /// Writes in <=10-byte chunks and immediately reads back to verify integrity.
    pub fn write_eeprom_chunk_verified(&self, addr: u16, data: &[u8]) -> Result<(), CompXError> {
        if data.is_empty() || data.len() > 10 {
            return Err(CompXError::SafetyViolation(
                "Geçersiz yazma uzunluğu (1..=10 byte olmalı).".into(),
            ));
        }
        let end = (addr as usize) + data.len();
        if end > EEPROM_CONFIG_SIZE {
            return Err(CompXError::SafetyViolation(format!(
                "Güvenli kullanıcı yapılandırma alanı (0x00..0xC0) dışına yazma engellendi: 0x{addr:04X}"
            )));
        }

        let write_pkt = build_packet(0x07, addr, data);
        self.exchange(&write_pkt, 0x07, Some(addr))?;
        thread::sleep(Duration::from_millis(15));

        // Read-back verification
        let read_pkt = build_read_packet(addr, data.len() as u8);
        let verify = self.exchange(&read_pkt, 0x08, Some(addr))?;
        if &verify[6..6 + data.len()] != data {
            return Err(CompXError::SafetyViolation(format!(
                "Yazma doğrulama hatası @ 0x{addr:04X}: geri okunan değer eşleşmedi."
            )));
        }
        Ok(())
    }

    /// Detect whether connected via 2.4GHz receiver or direct USB-C cable
    pub fn connection_mode(&self) -> String {
        let lower = self.product_name.to_lowercase();
        if lower.contains("receiver") || lower.contains("dongle") || lower.contains("2.4g") {
            "2.4GHz Kablosuz".into()
        } else {
            "USB-C Kablolu".into()
        }
    }

    /// Read-only: Read onboard hardware macro from Zone 3 (0x300 + slot * 0x180)
    pub fn read_macro_slot(&self, slot: usize) -> Result<HardwareMacro, CompXError> {
        if slot >= MACRO_MAX_SLOTS {
            return Err(CompXError::SafetyViolation("Geçersiz makro slotu (0..5).".into()));
        }
        let base = MACRO_ZONE_START + (slot as u16) * MACRO_SLOT_STRIDE;

        // Read header: 1 byte count + 30 bytes name = 31 bytes
        let mut header = vec![0u8; 31];
        let mut off = 0usize;
        while off < 31 {
            let chunk = (31 - off).min(10);
            let pkt = build_read_packet(base + off as u16, chunk as u8);
            let resp = self.exchange(&pkt, 0x08, Some(base + off as u16))?;
            header[off..off + chunk].copy_from_slice(&resp[6..6 + chunk]);
            off += chunk;
            thread::sleep(Duration::from_millis(6));
        }

        let raw_count = header[0] as usize;
        let step_count = if raw_count == 0xFF { 0 } else { raw_count.min(MACRO_MAX_STEPS) };
        let name_bytes: Vec<u8> = header[1..31]
            .iter()
            .copied()
            .take_while(|&b| b != 0 && b != 0xFF)
            .collect();
        let name = String::from_utf8_lossy(&name_bytes).trim().to_string();

        let mut steps = Vec::with_capacity(step_count);
        let stream_bytes = step_count * 5;
        let mut raw_stream = vec![0u8; stream_bytes];
        let mut s_off = 0usize;
        while s_off < stream_bytes {
            let chunk = (stream_bytes - s_off).min(10);
            let addr = base + 0x1F + s_off as u16;
            let pkt = build_read_packet(addr, chunk as u8);
            let resp = self.exchange(&pkt, 0x08, Some(addr))?;
            raw_stream[s_off..s_off + chunk].copy_from_slice(&resp[6..6 + chunk]);
            s_off += chunk;
            thread::sleep(Duration::from_millis(6));
        }

        for i in 0..step_count {
            let b = &raw_stream[i * 5..i * 5 + 5];
            let event_type = (b[0] >> 6) & 0x03;
            let category = b[0] & 0x3F;
            let code = b[1];
            let delay_ms = ((b[3] as u16) << 8) | (b[4] as u16);
            steps.push(MacroStep {
                event_type,
                category,
                code,
                delay_ms,
            });
        }

        Ok(HardwareMacro {
            slot,
            name: if name.is_empty() { format!("Makro #{}", slot + 1) } else { name },
            repeat_mode: 1,
            steps,
        })
    }

    /// SAFE WRITE: Write onboard hardware macro strictly inside Zone 3 (0x300..0xC00) with read-back verification.
    pub fn write_macro_slot_verified(&self, m: &HardwareMacro) -> Result<usize, CompXError> {
        if m.slot >= MACRO_MAX_SLOTS {
            return Err(CompXError::SafetyViolation("Geçersiz makro slotu (0..5).".into()));
        }
        if m.steps.len() > MACRO_MAX_STEPS {
            return Err(CompXError::SafetyViolation(format!(
                "En fazla {MACRO_MAX_STEPS} adım yazılabilir."
            )));
        }

        let base = MACRO_ZONE_START + (m.slot as u16) * MACRO_SLOT_STRIDE;
        let zone_end = MACRO_ZONE_START + (MACRO_MAX_SLOTS as u16) * MACRO_SLOT_STRIDE;

        let mut payload = Vec::with_capacity(31 + m.steps.len() * 5);
        payload.push(m.steps.len() as u8);

        let mut name_buf = [0u8; 30];
        let nb = m.name.as_bytes();
        let nlen = nb.len().min(29);
        name_buf[..nlen].copy_from_slice(&nb[..nlen]);
        payload.extend_from_slice(&name_buf);

        for st in &m.steps {
            let header_byte = ((st.event_type & 0x03) << 6) | (st.category & 0x3F);
            payload.push(header_byte);
            payload.push(st.code);
            payload.push(0x00);
            payload.push(((st.delay_ms >> 8) & 0xFF) as u8);
            payload.push((st.delay_ms & 0xFF) as u8);
        }

        if (base as usize + payload.len()) > zone_end as usize {
            return Err(CompXError::SafetyViolation("Makro bellek sınırı aşıldı.".into()));
        }

        let mut off = 0usize;
        while off < payload.len() {
            let chunk = (payload.len() - off).min(10);
            let addr = base + off as u16;
            let slice = &payload[off..off + chunk];
            let write_pkt = build_packet(0x07, addr, slice);
            self.exchange(&write_pkt, 0x07, Some(addr))?;
            thread::sleep(Duration::from_millis(12));

            let read_pkt = build_read_packet(addr, chunk as u8);
            let verify = self.exchange(&read_pkt, 0x08, Some(addr))?;
            if &verify[6..6 + chunk] != slice {
                return Err(CompXError::SafetyViolation(format!(
                    "Makro doğrulama hatası @ 0x{addr:04X}"
                )));
            }
            off += chunk;
        }
        Ok(payload.len())
    }
}

/// Ensure a one-time factory EEPROM backup exists before any write is ever allowed.
pub fn ensure_factory_backup(
    backup_dir: &Path,
    vid: u16,
    pid: u16,
    raw_eeprom: &[u8],
) -> Result<PathBuf, CompXError> {
    fs::create_dir_all(backup_dir)?;
    let path = backup_dir.join(format!("factory_backup_{vid:04X}_{pid:04X}.json"));
    if !path.exists() {
        let backup = FactoryBackupFile {
            created_at: chrono::Local::now().to_rfc3339(),
            vendor_id: vid,
            product_id: pid,
            raw_eeprom: raw_eeprom.to_vec(),
        };
        fs::write(&path, serde_json::to_string_pretty(&backup)?)?;
    }
    Ok(path)
}

pub fn load_factory_backup(backup_dir: &Path, vid: u16, pid: u16) -> Result<FactoryBackupFile, CompXError> {
    let path = backup_dir.join(format!("factory_backup_{vid:04X}_{pid:04X}.json"));
    let content = fs::read_to_string(&path)?;
    let backup: FactoryBackupFile = serde_json::from_str(&content)?;
    Ok(backup)
}

pub fn factory_backup_path(backup_dir: &Path, vid: u16, pid: u16) -> PathBuf {
    backup_dir.join(format!("factory_backup_{vid:04X}_{pid:04X}.json"))
}

fn decode_dpi_block(block: &[u8]) -> (u16, u16) {
    let x_lo = block[0] as u16;
    let y_lo = block[1] as u16;
    let flags = block[2];
    let x_hi = ((flags >> 2) & 0x03) as u16;
    let x_mul = (flags & 0x03) as u16;
    let y_hi = ((flags >> 6) & 0x03) as u16;
    let y_mul = ((flags >> 4) & 0x03) as u16;

    let step_x = if x_mul == 1 { 100 } else { 50 };
    let step_y = if y_mul == 1 { 100 } else { 50 };
    let dpi_x = (((x_hi << 8) | x_lo) + 1).saturating_mul(step_x);
    let dpi_y = (((y_hi << 8) | y_lo) + 1).saturating_mul(step_y);
    (dpi_x.clamp(100, 26000), dpi_y.clamp(100, 26000))
}

fn encode_dpi_block(dpi_x: u16, dpi_y: u16) -> [u8; 4] {
    let clamped_x = dpi_x.clamp(100, 10000);
    let clamped_y = dpi_y.clamp(100, 10000);
    let nx = (clamped_x / 50).saturating_sub(1);
    let ny = (clamped_y / 50).saturating_sub(1);
    let x_lo = (nx & 0xFF) as u8;
    let x_hi = ((nx >> 8) & 0x03) as u8;
    let y_lo = (ny & 0xFF) as u8;
    let y_hi = ((ny >> 8) & 0x03) as u8;
    let flags = ((y_hi << 2) << 4) | (x_hi << 2);
    let ctrl = ctrl_byte(&[x_lo, y_lo, flags]);
    [x_lo, y_lo, flags, ctrl]
}

const WHEEL_BRIGHTNESS_TABLE: [u8; 10] = [0x10, 0x1E, 0x3C, 0x5A, 0x80, 0x96, 0xB4, 0xD2, 0xE6, 0xFF];

const BUTTON_LABELS: [&str; 6] = [
    "Sol Tık",
    "Sağ Tık",
    "Orta Tekerlek",
    "Yan Geri (M4)",
    "Yan İleri (M5)",
    "DPI Tuşu",
];

pub fn parse_eeprom(raw: &[u8]) -> MouseConfig {
    let polling_rate_hz = match raw[0x00] {
        1 => 1000,
        2 => 500,
        4 => 250,
        8 => 125,
        _ => 1000,
    };
    let dpi_count = raw[0x02].clamp(1, 8);
    let active_dpi = raw[0x04].min(dpi_count.saturating_sub(1));
    let lod_mm = if raw[0x0A] == 2 { 2 } else { 1 };

    let mut dpi_stages = Vec::with_capacity(8);
    for i in 0..8 {
        let off = 0x0C + i * 4;
        let (dpi_x, dpi_y) = decode_dpi_block(&raw[off..off + 4]);
        let col_off = 0x2C + i * 4;
        dpi_stages.push(DpiStage {
            index: i,
            dpi_x,
            dpi_y,
            color_r: raw[col_off],
            color_g: raw[col_off + 1],
            color_b: raw[col_off + 2],
        });
    }

    let wheel_led_mode = raw[0x4C];
    let wheel_led_brightness = WHEEL_BRIGHTNESS_TABLE
        .iter()
        .position(|&v| v >= raw[0x4E])
        .map(|i| (i + 1) as u8)
        .unwrap_or(5);

    let mut buttons = Vec::with_capacity(6);
    for i in 0..6 {
        let off = 0x60 + i * 4;
        buttons.push(ButtonMapping {
            slot: i,
            label: BUTTON_LABELS[i].to_string(),
            action_type: raw[off],
            param_a: raw[off + 1],
            param_b: raw[off + 2],
        });
    }

    let main_light = MainLightConfig {
        mode: raw[0xA0],
        r: raw[0xA1],
        g: raw[0xA2],
        b: raw[0xA3],
        speed: raw[0xA4].clamp(1, 5),
        brightness: raw[0xA5].clamp(1, 10),
    };

    let debounce_ms = raw[0xA9].clamp(1, 30);
    let motion_sync = raw[0xAB] != 0;
    let sleep_time_sec = (raw[0xAD] as u16).max(1) * 10;
    let angle_snapping = raw[0xAF] != 0;
    let ripple_control = raw[0xB1] != 0;

    MouseConfig {
        polling_rate_hz,
        dpi_count,
        active_dpi,
        lod_mm,
        dpi_stages,
        wheel_led_mode,
        wheel_led_brightness,
        buttons,
        main_light,
        debounce_ms,
        motion_sync,
        sleep_time_sec,
        angle_snapping,
        ripple_control,
        raw_eeprom: raw.to_vec(),
    }
}

/// Validates config for safety (e.g. must keep at least one Left Click button!)
/// and encodes ONLY modified fields into a target 192-byte EEPROM image.
pub fn encode_config_onto_eeprom(base_eeprom: &[u8], cfg: &MouseConfig) -> Result<Vec<u8>, CompXError> {
    if base_eeprom.len() != EEPROM_CONFIG_SIZE {
        return Err(CompXError::SafetyViolation(
            "Geçersiz taban EEPROM boyutu.".into(),
        ));
    }

    // Safety guard: Refuse to apply layout with no Left Click (type=0x01, param_a=0x01)
    let has_left_click = cfg
        .buttons
        .iter()
        .any(|b| b.action_type == 0x01 && b.param_a == 0x01);
    if !has_left_click {
        return Err(CompXError::SafetyViolation(
            "Sol Tık işlevi tamamen kaldırılamaz! En az bir tuş Sol Tık olarak kalmalıdır.".into(),
        ));
    }

    let mut next = base_eeprom.to_vec();

    let poll_val: u8 = match cfg.polling_rate_hz {
        1000 => 1,
        500 => 2,
        250 => 4,
        125 => 8,
        _ => 1,
    };
    next[0x00..0x02].copy_from_slice(&pair_bytes(poll_val));
    next[0x02..0x04].copy_from_slice(&pair_bytes(cfg.dpi_count.clamp(1, 8)));
    next[0x04..0x06].copy_from_slice(&pair_bytes(cfg.active_dpi.min(cfg.dpi_count.saturating_sub(1))));
    next[0x0A..0x0C].copy_from_slice(&pair_bytes(if cfg.lod_mm == 2 { 2 } else { 1 }));

    for stage in cfg.dpi_stages.iter().take(8) {
        let off = 0x0C + stage.index * 4;
        next[off..off + 4].copy_from_slice(&encode_dpi_block(stage.dpi_x, stage.dpi_y));
        let col_off = 0x2C + stage.index * 4;
        let col_ctrl = ctrl_byte(&[stage.color_r, stage.color_g, stage.color_b]);
        next[col_off..col_off + 4].copy_from_slice(&[
            stage.color_r,
            stage.color_g,
            stage.color_b,
            col_ctrl,
        ]);
    }

    let bright_idx = (cfg.wheel_led_brightness.clamp(1, 10) - 1) as usize;
    next[0x4C..0x4E].copy_from_slice(&pair_bytes(cfg.wheel_led_mode));
    next[0x4E..0x50].copy_from_slice(&pair_bytes(WHEEL_BRIGHTNESS_TABLE[bright_idx]));

    for btn in cfg.buttons.iter().take(6) {
        let off = 0x60 + btn.slot * 4;
        let c = ctrl_byte(&[btn.action_type, btn.param_a, btn.param_b]);
        next[off..off + 4].copy_from_slice(&[btn.action_type, btn.param_a, btn.param_b, c]);
    }

    let ml = &cfg.main_light;
    let ml_ctrl = ctrl_byte(&[ml.mode, ml.r, ml.g, ml.b, ml.speed, ml.brightness]);
    next[0xA0..0xA7].copy_from_slice(&[ml.mode, ml.r, ml.g, ml.b, ml.speed, ml.brightness, ml_ctrl]);

    next[0xA9..0xAB].copy_from_slice(&pair_bytes(cfg.debounce_ms.clamp(1, 30)));
    next[0xAB..0xAD].copy_from_slice(&pair_bytes(if cfg.motion_sync { 1 } else { 0 }));
    let sleep_units = (cfg.sleep_time_sec / 10).clamp(1, 255) as u8;
    next[0xAD..0xAF].copy_from_slice(&pair_bytes(sleep_units));
    next[0xAF..0xB1].copy_from_slice(&pair_bytes(if cfg.angle_snapping { 1 } else { 0 }));
    next[0xB1..0xB3].copy_from_slice(&pair_bytes(if cfg.ripple_control { 1 } else { 0 }));

    Ok(next)
}

/// Computes minimal contiguous diff spans (max 10 bytes each) so we NEVER touch unmodified EEPROM bytes!
pub fn compute_diff_chunks(old: &[u8], new: &[u8]) -> Vec<(u16, Vec<u8>)> {
    let mut chunks = Vec::new();
    let mut i = 0;
    while i < old.len().min(new.len()) {
        if old[i] != new[i] {
            let start = i;
            let mut end = i + 1;
            while end < old.len().min(new.len()) && (end - start) < 10 {
                if old[end] != new[end] {
                    end += 1;
                } else {
                    break;
                }
            }
            chunks.push((start as u16, new[start..end].to_vec()));
            i = end;
        } else {
            i += 1;
        }
    }
    chunks
}

/// Default demo/preview config shown gracefully when mouse is asleep or disconnected
pub fn default_preview_config() -> MouseConfig {
    MouseConfig {
        polling_rate_hz: 1000,
        dpi_count: 4,
        active_dpi: 1,
        lod_mm: 1,
        dpi_stages: vec![
            DpiStage { index: 0, dpi_x: 800, dpi_y: 800, color_r: 0, color_g: 229, color_b: 255 },
            DpiStage { index: 1, dpi_x: 1600, dpi_y: 1600, color_r: 124, color_g: 77, color_b: 255 },
            DpiStage { index: 2, dpi_x: 3200, dpi_y: 3200, color_r: 0, color_g: 230, color_b: 118 },
            DpiStage { index: 3, dpi_x: 6400, dpi_y: 6400, color_r: 255, color_g: 64, color_b: 129 },
            DpiStage { index: 4, dpi_x: 8000, dpi_y: 8000, color_r: 255, color_g: 171, color_b: 0 },
            DpiStage { index: 5, dpi_x: 10000, dpi_y: 10000, color_r: 255, color_g: 255, color_b: 255 },
            DpiStage { index: 6, dpi_x: 10000, dpi_y: 10000, color_r: 255, color_g: 255, color_b: 255 },
            DpiStage { index: 7, dpi_x: 10000, dpi_y: 10000, color_r: 255, color_g: 255, color_b: 255 },
        ],
        wheel_led_mode: 1,
        wheel_led_brightness: 7,
        buttons: vec![
            ButtonMapping { slot: 0, label: "Sol Tık".into(), action_type: 0x01, param_a: 0x01, param_b: 0x00 },
            ButtonMapping { slot: 1, label: "Sağ Tık".into(), action_type: 0x01, param_a: 0x02, param_b: 0x00 },
            ButtonMapping { slot: 2, label: "Orta Tekerlek".into(), action_type: 0x01, param_a: 0x04, param_b: 0x00 },
            ButtonMapping { slot: 3, label: "Yan Geri (M4)".into(), action_type: 0x01, param_a: 0x08, param_b: 0x00 },
            ButtonMapping { slot: 4, label: "Yan İleri (M5)".into(), action_type: 0x01, param_a: 0x10, param_b: 0x00 },
            ButtonMapping { slot: 5, label: "DPI Tuşu".into(), action_type: 0x02, param_a: 0x01, param_b: 0x00 },
        ],
        main_light: MainLightConfig {
            mode: 2,
            r: 0,
            g: 229,
            b: 255,
            speed: 3,
            brightness: 8,
        },
        debounce_ms: 4,
        motion_sync: true,
        sleep_time_sec: 180,
        angle_snapping: false,
        ripple_control: false,
        raw_eeprom: vec![],
    }
}
