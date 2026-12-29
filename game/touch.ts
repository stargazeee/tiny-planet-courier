/** Pure touch-stick mapping and keyboard/touch input merging (no DOM). */

export interface StickInput {
  /** -1 (back) .. 1 (forward), analog magnitude. */
  forward: number;
  /** -1 (right) .. 1 (left), analog magnitude. */
  turn: number;
  sprint: boolean;
}

export const STICK_DEADZONE = 0.12;
/** Forward deflection (fraction of full tilt) at/above which sprint engages. */
export const STICK_SPRINT_THRESHOLD = 0.85;

/**
 * Map a stick offset in pixels to game input.
 * Screen up (dy < 0) is forward; screen left (dx < 0) turns left,
 * matching A/D in the movement logic.
 */
export function stickOffsetToInput(dx: number, dy: number, maxRadius: number): StickInput {
  if (maxRadius <= 0) return { forward: 0, turn: 0, sprint: false };
  let nx = dx / maxRadius;
  let ny = dy / maxRadius;
  const mag = Math.hypot(nx, ny);
  if (mag < STICK_DEADZONE) return { forward: 0, turn: 0, sprint: false };
  if (mag > 1) {
    nx /= mag;
    ny /= mag;
  }
  const forward = Math.max(-1, Math.min(1, -ny)) + 0; // "+ 0" normalises -0
  const turn = Math.max(-1, Math.min(1, -nx)) + 0;
  return { forward, turn, sprint: forward >= STICK_SPRINT_THRESHOLD };
}

export interface MergeableInput {
  forward: number;
  turn: number;
  sprint: boolean;
}

/** Combine keyboard and stick input with clamping; sprint if either sprints. */
export function mergeStickInput<T extends MergeableInput>(base: T, stick: StickInput): T {
  return {
    ...base,
    forward: Math.max(-1, Math.min(1, base.forward + stick.forward)),
    turn: Math.max(-1, Math.min(1, base.turn + stick.turn)),
    sprint: base.sprint || stick.sprint,
  };
}
