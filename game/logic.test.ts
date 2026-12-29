import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  FIXED_STEP,
  PLANET_RADIUS,
  WALK_SPEED,
  SPRINT_SPEED,
  cameraLookTarget,
  createInitialState,
  dampFactor,
  desiredCameraPosition,
  getForward,
  getHeight,
  stepPlayer,
  type PlayerInput,
  type PlayerState,
} from "./logic";

const idle: PlayerInput = { forward: 0, turn: 0, sprint: false, jump: false };

function run(state: PlayerState, input: PlayerInput, seconds: number) {
  const steps = Math.round(seconds / FIXED_STEP);
  for (let i = 0; i < steps; i++) stepPlayer(state, input, FIXED_STEP);
}

function upDot(state: PlayerState): number {
  // Player local +Y in world vs surface normal: 1 = perfectly upright.
  const localUp = new THREE.Vector3(0, 1, 0).applyQuaternion(state.quaternion);
  const normal = state.position.clone().normalize();
  return localUp.dot(normal);
}

describe("spawn", () => {
  it("starts on the surface and upright", () => {
    const s = createInitialState();
    expect(getHeight(s)).toBeCloseTo(0, 6);
    expect(s.position.length()).toBeCloseTo(PLANET_RADIUS, 6);
    expect(upDot(s)).toBeCloseTo(1, 6);
    expect(s.grounded).toBe(true);
  });
});

describe("walking", () => {
  it("moves forward along the sphere at walk speed", () => {
    const s = createInitialState();
    const start = s.position.clone();
    run(s, { ...idle, forward: 1 }, 1);
    // Arc distance travelled ~= speed * time.
    const angle = start.angleTo(s.position);
    expect(angle * PLANET_RADIUS).toBeCloseTo(WALK_SPEED, 0);
    expect(getHeight(s)).toBeCloseTo(0, 6);
  });

  it("sprint is faster than walk", () => {
    const walk = createInitialState();
    const sprint = createInitialState();
    run(walk, { ...idle, forward: 1 }, 1);
    run(sprint, { ...idle, forward: 1, sprint: true }, 1);
    const walkAngle = new THREE.Vector3(0, PLANET_RADIUS, 0).angleTo(walk.position);
    const sprintAngle = new THREE.Vector3(0, PLANET_RADIUS, 0).angleTo(sprint.position);
    expect(sprintAngle).toBeGreaterThan(walkAngle);
    expect(sprintAngle * PLANET_RADIUS).toBeCloseTo(SPRINT_SPEED, 0);
  });

  it("moves backward with negative forward", () => {
    const s = createInitialState();
    run(s, { ...idle, forward: -1 }, 0.5);
    // Spawn faces -Z, so backward heads toward +Z.
    expect(s.position.z).toBeGreaterThan(0);
  });

  it("is deterministic for a fixed number of fixed steps", () => {
    const a = createInitialState();
    const b = createInitialState();
    run(a, { ...idle, forward: 1, turn: 0.3 }, 2);
    run(b, { ...idle, forward: 1, turn: 0.3 }, 2);
    expect(a.position.distanceTo(b.position)).toBeCloseTo(0, 9);
    expect(a.quaternion.angleTo(b.quaternion)).toBeCloseTo(0, 9);
  });
});

describe("turning", () => {
  it("turn left rotates the heading", () => {
    const s = createInitialState();
    const before = getForward(s, new THREE.Vector3()).clone();
    run(s, { ...idle, turn: 1 }, 0.5);
    const after = getForward(s, new THREE.Vector3()).clone();
    expect(before.angleTo(after)).toBeGreaterThan(0.5);
    // Stayed in place.
    expect(getHeight(s)).toBeCloseTo(0, 6);
  });
});

describe("jump and gravity", () => {
  it("jump rises then lands back on the surface", () => {
    const s = createInitialState();
    stepPlayer(s, { ...idle, jump: true }, FIXED_STEP);
    let maxHeight = 0;
    for (let i = 0; i < 120; i++) {
      stepPlayer(s, idle, FIXED_STEP);
      maxHeight = Math.max(maxHeight, getHeight(s));
    }
    expect(maxHeight).toBeGreaterThan(0.5);
    expect(getHeight(s)).toBeCloseTo(0, 6);
    expect(s.grounded).toBe(true);
    expect(s.radialVelocity).toBe(0);
  });

  it("does not jump again mid-air", () => {
    const s = createInitialState();
    stepPlayer(s, { ...idle, jump: true }, FIXED_STEP);
    const vAfterFirst = s.radialVelocity;
    stepPlayer(s, { ...idle, jump: true }, FIXED_STEP);
    // Gravity decayed the velocity; a second jump did not reset it upward.
    expect(s.radialVelocity).toBeLessThan(vAfterFirst);
  });
});

describe("planet-wide uprightness (no pole flip)", () => {
  it("stays upright walking to the opposite side of the planet", () => {
    const s = createInitialState();
    // Walk halfway around (pi * R metres) — ends near the antipode ("bottom").
    const seconds = (Math.PI * PLANET_RADIUS) / WALK_SPEED;
    run(s, { ...idle, forward: 1 }, seconds);
    expect(upDot(s)).toBeCloseTo(1, 4);
    expect(getHeight(s)).toBeCloseTo(0, 4);
    // Near the antipode of spawn (0, R, 0).
    const antipodeDistance = s.position.distanceTo(new THREE.Vector3(0, -PLANET_RADIUS, 0));
    expect(antipodeDistance).toBeLessThan(1.5);
  });

  it("stays upright after a full loop around the planet", () => {
    const s = createInitialState();
    const seconds = (2 * Math.PI * PLANET_RADIUS) / WALK_SPEED;
    run(s, { ...idle, forward: 1 }, seconds);
    expect(upDot(s)).toBeCloseTo(1, 4);
    expect(s.position.distanceTo(new THREE.Vector3(0, PLANET_RADIUS, 0))).toBeLessThan(1.5);
  });

  it("stays upright when turning at the pole then walking", () => {
    const s = createInitialState();
    run(s, { ...idle, turn: 1 }, 1); // turn 2.4 rad at the pole
    run(s, { ...idle, forward: 1 }, 2);
    expect(upDot(s)).toBeCloseTo(1, 4);
    expect(getHeight(s)).toBeCloseTo(0, 4);
  });
});

describe("camera helpers", () => {
  it("camera sits behind and above the player", () => {
    const s = createInitialState();
    const cam = desiredCameraPosition(s);
    const forward = getForward(s, new THREE.Vector3());
    const behind = cam.clone().sub(s.position).dot(forward);
    expect(behind).toBeLessThan(0); // opposite the facing direction
    expect(cam.y).toBeGreaterThan(s.position.y); // above at spawn up=+Y
    const look = cameraLookTarget(s);
    expect(look.distanceTo(s.position)).toBeCloseTo(1.6, 6);
  });

  it("camera position is valid at the antipode (no flip)", () => {
    const s = createInitialState();
    const seconds = (Math.PI * PLANET_RADIUS) / WALK_SPEED;
    run(s, { ...idle, forward: 1 }, seconds);
    const cam = desiredCameraPosition(s);
    const up = s.position.clone().normalize();
    // Camera is offset along +up from the player, i.e. below origin here.
    expect(cam.clone().sub(s.position).dot(up)).toBeGreaterThan(0);
    expect(Number.isFinite(cam.x + cam.y + cam.z)).toBe(true);
  });

  it("dampFactor approaches 1 and frame-rate independent-ish", () => {
    expect(dampFactor(5, 0)).toBe(0);
    expect(dampFactor(5, 1)).toBeCloseTo(1 - Math.exp(-5), 9);
    const oneBig = dampFactor(4, 1 / 30);
    const twoSmall = 1 - Math.pow(1 - dampFactor(4, 1 / 60), 2);
    expect(oneBig).toBeCloseTo(twoSmall, 9);
  });
});
