import { BUTTON_PRESETS, ButtonMapping } from "./types";

export const DOM_CODE_TO_HID: Record<string, number> = {
  KeyA: 0x04, KeyB: 0x05, KeyC: 0x06, KeyD: 0x07, KeyE: 0x08, KeyF: 0x09,
  KeyG: 0x0a, KeyH: 0x0b, KeyI: 0x0c, KeyJ: 0x0d, KeyK: 0x0e, KeyL: 0x0f,
  KeyM: 0x10, KeyN: 0x11, KeyO: 0x12, KeyP: 0x13, KeyQ: 0x14, KeyR: 0x15,
  KeyS: 0x16, KeyT: 0x17, KeyU: 0x18, KeyV: 0x19, KeyW: 0x1a, KeyX: 0x1b,
  KeyY: 0x1c, KeyZ: 0x1d,
  Digit1: 0x1e, Digit2: 0x1f, Digit3: 0x20, Digit4: 0x21, Digit5: 0x22,
  Digit6: 0x23, Digit7: 0x24, Digit8: 0x25, Digit9: 0x26, Digit0: 0x27,
  Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c,
  Minus: 0x2d, Equal: 0x2e, BracketLeft: 0x2f, BracketRight: 0x30,
  Backslash: 0x31, Semicolon: 0x33, Quote: 0x34, Backquote: 0x35,
  Comma: 0x36, Period: 0x37, Slash: 0x38, CapsLock: 0x39,
  F1: 0x3a, F2: 0x3b, F3: 0x3c, F4: 0x3d, F5: 0x3e, F6: 0x3f,
  F7: 0x40, F8: 0x41, F9: 0x42, F10: 0x43, F11: 0x44, F12: 0x45,
  Insert: 0x49, Home: 0x4a, PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e,
  ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
};

const HID_TO_LABEL: Record<number, string> = {};
for (const [dom, hid] of Object.entries(DOM_CODE_TO_HID)) {
  HID_TO_LABEL[hid] = dom.replace(/^Key/, "").replace(/^Digit/, "");
}

export function hidKeyName(code: number): string {
  return HID_TO_LABEL[code] ?? `0x${code.toString(16).toUpperCase().padStart(2, "0")}`;
}

export function formatModifiers(mod: number): string[] {
  const parts: string[] = [];
  if (mod & 0x01) parts.push("Ctrl");
  if (mod & 0x02) parts.push("Shift");
  if (mod & 0x04) parts.push("Alt");
  if (mod & 0x08) parts.push("Win");
  return parts;
}

export function modifierMaskFromEvent(e: KeyboardEvent): number {
  let mask = 0;
  if (e.ctrlKey) mask |= 0x01;
  if (e.shiftKey) mask |= 0x02;
  if (e.altKey) mask |= 0x04;
  if (e.metaKey) mask |= 0x08;
  return mask;
}

export function describeButtonAction(b: ButtonMapping, lang: "en" | "tr" = "en"): string {
  const found = BUTTON_PRESETS.find(
    (p) => p.action_type === b.action_type && p.param_a === b.param_a && p.param_b === b.param_b
  );
  if (found) return lang === "tr" ? found.nameTr : found.nameEn;
  if (b.action_type === 0x04) {
    const mods = formatModifiers(b.param_a);
    const key = hidKeyName(b.param_b);
    return mods.length > 0 ? `${mods.join("+")}+${key}` : `${lang === "tr" ? "Tuş" : "Key"}: ${key}`;
  }
  if (b.action_type === 0x06) {
    const mode =
      b.param_b === 0xfe
        ? lang === "tr"
          ? "Basılı"
          : "Hold"
        : b.param_b === 0xff
        ? lang === "tr"
          ? "Aç/Kapa"
          : "Toggle"
        : `${b.param_b || 1}x`;
    return `${lang === "tr" ? "Onboard Makro" : "Onboard Macro"} (${mode})`;
  }
  return `${lang === "tr" ? "Özel" : "Custom"} (0x${b.action_type.toString(16).padStart(2, "0")})`;
}
