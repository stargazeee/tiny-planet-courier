import { create } from "zustand";

interface HudState {
  height: number;
  speed: number;
  grounded: boolean;
  /** Degrees heading relative to spawn -Z, for debugging pole behaviour. */
  headingDeg: number;
  setHud: (h: Partial<Omit<HudState, "setHud">>) => void;
}

export const useHudStore = create<HudState>((set) => ({
  height: 0,
  speed: 0,
  grounded: true,
  headingDeg: 0,
  setHud: (h) => set(h),
}));
