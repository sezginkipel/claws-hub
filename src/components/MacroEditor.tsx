import React, { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Circle, HardDriveDownload, Plus, Save, Square, Trash2 } from "lucide-react";
import { HardwareMacro, MacroStep } from "../types";
import { DOM_CODE_TO_HID, hidKeyName } from "../hidKeys";
import { Lang, TRANSLATIONS } from "../i18n";

interface Props {
  readOnlyMode: boolean;
  isLive: boolean;
  lang: Lang;
  onStatus: (msg: string, kind: "ok" | "warn" | "err") => void;
}

export const MacroEditor: React.FC<Props> = ({ readOnlyMode, isLive, lang, onStatus }) => {
  const t = TRANSLATIONS[lang];
  const [slot, setSlot] = useState(3);
  const [name, setName] = useState("Quick Macro");
  const [steps, setSteps] = useState<MacroStep[]>([
    { event_type: 1, category: 0, code: 0x04, delay_ms: 25 },
    { event_type: 2, category: 0, code: 0x04, delay_ms: 25 },
  ]);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const lastEventTime = useRef<number>(0);

  useEffect(() => {
    if (!recording) return;
    lastEventTime.current = performance.now();

    const handleKey = (evType: number) => (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.repeat) return;
      const hid = DOM_CODE_TO_HID[e.code];
      if (!hid) return;
      const now = performance.now();
      const delta = Math.max(5, Math.min(5000, Math.round(now - lastEventTime.current)));
      lastEventTime.current = now;
      setSteps((prev) => {
        if (prev.length >= 70) return prev;
        return [...prev, { event_type: evType, category: 0, code: hid, delay_ms: delta }];
      });
    };

    const down = handleKey(1);
    const up = handleKey(2);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [recording]);

  const readFromMouse = async () => {
    setBusy(true);
    try {
      const m = await invoke<HardwareMacro>("read_hardware_macro", { slot });
      setName(m.name);
      setSteps(m.steps);
      onStatus(
        lang === "tr"
          ? `Slot ${slot + 1} mouse hafızasından okundu (${m.steps.length} adım).`
          : `Read Slot ${slot + 1} from mouse memory (${m.steps.length} steps).`,
        "ok"
      );
    } catch (err) {
      onStatus(String(err), "err");
    } finally {
      setBusy(false);
    }
  };

  const writeToMouse = async () => {
    setBusy(true);
    try {
      const msg = await invoke<string>("write_hardware_macro", {
        macroDef: { slot, name, repeat_mode: 1, steps },
        readOnlyMode,
      });
      onStatus(msg, "ok");
    } catch (err) {
      onStatus(String(err), "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <div className="panel-title">{t.macroTitle}</div>
          <div className="panel-sub">{t.macroSub}</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" onClick={readFromMouse} disabled={busy || !isLive}>
            <HardDriveDownload size={14} />
            {t.readFromMouse}
          </button>
          <button
            className="btn btn-primary"
            onClick={writeToMouse}
            disabled={busy || readOnlyMode || !isLive}
          >
            <Save size={14} />
            {t.writeToMemory}
          </button>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 12, marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 6 }}>{t.targetSlot}</div>
          <select
            className="select-input"
            style={{ width: "100%" }}
            value={slot}
            onChange={(e) => setSlot(Number(e.target.value))}
          >
            {t.slotNames.map((label, idx) => (
              <option key={label} value={idx}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 6 }}>{t.macroName}</div>
          <input
            className="select-input"
            style={{ width: "100%" }}
            value={name}
            maxLength={28}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
          <button
            className={`btn ${recording ? "btn-danger" : ""}`}
            onClick={() => setRecording((r) => !r)}
          >
            {recording ? <Square size={14} /> : <Circle size={14} color="#ff4081" />}
            {recording ? t.stopRec : t.startRec}
          </button>
          <button
            className="btn"
            onClick={() =>
              setSteps((prev) => [
                ...prev,
                { event_type: 1, category: 0, code: 0x2c, delay_ms: 30 },
              ])
            }
          >
            <Plus size={14} />
            {t.addStep}
          </button>
          <button className="btn" onClick={() => setSteps([])}>
            {t.clear}
          </button>
        </div>
      </div>

      {recording && (
        <div className="status-banner warn" style={{ marginBottom: 14 }}>
          <span>{t.recBanner}</span>
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 7, maxHeight: 330, overflowY: "auto" }}>
        {steps.length === 0 ? (
          <div style={{ color: "#64748b", fontSize: 13, padding: 18, textAlign: "center" }}>
            {t.noStepsYet}
          </div>
        ) : (
          steps.map((st, idx) => (
            <div
              key={idx}
              style={{
                display: "grid",
                gridTemplateColumns: "46px 110px 1fr 120px 36px",
                alignItems: "center",
                gap: 10,
                padding: "8px 12px",
                borderRadius: 10,
                background: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,255,255,0.06)",
                fontSize: 12.5,
              }}
            >
              <span style={{ color: "#64748b", fontFamily: "JetBrains Mono" }}>#{idx + 1}</span>
              <select
                className="select-input"
                value={st.event_type}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, event_type: v } : x)));
                }}
              >
                <option value={1}>{t.keyDown}</option>
                <option value={2}>{t.keyUp}</option>
              </select>

              <div style={{ fontFamily: "JetBrains Mono", color: "#00e5ff" }}>
                {st.category === 0
                  ? `${t.keyboardPrefix}: ${hidKeyName(st.code)}`
                  : `${t.mousePrefix}: 0x${st.code.toString(16)}`}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  className="select-input"
                  style={{ width: 76 }}
                  value={st.delay_ms}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(5000, Number(e.target.value) || 10));
                    setSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, delay_ms: v } : x)));
                  }}
                />
                <span style={{ color: "#94a3b8", fontSize: 11 }}>ms</span>
              </div>

              <button
                className="btn"
                style={{ padding: 6 }}
                onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
              >
                <Trash2 size={13} color="#ff4081" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
