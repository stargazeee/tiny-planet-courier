import { create } from "zustand";
import {
  ROUND_SECONDS,
  type GamePhase,
  type ObjectiveKind,
} from "./rules";

export interface HudFields {
  height: number;
  speed: number;
  grounded: boolean;
}

export interface RoundFields {
  phase: GamePhase;
  score: number;
  deliveries: number;
  timeLeft: number;
  carrying: boolean;
  targetHouseId: number | null;
  objectiveKind: ObjectiveKind;
  arrowAngleDeg: number;
  distanceToObjective: number;
  lastBonus: number | null;
  lastDeliveryPoints: number | null;
}

const initialRound: RoundFields = {
  phase: "start",
  score: 0,
  deliveries: 0,
  timeLeft: ROUND_SECONDS,
  carrying: false,
  targetHouseId: null,
  objectiveKind: "post-office",
  arrowAngleDeg: 0,
  distanceToObjective: 0,
  lastBonus: null,
  lastDeliveryPoints: null,
};

interface GameStore extends RoundFields, HudFields {
  startGame: () => void;
  /** Reset all round fields and immediately enter the playing phase. */
  startNewRound: () => void;
  pauseGame: () => void;
  resumeGame: () => void;
  togglePause: () => void;
  finishGame: () => void;
  sync: (fields: Partial<RoundFields & HudFields>) => void;
}

export const useGameStore = create<GameStore>((set, get) => ({
  ...initialRound,
  height: 0,
  speed: 0,
  grounded: true,
  startGame: () => {
    if (get().phase === "start") set({ phase: "playing" });
  },
  startNewRound: () => set({ ...initialRound, phase: "playing" }),
  pauseGame: () => {
    if (get().phase === "playing") set({ phase: "paused" });
  },
  resumeGame: () => {
    if (get().phase === "paused") set({ phase: "playing" });
  },
  togglePause: () => {
    const phase = get().phase;
    if (phase === "playing") set({ phase: "paused" });
    else if (phase === "paused") set({ phase: "playing" });
  },
  finishGame: () => set({ phase: "finished" }),
  sync: (fields) => set(fields),
}));

/** Backwards-compatible alias for the Phase 1 HUD-only accessors. */
export const useHudStore = useGameStore;
