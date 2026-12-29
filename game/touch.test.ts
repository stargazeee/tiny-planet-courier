import { describe, expect, it } from "vitest";
import { mergeStickInput, stickOffsetToInput } from "./touch";

describe("stickOffsetToInput", () => {
  const R = 40;

  it("centred and small offsets are inside the deadzone", () => {
    expect(stickOffsetToInput(0, 0, R)).toEqual({ forward: 0, turn: 0, sprint: false });
    expect(stickOffsetToInput(3, -3, R).forward).toBe(0); // magnitude < 0.12 * R
  });

  it("full up is forward 1 and sprints; half up is analog forward, no sprint", () => {
    expect(stickOffsetToInput(0, -R, R)).toEqual({ forward: 1, turn: 0, sprint: true });
    const half = stickOffsetToInput(0, -R / 2, R);
    expect(half.forward).toBeCloseTo(0.5, 9);
    expect(half.sprint).toBe(false);
  });

  it("left turns left (+), right turns right (-), down is backward", () => {
    expect(stickOffsetToInput(-R, 0, R).turn).toBeCloseTo(1, 9);
    expect(stickOffsetToInput(R, 0, R).turn).toBeCloseTo(-1, 9);
    expect(stickOffsetToInput(0, R, R).forward).toBeCloseTo(-1, 9);
  });

  it("diagonal beyond the rim is clamped to unit magnitude", () => {
    const v = stickOffsetToInput(R, -R, R);
    expect(Math.hypot(v.forward, v.turn)).toBeCloseTo(1, 9);
    expect(v.sprint).toBe(false); // forward component is ~0.71, below sprint threshold
  });

  it("sprint threshold is at 85% forward deflection", () => {
    expect(stickOffsetToInput(0, -0.84 * R, R).sprint).toBe(false);
    expect(stickOffsetToInput(0, -0.85 * R, R).sprint).toBe(true);
    expect(stickOffsetToInput(0, -0.9 * R, R).sprint).toBe(true);
  });
});

describe("mergeStickInput", () => {
  it("adds keyboard and stick with clamping, sprint if either sprints", () => {
    const merged = mergeStickInput(
      { forward: 1, turn: 0.5, sprint: false, jump: false },
      { forward: 0.5, turn: -1, sprint: true },
    );
    expect(merged.forward).toBe(1); // clamped
    expect(merged.turn).toBeCloseTo(-0.5, 9);
    expect(merged.sprint).toBe(true);
    expect(merged.jump).toBe(false); // unrelated fields preserved
  });
});
