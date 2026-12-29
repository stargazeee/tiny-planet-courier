"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useGameStore } from "@/game/store";
import { stickOffsetToInput } from "@/game/touch";

const STICK_TRAVEL = 38;

const baseStyle: CSSProperties = {
  position: "absolute",
  width: 124,
  height: 124,
  borderRadius: "50%",
  background: "rgba(10,16,36,0.45)",
  border: "2px solid rgba(255,255,255,0.45)",
  touchAction: "none",
  userSelect: "none",
  WebkitUserSelect: "none",
  pointerEvents: "auto",
};

const roundButton: CSSProperties = {
  position: "absolute",
  borderRadius: "50%",
  background: "rgba(10,16,36,0.55)",
  border: "2px solid rgba(255,255,255,0.5)",
  color: "#fff",
  touchAction: "none",
  userSelect: "none",
  WebkitUserSelect: "none",
  pointerEvents: "auto",
  cursor: "pointer",
};

interface TouchControlsProps {
  onStick: (forward: number, turn: number, sprint: boolean) => void;
  onJump: () => void;
}

export default function TouchControls({ onStick, onJump }: TouchControlsProps) {
  const phase = useGameStore((s) => s.phase);
  const pauseGame = useGameStore((s) => s.pauseGame);
  const [isTouch, setIsTouch] = useState(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [jumpActive, setJumpActive] = useState(false);
  const stickPointer = useRef<number | null>(null);
  const stickBase = useRef<HTMLDivElement>(null);

  // Show only on touch devices: coarse pointer, or once a touch pointer is used.
  useEffect(() => {
    const mq = window.matchMedia("(pointer: coarse)");
    const update = () => setIsTouch(mq.matches || "ontouchstart" in window);
    update();
    mq.addEventListener?.("change", update);
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") setIsTouch(true);
    };
    window.addEventListener("pointerdown", onPointer);
    return () => {
      mq.removeEventListener?.("change", update);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  // Always release the stick on unmount/hide so movement never sticks.
  useEffect(() => {
    return () => {
      stickPointer.current = null;
      onStick(0, 0, false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!isTouch || phase !== "playing") return null;

  const applyStick = (clientX: number, clientY: number) => {
    const el = stickBase.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    let dx = clientX - (rect.left + rect.width / 2);
    let dy = clientY - (rect.top + rect.height / 2);
    const mag = Math.hypot(dx, dy);
    if (mag > STICK_TRAVEL) {
      dx = (dx / mag) * STICK_TRAVEL;
      dy = (dy / mag) * STICK_TRAVEL;
    }
    setKnob({ x: dx, y: dy });
    const input = stickOffsetToInput(dx, dy, STICK_TRAVEL);
    onStick(input.forward, input.turn, input.sprint);
  };

  const resetStick = () => {
    stickPointer.current = null;
    setKnob({ x: 0, y: 0 });
    onStick(0, 0, false);
  };

  return (
    <>
      {/* Virtual joystick (bottom-left, safe-area aware) */}
      <div
        ref={stickBase}
        aria-label="Movement joystick"
        style={{
          ...baseStyle,
          left: "calc(18px + env(safe-area-inset-left, 0px))",
          bottom: "calc(18px + env(safe-area-inset-bottom, 0px))",
        }}
        onPointerDown={(e) => {
          if (stickPointer.current !== null) return;
          stickPointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          e.preventDefault();
          applyStick(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (stickPointer.current === e.pointerId) {
            e.preventDefault();
            applyStick(e.clientX, e.clientY);
          }
        }}
        onPointerUp={(e) => {
          if (stickPointer.current === e.pointerId) resetStick();
        }}
        onPointerCancel={(e) => {
          if (stickPointer.current === e.pointerId) resetStick();
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            width: 56,
            height: 56,
            borderRadius: "50%",
            background: "rgba(255,255,255,0.75)",
            transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
          }}
        />
      </div>

      {/* Jump button (bottom-right) — independent pointer, multi-touch safe */}
      <button
        type="button"
        aria-label="Jump"
        style={{
          ...roundButton,
          width: 82,
          height: 82,
          fontSize: 30,
          right: "calc(18px + env(safe-area-inset-right, 0px))",
          bottom: "calc(18px + env(safe-area-inset-bottom, 0px))",
          background: jumpActive ? "rgba(255,122,26,0.85)" : "rgba(10,16,36,0.55)",
        }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          setJumpActive(true);
          onJump();
        }}
        onPointerUp={() => setJumpActive(false)}
        onPointerCancel={() => setJumpActive(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        ⤒
      </button>

      {/* Pause button (top-right, safe-area aware) */}
      <button
        type="button"
        aria-label="Pause"
        style={{
          ...roundButton,
          width: 48,
          height: 48,
          fontSize: 20,
          top: "calc(12px + env(safe-area-inset-top, 0px))",
          right: "calc(12px + env(safe-area-inset-right, 0px))",
        }}
        onClick={pauseGame}
      >
        ❚❚
      </button>
    </>
  );
}
