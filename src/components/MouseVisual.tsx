import React from "react";
import { ButtonMapping } from "../types";
import { describeButtonAction } from "../hidKeys";
import { Lang, TRANSLATIONS } from "../i18n";

interface Props {
  buttons: ButtonMapping[];
  selectedSlot: number;
  onSelectSlot: (slot: number) => void;
  glowHex: string;
  lang: Lang;
}

export const MouseVisual: React.FC<Props> = ({
  buttons,
  selectedSlot,
  onSelectSlot,
  glowHex,
  lang,
}) => {
  const t = TRANSLATIONS[lang];
  const fillFor = (slot: number) =>
    selectedSlot === slot ? "rgba(0, 229, 255, 0.32)" : "rgba(255, 255, 255, 0.04)";
  const strokeFor = (slot: number) =>
    selectedSlot === slot ? "#00E5FF" : "rgba(255, 255, 255, 0.22)";

  return (
    <div className="mouse-stage">
      <div className="mouse-glow" style={{ background: glowHex }} />
      <svg
        viewBox="0 0 260 400"
        width="250"
        height="385"
        style={{ position: "relative", zIndex: 2, filter: "drop-shadow(0 18px 34px rgba(0,0,0,0.65))" }}
      >
        {/* Outer body silhouette */}
        <path
          d="M 70 62 C 70 25, 190 25, 190 62 L 204 180 C 212 285, 192 368, 130 374 C 68 368, 48 285, 56 180 Z"
          fill="#111622"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="2"
        />

        {/* Left Click (Slot 0) */}
        <path
          d="M 72 64 C 72 34, 118 28, 126 30 L 126 156 L 59 156 Z"
          fill={fillFor(0)}
          stroke={strokeFor(0)}
          strokeWidth={selectedSlot === 0 ? 2.5 : 1.5}
          style={{ cursor: "pointer", transition: "all 0.16s" }}
          onClick={() => onSelectSlot(0)}
        />

        {/* Right Click (Slot 1) */}
        <path
          d="M 188 64 C 188 34, 142 28, 134 30 L 134 156 L 201 156 Z"
          fill={fillFor(1)}
          stroke={strokeFor(1)}
          strokeWidth={selectedSlot === 1 ? 2.5 : 1.5}
          style={{ cursor: "pointer", transition: "all 0.16s" }}
          onClick={() => onSelectSlot(1)}
        />

        {/* Scroll Wheel (Slot 2) */}
        <rect
          x="120"
          y="62"
          width="20"
          height="52"
          rx="10"
          fill={fillFor(2)}
          stroke={glowHex}
          strokeWidth={selectedSlot === 2 ? 3 : 2}
          style={{ cursor: "pointer", transition: "all 0.16s" }}
          onClick={() => onSelectSlot(2)}
        />

        {/* DPI Button (Slot 5) */}
        <rect
          x="122"
          y="124"
          width="16"
          height="24"
          rx="6"
          fill={fillFor(5)}
          stroke={strokeFor(5)}
          strokeWidth={selectedSlot === 5 ? 2.5 : 1.5}
          style={{ cursor: "pointer", transition: "all 0.16s" }}
          onClick={() => onSelectSlot(5)}
        />

        {/* Side Forward M5 (Slot 4) */}
        <path
          d="M 46 135 L 58 138 L 56 182 L 45 178 Z"
          fill={fillFor(4)}
          stroke={strokeFor(4)}
          strokeWidth={selectedSlot === 4 ? 2.5 : 1.5}
          style={{ cursor: "pointer", transition: "all 0.16s" }}
          onClick={() => onSelectSlot(4)}
        />

        {/* Side Back M4 (Slot 3) */}
        <path
          d="M 45 186 L 56 189 L 58 232 L 47 228 Z"
          fill={fillFor(3)}
          stroke={strokeFor(3)}
          strokeWidth={selectedSlot === 3 ? 2.5 : 1.5}
          style={{ cursor: "pointer", transition: "all 0.16s" }}
          onClick={() => onSelectSlot(3)}
        />

        {/* Claws RGB emblem on palm */}
        <circle cx="130" cy="272" r="24" fill="none" stroke={glowHex} strokeWidth="2.2" opacity="0.85" />
        <path
          d="M 121 264 L 130 282 L 139 264"
          fill="none"
          stroke={glowHex}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Subtle bottom RGB strip */}
        <path
          d="M 80 348 Q 130 370 180 348"
          fill="none"
          stroke={glowHex}
          strokeWidth="3.5"
          strokeLinecap="round"
          opacity="0.9"
        />
      </svg>

      {buttons[selectedSlot] && (
        <div
          style={{
            marginTop: 10,
            padding: "8px 14px",
            borderRadius: 10,
            background: "rgba(0, 229, 255, 0.08)",
            border: "1px solid rgba(0, 229, 255, 0.25)",
            fontSize: 12.5,
            textAlign: "center",
          }}
        >
          <span style={{ color: "#94a3b8" }}>
            {t.buttonLabels[selectedSlot] ?? buttons[selectedSlot].label}:{" "}
          </span>
          <strong style={{ color: "#00e5ff" }}>
            {describeButtonAction(buttons[selectedSlot], lang)}
          </strong>
        </div>
      )}
    </div>
  );
};
