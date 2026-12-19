export interface DeviceInfoSummary {
  connected: boolean;
  awake: boolean;
  connection_mode: string;
  vendor_id: number;
  product_id: number;
  product_name: string;
  manufacturer: string;
  path: string;
  battery_percent: number | null;
  charging: boolean;
  voltage_mv: number | null;
  factory_backup_exists: boolean;
  factory_backup_path: string;
}

export interface BatteryPollResponse {
  connected: boolean;
  awake: boolean;
  connection_mode: string;
  battery_percent: number | null;
  charging: boolean;
  voltage_mv: number | null;
}

export interface DpiStage {
  index: number;
  dpi_x: number;
  dpi_y: number;
  color_r: number;
  color_g: number;
  color_b: number;
}

export interface ButtonMapping {
  slot: number;
  label: string;
  action_type: number;
  param_a: number;
  param_b: number;
}

export interface MainLightConfig {
  mode: number;
  r: number;
  g: number;
  b: number;
  speed: number;
  brightness: number;
}

export interface MouseConfig {
  polling_rate_hz: number;
  dpi_count: number;
  active_dpi: number;
  lod_mm: number;
  dpi_stages: DpiStage[];
  wheel_led_mode: number;
  wheel_led_brightness: number;
  buttons: ButtonMapping[];
  main_light: MainLightConfig;
  debounce_ms: number;
  motion_sync: boolean;
  sleep_time_sec: number;
  angle_snapping: boolean;
  ripple_control: boolean;
  raw_eeprom: number[];
}

export interface MacroStep {
  event_type: number; // 1 = Down, 2 = Up
  category: number;   // 0 = Keyboard, 4 = Mouse, 5 = Delay
  code: number;
  delay_ms: number;
}

export interface HardwareMacro {
  slot: number;
  name: string;
  repeat_mode: number;
  steps: MacroStep[];
}

export interface SavedProfile {
  id: string;
  name: string;
  description: string;
  config: MouseConfig;
}

export interface SyncResponse {
  device: DeviceInfoSummary;
  config: MouseConfig;
  is_live_data: boolean;
  message: string;
}

export interface ApplyResponse {
  written_chunks: number;
  written_bytes: number;
  config: MouseConfig;
  message: string;
}

export interface ButtonPreset {
  nameEn: string;
  nameTr: string;
  catEn: string;
  catTr: string;
  action_type: number;
  param_a: number;
  param_b: number;
}

export const BUTTON_PRESETS: ButtonPreset[] = [
  { nameEn: "Left Click", nameTr: "Sol Tık", catEn: "Mouse", catTr: "Mouse", action_type: 0x01, param_a: 0x01, param_b: 0x00 },
  { nameEn: "Right Click", nameTr: "Sağ Tık", catEn: "Mouse", catTr: "Mouse", action_type: 0x01, param_a: 0x02, param_b: 0x00 },
  { nameEn: "Middle Click", nameTr: "Orta Tık", catEn: "Mouse", catTr: "Mouse", action_type: 0x01, param_a: 0x04, param_b: 0x00 },
  { nameEn: "Back (M4)", nameTr: "Geri (M4)", catEn: "Mouse", catTr: "Mouse", action_type: 0x01, param_a: 0x08, param_b: 0x00 },
  { nameEn: "Forward (M5)", nameTr: "İleri (M5)", catEn: "Mouse", catTr: "Mouse", action_type: 0x01, param_a: 0x10, param_b: 0x00 },
  { nameEn: "DPI Loop", nameTr: "DPI Döngü", catEn: "DPI", catTr: "DPI", action_type: 0x02, param_a: 0x01, param_b: 0x00 },
  { nameEn: "DPI Up (+)", nameTr: "DPI Artır (+)", catEn: "DPI", catTr: "DPI", action_type: 0x02, param_a: 0x02, param_b: 0x00 },
  { nameEn: "DPI Down (-)", nameTr: "DPI Azalt (-)", catEn: "DPI", catTr: "DPI", action_type: 0x02, param_a: 0x03, param_b: 0x00 },
  { nameEn: "Copy (Ctrl+C)", nameTr: "Kopyala (Ctrl+C)", catEn: "Keyboard", catTr: "Klavye", action_type: 0x04, param_a: 0x01, param_b: 0x06 },
  { nameEn: "Paste (Ctrl+V)", nameTr: "Yapıştır (Ctrl+V)", catEn: "Keyboard", catTr: "Klavye", action_type: 0x04, param_a: 0x01, param_b: 0x19 },
  { nameEn: "Enter", nameTr: "Enter", catEn: "Keyboard", catTr: "Klavye", action_type: 0x04, param_a: 0x00, param_b: 0x28 },
  { nameEn: "Space", nameTr: "Space", catEn: "Keyboard", catTr: "Klavye", action_type: 0x04, param_a: 0x00, param_b: 0x2c },
  { nameEn: "Escape", nameTr: "Escape", catEn: "Keyboard", catTr: "Klavye", action_type: 0x04, param_a: 0x00, param_b: 0x29 },
  { nameEn: "Onboard Macro (1x)", nameTr: "Onboard Makro (1x)", catEn: "Macro", catTr: "Makro", action_type: 0x06, param_a: 0x00, param_b: 0x01 },
  { nameEn: "Onboard Macro (Hold)", nameTr: "Onboard Makro (Basılı)", catEn: "Macro", catTr: "Makro", action_type: 0x06, param_a: 0x00, param_b: 0xfe },
  { nameEn: "Onboard Macro (Toggle)", nameTr: "Onboard Makro (Aç/Kapa)", catEn: "Macro", catTr: "Makro", action_type: 0x06, param_a: 0x00, param_b: 0xff },
  { nameEn: "Disabled", nameTr: "Devre Dışı", catEn: "System", catTr: "Sistem", action_type: 0x00, param_a: 0x00, param_b: 0x00 },
];

export function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0"))
      .join("")
  );
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b];
}
