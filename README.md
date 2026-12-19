# Claws Hub

A lightweight, cross-platform (**Windows / Linux / macOS**), open-source hardware control suite for **Claws Crossfire Air v1** (`VID_3554 : PID_F512`, CompX 2.4GHz / USB-C HID protocol), built with **Rust + Tauri v2 + React**.

## Features
- **True Hardware DPI (PMW3325):** 1–8 customizable stages (100 – 10,000 DPI), optional **Split X/Y DPI**, and per-stage LED colors.
- **Polling Rate:** 125 / 250 / 500 / 1000 Hz + built-in **Live Polling Rate (Hz) Tester**.
- **Hardware Button Mapping & Keybind Recorder:** Interactive SVG mouse diagram + press-any-key keyboard shortcut capture (`Ctrl/Shift/Alt/Win + Key`).
- **Onboard Hardware Macro Editor (Zone 3):** Record and write multi-step keystroke + millisecond delay macros directly to mouse memory (`0x300+`).
- **Chromatic RGB Lighting:** Mode, color, brightness, speed, and scroll wheel LED control.
- **Performance & Power:** Debounce time (ms), auto-sleep timer, Motion Sync, Angle Snapping, Ripple Control, and OS Autostart.
- **System Tray & Live Battery Tracking:** Runs silently in the system tray with automatic 30s battery polling, voltage telemetry, and low-battery warnings.
- **Profile Management:** Built-in presets (FPS, Work, Eco) and custom local profiles.
- **Multi-Language UI:** English (default) and Turkish (`EN` / `TR` switcher in the top bar).

## Hardware Safety Architecture
1. **No Bootloader / Firmware Flash Commands:** Zero flash/erase commands exist in the codebase. Only whitelisted user configuration (`0x00..0xBF`) and macro (`0x300..0xBFF`) ranges are writable.
2. **Read-Only Safety Lock (Default On):** The app opens in Read-Only mode until you explicitly unlock hardware writes.
3. **Automatic Factory EEPROM Backup:** Automatically backs up your mouse's original 192-byte factory EEPROM before any write, with one-click restore.
4. **Diff-Only Writes + Read-Back Verification:** Only modified bytes are written, and every chunk is immediately read back and verified.
5. **Left-Click Guard:** Refuses to apply any button layout that disables Left Click.

## Development & Build

### Prerequisites
- [Rust](https://rustup.rs/) (on Windows, use the `x86_64-pc-windows-msvc` toolchain)
- [Node.js](https://nodejs.org/) + `pnpm`

### Run in Development
```bash
pnpm install
pnpm tauri dev
```
*(Windows helper script: `.\run-dev.ps1`)*

### Build Standalone Release Binary
```bash
pnpm tauri build --no-bundle
```

### Linux Permissions (`udev`)
Create `/etc/udev/rules.d/70-claws-crossfire.rules`:
```udev
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="3554", MODE="0666"
```
Then reload rules:
```bash
sudo udevadm control --reload-rules && sudo udevadm trigger
```

## License
MIT License — see [LICENSE](LICENSE).
