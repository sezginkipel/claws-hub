import React, { useRef, useState } from "react";
import { Activity, RotateCcw } from "lucide-react";
import { Lang, TRANSLATIONS } from "../i18n";

export const PollingTester: React.FC<{ lang: Lang }> = ({ lang }) => {
  const t = TRANSLATIONS[lang];
  const [currentHz, setCurrentHz] = useState(0);
  const [peakHz, setPeakHz] = useState(0);
  const [avgHz, setAvgHz] = useState(0);
  const [history, setHistory] = useState<number[]>(Array(32).fill(0));
  const timestampsRef = useRef<number[]>([]);
  const samplesRef = useRef<number[]>([]);
  const lastUiRef = useRef<number>(0);

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const native = e.nativeEvent;
    const coalesced =
      typeof native.getCoalescedEvents === "function"
        ? native.getCoalescedEvents()
        : [native];

    const now = performance.now();
    const list = timestampsRef.current;
    for (const ev of coalesced) {
      list.push(ev.timeStamp || now);
    }

    const cutoff = now - 500;
    while (list.length > 0 && list[0] < cutoff) {
      list.shift();
    }

    if (now - lastUiRef.current >= 90 && list.length > 2) {
      lastUiRef.current = now;
      const spanMs = Math.max(1, list[list.length - 1] - list[0]);
      const hz = Math.round(((list.length - 1) * 1000) / spanMs);
      const clamped = Math.min(2000, hz);
      setCurrentHz(clamped);
      setPeakHz((p) => Math.max(p, clamped));
      samplesRef.current.push(clamped);
      if (samplesRef.current.length > 25) samplesRef.current.shift();
      const avg = Math.round(
        samplesRef.current.reduce((a, b) => a + b, 0) / samplesRef.current.length
      );
      setAvgHz(avg);
      setHistory((prev) => [...prev.slice(1), clamped]);
    }
  };

  const reset = () => {
    timestampsRef.current = [];
    samplesRef.current = [];
    setCurrentHz(0);
    setPeakHz(0);
    setAvgHz(0);
    setHistory(Array(32).fill(0));
  };

  const maxScale = Math.max(1000, peakHz);
  const points = history
    .map((v, i) => {
      const x = (i / (history.length - 1)) * 300;
      const y = 58 - (Math.min(v, maxScale) / maxScale) * 52;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="panel" style={{ marginTop: 18 }}>
      <div className="panel-header">
        <div>
          <div className="panel-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Activity size={16} color="#00e5ff" />
            {t.hzTesterTitle}
          </div>
          <div className="panel-sub">{t.hzTesterSub}</div>
        </div>
        <button className="btn" onClick={reset}>
          <RotateCcw size={13} />
          {t.reset}
        </button>
      </div>

      <div
        onPointerMove={onPointerMove}
        style={{
          height: 148,
          borderRadius: 12,
          border: "1px dashed rgba(0, 229, 255, 0.35)",
          background: "radial-gradient(circle at center, rgba(0,229,255,0.06), rgba(9,11,16,0.75))",
          display: "grid",
          gridTemplateColumns: "1fr 1.2fr",
          alignItems: "center",
          padding: "14px 20px",
          cursor: "crosshair",
        }}
      >
        <div style={{ display: "flex", gap: 22 }}>
          <div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>{t.hzCurrent}</div>
            <div style={{ fontSize: 28, fontWeight: 800, color: "#00e5ff", fontFamily: "JetBrains Mono" }}>
              {currentHz}
              <span style={{ fontSize: 12, marginLeft: 4 }}>Hz</span>
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>{t.hzAvg}</div>
            <div style={{ fontSize: 20, fontWeight: 700, fontFamily: "JetBrains Mono", marginTop: 6 }}>
              {avgHz} Hz
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>{t.hzPeak}</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "#00e676", fontFamily: "JetBrains Mono", marginTop: 6 }}>
              {peakHz} Hz
            </div>
          </div>
        </div>

        <svg viewBox="0 0 300 64" width="100%" height="68" preserveAspectRatio="none">
          <polyline
            fill="none"
            stroke="#00e5ff"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={points}
          />
        </svg>
      </div>
    </div>
  );
};
