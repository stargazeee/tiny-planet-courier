"use client";

import type { CSSProperties, ReactNode } from "react";
import { useGameStore } from "@/game/store";

const panel: CSSProperties = {
  background: "rgba(8,12,28,0.72)",
  border: "1px solid rgba(255,255,255,0.16)",
  borderRadius: 14,
  padding: "14px 18px",
  boxShadow: "0 8px 30px rgba(0,0,0,0.35)",
};

const button: CSSProperties = {
  pointerEvents: "auto",
  cursor: "pointer",
  border: "none",
  borderRadius: 10,
  padding: "10px 22px",
  fontSize: 16,
  fontWeight: 700,
  background: "#ff7a1a",
  color: "#1b1206",
};

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function Overlay({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "grid",
        placeItems: "center",
        background: "rgba(4,6,18,0.45)",
        pointerEvents: "none",
      }}
    >
      <div className="overlay-panel" style={{ ...panel, pointerEvents: "auto", textAlign: "center" }}>
        {children}
      </div>
    </div>
  );
}

export default function Hud({ onPlayAgain }: { onPlayAgain: () => void }) {
  const phase = useGameStore((s) => s.phase);
  const score = useGameStore((s) => s.score);
  const deliveries = useGameStore((s) => s.deliveries);
  const timeLeft = useGameStore((s) => s.timeLeft);
  const carrying = useGameStore((s) => s.carrying);
  const targetHouseId = useGameStore((s) => s.targetHouseId);
  const arrowAngleDeg = useGameStore((s) => s.arrowAngleDeg);
  const distanceToObjective = useGameStore((s) => s.distanceToObjective);
  const startGame = useGameStore((s) => s.startGame);
  const resumeGame = useGameStore((s) => s.resumeGame);

  return (
    <>
      {/* In-round HUD */}
      {(phase === "playing" || phase === "paused") && (
        <>
          <div className="hud-left" style={{ position: "absolute", ...panel, pointerEvents: "none" }}>
            <div className="hud-time" style={{ fontWeight: 800, lineHeight: 1 }}>
              {formatTime(timeLeft)}
            </div>
            <div className="hud-info" style={{ marginTop: 8 }}>
              🏆 Score: <strong>{score}</strong>
              <br />
              📦 Deliveries: <strong>{deliveries}</strong>
              <br />
              {carrying
                ? `📬 Carrying — deliver to house ${(targetHouseId ?? 0) + 1}`
                : "🏣 Empty-handed — go to the post office"}
            </div>
          </div>

          {/* Camera-relative arrow to the current objective */}
          <div
            className="hud-arrow"
            style={{
              position: "absolute",
              ...panel,
              pointerEvents: "none",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 2,
              minWidth: 104,
            }}
          >
            <div
              className="hud-arrow-glyph"
              style={{
                lineHeight: 1,
                color: "#ffd54a",
                transform: `rotate(${arrowAngleDeg}deg)`,
                transition: "transform 80ms linear",
              }}
            >
              ➤
            </div>
            <div style={{ fontSize: 12, opacity: 0.85 }}>
              {carrying ? "house" : "post office"} · {Math.round(distanceToObjective)}m
            </div>
          </div>
        </>
      )}

      {phase === "start" && (
        <Overlay>
          <div style={{ fontSize: 28, fontWeight: 800 }}>Tiny Planet Courier</div>
          <p style={{ opacity: 0.9, lineHeight: 1.55, margin: "10px 0" }}>
            You&apos;re at the post office. Pick up a parcel, follow the arrow to the
            glowing beacon, and deliver before the 3-minute timer runs out.
            <br />
            100 points per delivery, plus up to 50 for speed.
          </p>
          <p style={{ opacity: 0.75, fontSize: 14, lineHeight: 1.6, margin: "0 0 14px" }}>
            W/S move · A/D turn · Shift sprint · Space jump · Esc pause
            <br />
            Trees and rocks block you (jump the rocks!); ponds slow you down.
            On touch screens use the joystick (full forward = sprint), ⤒
            jump and ❚❚ pause buttons.
          </p>
          <button type="button" style={button} onClick={startGame}>
            Start round
          </button>
        </Overlay>
      )}

      {phase === "paused" && (
        <Overlay>
          <div style={{ fontSize: 26, fontWeight: 800 }}>Paused</div>
          <p style={{ opacity: 0.85, margin: "10px 0 14px" }}>
            The timer is stopped. Press Esc or the button to resume.
          </p>
          <button type="button" style={button} onClick={resumeGame}>
            Resume
          </button>
        </Overlay>
      )}

      {phase === "finished" && (
        <Overlay>
          <div style={{ fontSize: 28, fontWeight: 800 }}>Time&apos;s up!</div>
          <p style={{ fontSize: 17, lineHeight: 1.7, margin: "10px 0 14px" }}>
            🏆 Final score: <strong>{score}</strong>
            <br />
            📦 Deliveries: <strong>{deliveries}</strong>
          </p>
          <button type="button" style={button} onClick={onPlayAgain}>
            Play again
          </button>
        </Overlay>
      )}
    </>
  );
}
