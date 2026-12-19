import React, { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  BatteryCharging,
  BatteryFull,
  Cpu,
  Crosshair,
  FolderKanban,
  Globe,
  HardDriveDownload,
  Keyboard,
  Layers,
  Lock,
  MousePointerClick,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Usb,
  Wifi,
} from "lucide-react";
import {
  ApplyResponse,
  BUTTON_PRESETS,
  BatteryPollResponse,
  DeviceInfoSummary,
  MouseConfig,
  SavedProfile,
  SyncResponse,
  hexToRgb,
  rgbToHex,
} from "./types";
import { DOM_CODE_TO_HID, describeButtonAction, modifierMaskFromEvent } from "./hidKeys";
import { Lang, TRANSLATIONS, getSavedLang } from "./i18n";
import { MouseVisual } from "./components/MouseVisual";
import { PollingTester } from "./components/PollingTester";
import { MacroEditor } from "./components/MacroEditor";

type TabId = "dpi" | "buttons" | "macros" | "lighting" | "performance" | "profiles" | "safety";
const RGB_MODE_IDS = [0, 1, 2, 3, 5, 7, 4];

export default function App() {
  const [lang, setLang] = useState<Lang>(getSavedLang);
  const t = TRANSLATIONS[lang];

  const [tab, setTab] = useState<TabId>("dpi");
  const [device, setDevice] = useState<DeviceInfoSummary | null>(null);
  const [config, setConfig] = useState<MouseConfig | null>(null);
  const [isLive, setIsLive] = useState(false);
  const [readOnlyMode, setReadOnlyMode] = useState(true);
  const [selectedStage, setSelectedStage] = useState(0);
  const [selectedButton, setSelectedButton] = useState(0);
  const [splitXY, setSplitXY] = useState(false);
  const [capturingKeyForSlot, setCapturingKeyForSlot] = useState<number | null>(null);
  const [profiles, setProfiles] = useState<SavedProfile[]>([]);
  const [newProfileName, setNewProfileName] = useState("");
  const [autostart, setAutostart] = useState(false);
  const [statusMsg, setStatusMsg] = useState(t.scanningDevice);
  const [statusKind, setStatusKind] = useState<"ok" | "warn" | "err">("warn");
  const [busy, setBusy] = useState(false);

  const toggleLang = () => {
    const next: Lang = lang === "en" ? "tr" : "en";
    setLang(next);
    try {
      localStorage.setItem("claws-hub-lang", next);
    } catch {
      // ignore
    }
  };

  const syncDevice = async () => {
    setBusy(true);
    try {
      const res = await invoke<SyncResponse>("get_device_and_config");
      setDevice(res.device);
      setConfig(res.config);
      setIsLive(res.is_live_data);
      setSelectedStage(res.config.active_dpi);
      setStatusMsg(res.message);
      setStatusKind(res.is_live_data ? "ok" : "warn");
    } catch (err) {
      setStatusMsg(String(err));
      setStatusKind("err");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    syncDevice();
    invoke<SavedProfile[]>("list_profiles").then(setProfiles).catch(() => {});
    invoke<boolean>("get_autostart").then(setAutostart).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const poll = await invoke<BatteryPollResponse>("poll_battery_only");
        setDevice((prev) =>
          prev
            ? {
                ...prev,
                connected: poll.connected,
                awake: poll.awake,
                connection_mode: poll.connection_mode,
                battery_percent: poll.battery_percent ?? prev.battery_percent,
                charging: poll.charging,
                voltage_mv: poll.voltage_mv ?? prev.voltage_mv,
              }
            : prev
        );
      } catch {
        // silent background poll
      }
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (capturingKeyForSlot === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      const hid = DOM_CODE_TO_HID[e.code];
      if (!hid) {
        setStatus(`${t.keyUnsupported}: ${e.code}`, "warn");
        setCapturingKeyForSlot(null);
        return;
      }
      const mod = modifierMaskFromEvent(e);
      updateButton(capturingKeyForSlot, 0x04, mod, hid);
      setStatus(`${t.keyCaptured} #${capturingKeyForSlot + 1}!`, "ok");
      setCapturingKeyForSlot(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [capturingKeyForSlot, config, lang]);

  const setStatus = (msg: string, kind: "ok" | "warn" | "err") => {
    setStatusMsg(msg);
    setStatusKind(kind);
  };

  const applyConfig = async () => {
    if (!config) return;
    setBusy(true);
    try {
      const res = await invoke<ApplyResponse>("apply_config_safe", {
        config,
        readOnlyMode,
      });
      setConfig(res.config);
      setStatus(res.message, "ok");
    } catch (err) {
      setStatus(String(err), "err");
    } finally {
      setBusy(false);
    }
  };

  const restoreFactory = async () => {
    setBusy(true);
    try {
      const res = await invoke<ApplyResponse>("restore_factory_backup", {
        readOnlyMode,
      });
      setConfig(res.config);
      setStatus(res.message, "ok");
    } catch (err) {
      setStatus(String(err), "err");
    } finally {
      setBusy(false);
    }
  };

  const toggleAutostart = async () => {
    try {
      const next = await invoke<boolean>("set_autostart", { enabled: !autostart });
      setAutostart(next);
      setStatus(next ? t.autostartOn : t.autostartOff, "ok");
    } catch (err) {
      setStatus(String(err), "err");
    }
  };

  const handleSaveProfile = async () => {
    if (!config || !newProfileName.trim()) return;
    const profile: SavedProfile = {
      id: `user-${Date.now()}`,
      name: newProfileName.trim(),
      description: `${config.polling_rate_hz} Hz • ${
        config.dpi_stages[config.active_dpi]?.dpi_x ?? 1600
      } DPI • ${config.debounce_ms}ms`,
      config,
    };
    try {
      const updated = await invoke<SavedProfile[]>("save_profile", { profile });
      setProfiles(updated);
      setNewProfileName("");
      setStatus(`${t.profileSaved}: '${profile.name}'`, "ok");
    } catch (err) {
      setStatus(String(err), "err");
    }
  };

  const handleDeleteProfile = async (id: string) => {
    try {
      const updated = await invoke<SavedProfile[]>("delete_profile", { id });
      setProfiles(updated);
    } catch (err) {
      setStatus(String(err), "err");
    }
  };

  const activeGlowHex = useMemo(() => {
    if (!config) return "#00e5ff";
    if (tab === "lighting" && config.main_light.mode !== 4) {
      return rgbToHex(config.main_light.r, config.main_light.g, config.main_light.b);
    }
    const st = config.dpi_stages[config.active_dpi] ?? config.dpi_stages[0];
    return st ? rgbToHex(st.color_r, st.color_g, st.color_b) : "#00e5ff";
  }, [config, tab]);

  const hexDump = useMemo(() => {
    if (!config || config.raw_eeprom.length === 0) {
      return t.noEepromYet;
    }
    const lines: string[] = [];
    for (let i = 0; i < config.raw_eeprom.length; i += 16) {
      const addr = i.toString(16).toUpperCase().padStart(4, "0");
      const slice = config.raw_eeprom.slice(i, i + 16);
      const hex = slice.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
      lines.push(`0x${addr}:  ${hex}`);
    }
    return lines.join("\n");
  }, [config, lang]);

  const updateStage = (idx: number, patch: Partial<MouseConfig["dpi_stages"][number]>) => {
    if (!config) return;
    const stages = config.dpi_stages.map((s) => (s.index === idx ? { ...s, ...patch } : s));
    setConfig({ ...config, dpi_stages: stages });
  };

  const updateButton = (slot: number, action_type: number, param_a: number, param_b: number) => {
    if (!config) return;
    const buttons = config.buttons.map((b) =>
      b.slot === slot ? { ...b, action_type, param_a, param_b } : b
    );
    setConfig({ ...config, buttons });
  };

  const currentStage = config?.dpi_stages[selectedStage];
  const lowBattery =
    device?.battery_percent !== null &&
    device?.battery_percent !== undefined &&
    device.battery_percent <= 15 &&
    !device.charging;

  const isWired = device?.connection_mode.toLowerCase().includes("kablolu") || device?.connection_mode.toLowerCase().includes("wired");

  return (
    <div className="app-shell">
      {/* TOP BAR */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-logo">C</div>
          <div>
            <div className="brand-title">{t.appTitle}</div>
            <div className="brand-sub">
              Crossfire Air v1 • VID {device ? device.vendor_id.toString(16).toUpperCase() : "3554"}:
              {device ? device.product_id.toString(16).toUpperCase() : "F512"}
            </div>
          </div>
        </div>

        <div className="topbar-right">
          {device?.connected && (
            <div className="pill">
              {isWired ? <Usb size={14} color="#00e5ff" /> : <Wifi size={14} color="#00e5ff" />}
              <span>{isWired ? t.wiredMode : t.wirelessMode}</span>
            </div>
          )}

          <div
            className={`pill ${
              !device?.connected ? "offline" : device.awake ? "live" : "asleep"
            }`}
          >
            <span className="dot" />
            {!device?.connected ? t.noReceiver : device.awake ? t.connectedLive : t.sleeping}
          </div>

          {device?.battery_percent !== null && device?.battery_percent !== undefined && (
            <div className={`pill ${lowBattery ? "offline" : ""}`}>
              {device.charging ? (
                <BatteryCharging size={15} color="#00e676" />
              ) : (
                <BatteryFull size={15} color={lowBattery ? "#ff4081" : "#00e5ff"} />
              )}
              <span>
                {device.battery_percent}%
                {device.voltage_mv ? ` (${(device.voltage_mv / 1000).toFixed(2)}V)` : ""}
              </span>
            </div>
          )}

          <button
            className="btn"
            onClick={toggleLang}
            title="Switch Language (EN / TR)"
            style={{ padding: "7px 11px", fontFamily: "JetBrains Mono" }}
          >
            <Globe size={14} />
            {lang.toUpperCase()}
          </button>

          <button
            className={`btn ${readOnlyMode ? "btn-safe-locked" : "btn-safe-unlocked"}`}
            onClick={() => setReadOnlyMode((v) => !v)}
            title={t.readOnlyTip}
          >
            {readOnlyMode ? <Lock size={14} /> : <Unlock size={14} />}
            {readOnlyMode ? t.readOnlyLocked : t.writeUnlocked}
          </button>

          <button className="btn" onClick={syncDevice} disabled={busy}>
            <RefreshCw size={14} />
            {t.refresh}
          </button>

          <button
            className="btn btn-primary"
            onClick={applyConfig}
            disabled={busy || readOnlyMode || !isLive}
          >
            <Save size={14} />
            {t.applyHardware}
          </button>
        </div>
      </header>

      {/* SIDEBAR */}
      <aside className="sidebar">
        <div className="nav-section-label">{t.navConfig}</div>
        <button className={`nav-item ${tab === "dpi" ? "active" : ""}`} onClick={() => setTab("dpi")}>
          <Crosshair size={17} />
          {t.tabDpi}
        </button>
        <button className={`nav-item ${tab === "buttons" ? "active" : ""}`} onClick={() => setTab("buttons")}>
          <MousePointerClick size={17} />
          {t.tabButtons}
        </button>
        <button className={`nav-item ${tab === "macros" ? "active" : ""}`} onClick={() => setTab("macros")}>
          <Layers size={17} />
          {t.tabMacros}
        </button>
        <button className={`nav-item ${tab === "lighting" ? "active" : ""}`} onClick={() => setTab("lighting")}>
          <Sparkles size={17} />
          {t.tabLighting}
        </button>
        <button className={`nav-item ${tab === "performance" ? "active" : ""}`} onClick={() => setTab("performance")}>
          <Cpu size={17} />
          {t.tabPerformance}
        </button>
        <button className={`nav-item ${tab === "profiles" ? "active" : ""}`} onClick={() => setTab("profiles")}>
          <FolderKanban size={17} />
          {t.tabProfiles}
        </button>

        <div className="nav-section-label" style={{ marginTop: 10 }}>
          {t.navProtection}
        </div>
        <button className={`nav-item ${tab === "safety" ? "active" : ""}`} onClick={() => setTab("safety")}>
          <ShieldCheck size={17} />
          {t.tabSafety}
        </button>

        <div className="sidebar-footer">
          <strong style={{ color: "#e2e8f0" }}>{t.trayFooterTitle}</strong>
          <br />
          {t.trayFooterDesc}
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main className="main-content">
        {lowBattery && (
          <div className="status-banner err">
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <AlertTriangle size={16} />
              {t.lowBatteryWarn} {device?.battery_percent}
              {t.lowBatteryTail}
            </span>
          </div>
        )}

        <div className={`status-banner ${statusKind}`}>
          <span>{statusMsg}</span>
          {!isLive && (
            <button className="btn" onClick={syncDevice} disabled={busy}>
              {t.readMouseBtn}
            </button>
          )}
        </div>

        {config && tab === "dpi" && (
          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">{t.dpiTitle}</div>
                  <div className="panel-sub">{t.dpiSub}</div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#94a3b8", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={splitXY}
                      onChange={(e) => setSplitXY(e.target.checked)}
                    />
                    {t.splitXY}
                  </label>
                  <select
                    className="select-input"
                    value={config.dpi_count}
                    onChange={(e) => {
                      const cnt = Number(e.target.value);
                      setConfig({
                        ...config,
                        dpi_count: cnt,
                        active_dpi: Math.min(config.active_dpi, cnt - 1),
                      });
                    }}
                  >
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                      <option key={n} value={n}>
                        {n} {t.stagesUnit}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="dpi-stage-grid">
                {config.dpi_stages.slice(0, 8).map((st) => {
                  const enabled = st.index < config.dpi_count;
                  const hex = rgbToHex(st.color_r, st.color_g, st.color_b);
                  return (
                    <div
                      key={st.index}
                      className={`dpi-card ${selectedStage === st.index ? "selected" : ""} ${
                        !enabled ? "disabled-stage" : ""
                      }`}
                      onClick={() => {
                        setSelectedStage(st.index);
                        if (enabled) setConfig({ ...config, active_dpi: st.index });
                      }}
                    >
                      <div className="dpi-card-top">
                        <span>
                          DPI {st.index + 1}
                          {config.active_dpi === st.index ? " ★" : ""}
                        </span>
                        <span className="dpi-color-dot" style={{ background: hex }} />
                      </div>
                      <div className="dpi-value">
                        {st.dpi_x}
                        <span className="dpi-unit">
                          {st.dpi_x !== st.dpi_y ? `/${st.dpi_y}` : "DPI"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {currentStage && (
                <>
                  <div className="control-row">
                    <div className="control-label">
                      <span>
                        {t.stageLabel} {currentStage.index + 1} {splitXY ? t.horizDpi : t.sensitivity}
                      </span>
                      <strong>{currentStage.dpi_x} DPI</strong>
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={10000}
                      step={50}
                      value={currentStage.dpi_x}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateStage(
                          currentStage.index,
                          splitXY ? { dpi_x: v } : { dpi_x: v, dpi_y: v }
                        );
                      }}
                    />
                  </div>

                  {splitXY && (
                    <div className="control-row">
                      <div className="control-label">
                        <span>
                          {t.stageLabel} {currentStage.index + 1} {t.vertDpi}
                        </span>
                        <strong>{currentStage.dpi_y} DPI</strong>
                      </div>
                      <input
                        type="range"
                        min={100}
                        max={10000}
                        step={50}
                        value={currentStage.dpi_y}
                        onChange={(e) =>
                          updateStage(currentStage.index, { dpi_y: Number(e.target.value) })
                        }
                      />
                    </div>
                  )}

                  <div className="control-row" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 13, color: "#94a3b8" }}>
                      {t.stageLabel} {currentStage.index + 1} {t.stageLedColor}
                    </span>
                    <input
                      type="color"
                      value={rgbToHex(
                        currentStage.color_r,
                        currentStage.color_g,
                        currentStage.color_b
                      )}
                      onChange={(e) => {
                        const [r, g, b] = hexToRgb(e.target.value);
                        updateStage(currentStage.index, { color_r: r, color_g: g, color_b: b });
                      }}
                      style={{ width: 48, height: 30, border: "none", background: "transparent", cursor: "pointer" }}
                    />
                  </div>
                </>
              )}

              <div className="panel-header" style={{ marginTop: 22, marginBottom: 10 }}>
                <div>
                  <div className="panel-title">{t.pollingTitle}</div>
                  <div className="panel-sub">{t.pollingSub}</div>
                </div>
              </div>
              <div className="segment-group">
                {[125, 250, 500, 1000].map((hz) => (
                  <button
                    key={hz}
                    className={`segment-btn ${config.polling_rate_hz === hz ? "active" : ""}`}
                    onClick={() => setConfig({ ...config, polling_rate_hz: hz })}
                  >
                    {hz} Hz
                  </button>
                ))}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Claws Crossfire Air v1</div>
                  <div className="panel-sub">{t.livePreviewSub}</div>
                </div>
              </div>
              <MouseVisual
                buttons={config.buttons}
                selectedSlot={selectedButton}
                onSelectSlot={(s) => {
                  setSelectedButton(s);
                  setTab("buttons");
                }}
                glowHex={activeGlowHex}
                lang={lang}
              />
            </div>
          </div>
        )}

        {config && tab === "buttons" && (
          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">{t.buttonsTitle}</div>
                  <div className="panel-sub">{t.buttonsSub}</div>
                </div>
              </div>
              <div className="btn-map-list">
                {config.buttons.map((b) => {
                  const presetIndex = BUTTON_PRESETS.findIndex(
                    (p) =>
                      p.action_type === b.action_type &&
                      p.param_a === b.param_a &&
                      p.param_b === b.param_b
                  );
                  const isCapturing = capturingKeyForSlot === b.slot;
                  return (
                    <div
                      key={b.slot}
                      className={`btn-map-item ${selectedButton === b.slot ? "selected" : ""}`}
                      onClick={() => setSelectedButton(b.slot)}
                    >
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                          {t.buttonLabels[b.slot] ?? b.label}
                        </div>
                        <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                          {t.currentLabel}: {describeButtonAction(b, lang)}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <button
                          className={`btn ${isCapturing ? "btn-safe-unlocked" : ""}`}
                          style={{ padding: "6px 10px" }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setCapturingKeyForSlot(isCapturing ? null : b.slot);
                          }}
                        >
                          <Keyboard size={13} />
                          {isCapturing ? t.pressKey : t.recordKey}
                        </button>
                        <select
                          className="select-input"
                          value={presetIndex >= 0 ? presetIndex : -1}
                          onChange={(e) => {
                            const idx = Number(e.target.value);
                            if (idx >= 0) {
                              const p = BUTTON_PRESETS[idx];
                              updateButton(b.slot, p.action_type, p.param_a, p.param_b);
                            }
                          }}
                        >
                          {presetIndex < 0 && (
                            <option value={-1}>{describeButtonAction(b, lang)}</option>
                          )}
                          {BUTTON_PRESETS.map((p, idx) => (
                            <option key={p.nameEn} value={idx}>
                              [{lang === "tr" ? p.catTr : p.catEn}] {lang === "tr" ? p.nameTr : p.nameEn}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">{t.interactiveMapTitle}</div>
                  <div className="panel-sub">{t.interactiveMapSub}</div>
                </div>
              </div>
              <MouseVisual
                buttons={config.buttons}
                selectedSlot={selectedButton}
                onSelectSlot={setSelectedButton}
                glowHex={activeGlowHex}
                lang={lang}
              />
            </div>
          </div>
        )}

        {config && tab === "macros" && (
          <MacroEditor readOnlyMode={readOnlyMode} isLive={isLive} lang={lang} onStatus={setStatus} />
        )}

        {config && tab === "lighting" && (
          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">{t.lightingTitle}</div>
                  <div className="panel-sub">{t.lightingSub}</div>
                </div>
              </div>

              <div className="control-row">
                <div className="control-label">
                  <span>{t.mainRgbEffect}</span>
                </div>
                <select
                  className="select-input"
                  value={config.main_light.mode}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      main_light: { ...config.main_light, mode: Number(e.target.value) },
                    })
                  }
                >
                  {RGB_MODE_IDS.map((id) => (
                    <option key={id} value={id}>
                      {t.rgbModes[id]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="control-row" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: 13, color: "#94a3b8" }}>{t.mainRgbColor}</span>
                <input
                  type="color"
                  value={rgbToHex(config.main_light.r, config.main_light.g, config.main_light.b)}
                  onChange={(e) => {
                    const [r, g, b] = hexToRgb(e.target.value);
                    setConfig({ ...config, main_light: { ...config.main_light, r, g, b } });
                  }}
                  style={{ width: 52, height: 32, border: "none", background: "transparent", cursor: "pointer" }}
                />
              </div>

              <div className="control-row">
                <div className="control-label">
                  <span>{t.mainRgbBright}</span>
                  <strong>{config.main_light.brightness} / 10</strong>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={config.main_light.brightness}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      main_light: { ...config.main_light, brightness: Number(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="control-row">
                <div className="control-label">
                  <span>{t.effectSpeed}</span>
                  <strong>{config.main_light.speed} / 5</strong>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={config.main_light.speed}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      main_light: { ...config.main_light, speed: Number(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="control-row" style={{ marginTop: 18 }}>
                <div className="control-label">
                  <span>{t.wheelLedBright}</span>
                  <strong>{config.wheel_led_brightness} / 10</strong>
                </div>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={config.wheel_led_brightness}
                  onChange={(e) =>
                    setConfig({ ...config, wheel_led_brightness: Number(e.target.value) })
                  }
                />
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">{t.lightingPreview}</div>
                </div>
              </div>
              <MouseVisual
                buttons={config.buttons}
                selectedSlot={selectedButton}
                onSelectSlot={setSelectedButton}
                glowHex={activeGlowHex}
                lang={lang}
              />
            </div>
          </div>
        )}

        {config && tab === "performance" && (
          <div style={{ maxWidth: 820 }}>
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">{t.perfTitle}</div>
                  <div className="panel-sub">{t.perfSub}</div>
                </div>
              </div>

              <div className="control-row">
                <div className="control-label">
                  <span>{t.debounceLabel}</span>
                  <strong>{config.debounce_ms} ms</strong>
                </div>
                <input
                  type="range"
                  min={1}
                  max={20}
                  value={config.debounce_ms}
                  onChange={(e) => setConfig({ ...config, debounce_ms: Number(e.target.value) })}
                />
              </div>

              <div className="control-row">
                <div className="control-label">
                  <span>{t.sleepLabel}</span>
                  <strong>
                    {config.sleep_time_sec} {t.seconds}
                  </strong>
                </div>
                <input
                  type="range"
                  min={30}
                  max={600}
                  step={10}
                  value={config.sleep_time_sec}
                  onChange={(e) => setConfig({ ...config, sleep_time_sec: Number(e.target.value) })}
                />
              </div>

              <div className="toggle-row">
                <div>
                  <div className="toggle-title">Motion Sync</div>
                  <div className="toggle-desc">{t.motionSyncDesc}</div>
                </div>
                <button
                  className={`switch ${config.motion_sync ? "on" : ""}`}
                  onClick={() => setConfig({ ...config, motion_sync: !config.motion_sync })}
                />
              </div>

              <div className="toggle-row">
                <div>
                  <div className="toggle-title">{t.angleSnapping}</div>
                  <div className="toggle-desc">{t.angleSnappingDesc}</div>
                </div>
                <button
                  className={`switch ${config.angle_snapping ? "on" : ""}`}
                  onClick={() => setConfig({ ...config, angle_snapping: !config.angle_snapping })}
                />
              </div>

              <div className="toggle-row">
                <div>
                  <div className="toggle-title">Ripple Control</div>
                  <div className="toggle-desc">{t.rippleDesc}</div>
                </div>
                <button
                  className={`switch ${config.ripple_control ? "on" : ""}`}
                  onClick={() => setConfig({ ...config, ripple_control: !config.ripple_control })}
                />
              </div>

              <div className="toggle-row" style={{ marginTop: 14 }}>
                <div>
                  <div className="toggle-title">{t.autostartTitle}</div>
                  <div className="toggle-desc">{t.autostartDesc}</div>
                </div>
                <button
                  className={`switch ${autostart ? "on" : ""}`}
                  onClick={toggleAutostart}
                />
              </div>
            </div>

            <PollingTester lang={lang} />
          </div>
        )}

        {config && tab === "profiles" && (
          <div className="panel" style={{ maxWidth: 820 }}>
            <div className="panel-header">
              <div>
                <div className="panel-title">{t.profilesTitle}</div>
                <div className="panel-sub">{t.profilesSub}</div>
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, marginBottom: 18 }}>
              <input
                className="select-input"
                style={{ flex: 1 }}
                placeholder={t.profilePlaceholder}
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
              />
              <button className="btn btn-primary" onClick={handleSaveProfile} disabled={!newProfileName.trim()}>
                <Plus size={14} />
                {t.saveCurrentProfile}
              </button>
            </div>

            <div className="btn-map-list">
              {profiles.map((p) => (
                <div key={p.id} className="btn-map-item">
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>{p.name}</div>
                    <div style={{ fontSize: 12, color: "#94a3b8" }}>{p.description}</div>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      className="btn"
                      onClick={() => {
                        setConfig({ ...p.config, raw_eeprom: config.raw_eeprom });
                        setStatus(`'${p.name}': ${t.profileLoaded}`, "ok");
                      }}
                    >
                      {t.loadProfile}
                    </button>
                    {!p.id.startsWith("preset-") && (
                      <button
                        className="btn btn-danger"
                        style={{ padding: "8px 10px" }}
                        onClick={() => handleDeleteProfile(p.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {config && tab === "safety" && (
          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">{t.safetyTitle}</div>
                <div className="panel-sub">
                  {t.backupPathLabel}: {device?.factory_backup_path || t.notCreatedYet}
                </div>
              </div>
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn" onClick={syncDevice} disabled={busy}>
                  <HardDriveDownload size={14} />
                  {t.readEepromBtn}
                </button>
                <button
                  className="btn btn-danger"
                  onClick={restoreFactory}
                  disabled={busy || readOnlyMode || !device?.factory_backup_exists}
                >
                  <RotateCcw size={14} />
                  {t.restoreFactoryBtn}
                </button>
              </div>
            </div>

            <div className="hex-dump">{hexDump}</div>
          </div>
        )}
      </main>
    </div>
  );
}
