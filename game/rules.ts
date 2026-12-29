import * as THREE from "three";
import {
  PLANET_RADIUS,
  SPRINT_SPEED,
  WALK_SPEED,
  type PlayerState,
} from "./logic";

/** Random source: returns a float in [0, 1). Injected so tests control it. */
export type Rng = () => number;

export const ROUND_SECONDS = 180;
export const POST_OFFICE_ID = "post-office";
export const HOUSE_COUNT = 8;
/** Surface (arc) distance within which pickup/delivery triggers. */
export const INTERACTION_RADIUS = 2.5;
export const BASE_DELIVERY_POINTS = 100;
export const MAX_SPEED_BONUS = 50;

export type GamePhase = "start" | "playing" | "paused" | "finished";
export type ObjectiveKind = "post-office" | "house";

export interface Site {
  /** Surface point: position = direction * PLANET_RADIUS. */
  direction: THREE.Vector3;
  position: THREE.Vector3;
  /** Upright on the surface: local +Y aligned with the surface normal. */
  quaternion: THREE.Quaternion;
}

export interface Layout {
  postOffice: Site;
  houses: Site[];
}

function makeSite(direction: THREE.Vector3): Site {
  const dir = direction.clone().normalize();
  return {
    direction: dir,
    position: dir.clone().multiplyScalar(PLANET_RADIUS),
    quaternion: new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir,
    ),
  };
}

/**
 * Deterministic evenly-spread layout: 9 Fibonacci-sphere points.
 * The point nearest the north pole is the post office; the rest are houses.
 */
export function createLayout(): Layout {
  const total = HOUSE_COUNT + 1;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < total; i++) {
    const y = 1 - ((i + 0.5) * 2) / total;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = i * goldenAngle + 0.7;
    dirs.push(new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r));
  }
  let poIndex = 0;
  for (let i = 1; i < dirs.length; i++) {
    if (dirs[i].y > dirs[poIndex].y) poIndex = i;
  }
  return {
    postOffice: makeSite(dirs[poIndex]),
    houses: dirs.filter((_, i) => i !== poIndex).map(makeSite),
  };
}

/** Player spawn state at the post office, upright on the surface. */
export function spawnPlayerState(layout: Layout): PlayerState {
  return {
    position: layout.postOffice.position.clone(),
    quaternion: layout.postOffice.quaternion.clone(),
    radialVelocity: 0,
    grounded: true,
  };
}

/** Shortest surface (great-circle arc) distance between two surface points. */
export function surfaceDistance(a: THREE.Vector3, b: THREE.Vector3): number {
  const da = a.clone().normalize();
  const db = b.clone().normalize();
  return Math.acos(THREE.MathUtils.clamp(da.dot(db), -1, 1)) * PLANET_RADIUS;
}

export interface RoundState {
  phase: GamePhase;
  carrying: boolean;
  /** Index into layout.houses, or null when not carrying. */
  targetHouseId: number | null;
  lastHouseId: number | null;
  score: number;
  deliveries: number;
  /** Seconds of play elapsed (only advances while playing). */
  elapsed: number;
  timeLeft: number;
  pickupElapsed: number | null;
  pickupDistance: number | null;
  lastBonus: number | null;
  lastDeliveryPoints: number | null;
}

export function createRoundState(): RoundState {
  return {
    phase: "start",
    carrying: false,
    targetHouseId: null,
    lastHouseId: null,
    score: 0,
    deliveries: 0,
    elapsed: 0,
    timeLeft: ROUND_SECONDS,
    pickupElapsed: null,
    pickupDistance: null,
    lastBonus: null,
    lastDeliveryPoints: null,
  };
}

/** Fully reset a round state in place (same object identity). */
export function resetRoundState(state: RoundState): void {
  Object.assign(state, createRoundState());
}

/** Uniform random house index, excluding `lastHouseId` when given. */
export function pickTargetHouse(
  rng: Rng,
  lastHouseId: number | null,
  houseCount: number = HOUSE_COUNT,
): number {
  const candidates: number[] = [];
  for (let i = 0; i < houseCount; i++) {
    if (i !== lastHouseId) candidates.push(i);
  }
  const roll = Math.min(Math.max(rng(), 0), 0.999999999);
  return candidates[Math.floor(roll * candidates.length)];
}

/**
 * Speed bonus 0..50 from average surface speed over the delivery:
 * walking speed earns 0, sprinting the whole way earns the maximum.
 */
export function speedBonus(distance: number, timeTaken: number): number {
  if (distance <= 0 || timeTaken <= 0) return MAX_SPEED_BONUS;
  const avgSpeed = distance / timeTaken;
  const ratio = THREE.MathUtils.clamp(
    (avgSpeed - WALK_SPEED) / (SPRINT_SPEED - WALK_SPEED),
    0,
    1,
  );
  return Math.round(MAX_SPEED_BONUS * ratio);
}

/** Advance the timer; only while playing. Finishes the round at zero. */
export function tickRound(state: RoundState, dt: number): void {
  if (state.phase !== "playing") return;
  state.elapsed += dt;
  state.timeLeft = Math.max(0, ROUND_SECONDS - state.elapsed);
  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    state.phase = "finished";
  }
}

export interface GameEvent {
  kind: "none" | "pickup" | "delivery" | "finish";
  bonus?: number;
  points?: number;
}

/**
 * One fixed-step game update: timer, then pickup/delivery checks.
 * Call only after the player has moved for this step.
 */
export function updateGame(
  state: RoundState,
  layout: Layout,
  playerPosition: THREE.Vector3,
  dt: number,
  rng: Rng,
): GameEvent {
  tickRound(state, dt);
  if (state.phase === "finished") return { kind: "finish" };
  if (state.phase !== "playing") return { kind: "none" };

  if (!state.carrying) {
    if (
      surfaceDistance(playerPosition, layout.postOffice.position) <=
      INTERACTION_RADIUS
    ) {
      const target = pickTargetHouse(rng, state.lastHouseId, layout.houses.length);
      state.carrying = true;
      state.targetHouseId = target;
      state.pickupElapsed = state.elapsed;
      state.pickupDistance = surfaceDistance(
        layout.postOffice.position,
        layout.houses[target].position,
      );
      return { kind: "pickup" };
    }
    return { kind: "none" };
  }

  if (
    state.targetHouseId !== null &&
    surfaceDistance(
      playerPosition,
      layout.houses[state.targetHouseId].position,
    ) <= INTERACTION_RADIUS
  ) {
    const distance = state.pickupDistance ?? 0;
    const timeTaken =
      state.pickupElapsed === null
        ? 0
        : Math.max(0, state.elapsed - state.pickupElapsed);
    const bonus = speedBonus(distance, timeTaken);
    const points = BASE_DELIVERY_POINTS + bonus;
    state.score += points;
    state.deliveries += 1;
    state.lastBonus = bonus;
    state.lastDeliveryPoints = points;
    state.lastHouseId = state.targetHouseId;
    state.carrying = false;
    state.targetHouseId = null;
    state.pickupElapsed = null;
    state.pickupDistance = null;
    return { kind: "delivery", bonus, points };
  }
  return { kind: "none" };
}

export interface Objective {
  kind: ObjectiveKind;
  houseId: number | null;
  position: THREE.Vector3;
}

/** Current objective: the post office when empty-handed, else target house. */
export function getObjective(state: RoundState, layout: Layout): Objective {
  if (state.carrying && state.targetHouseId !== null) {
    return {
      kind: "house",
      houseId: state.targetHouseId,
      position: layout.houses[state.targetHouseId].position,
    };
  }
  return { kind: "post-office", houseId: null, position: layout.postOffice.position };
}

const _fromDir = new THREE.Vector3();
const _toDir = new THREE.Vector3();
const _tangent = new THREE.Vector3();

/** Any unit tangent at `normal` (for degenerate/antipodal cases). */
function anyTangent(normal: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const helper =
    Math.abs(normal.y) < 0.9
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(1, 0, 0);
  return out.crossVectors(normal, helper).normalize();
}

/**
 * Shortest-way tangent direction along the surface from `fromPosition`
 * toward `toPosition`. For coincident/antipodal points (where the
 * great-circle direction is undefined) falls back to `fallbackTangent`
 * projected onto the tangent plane, else any tangent direction.
 */
export function greatCircleDirection(
  fromPosition: THREE.Vector3,
  toPosition: THREE.Vector3,
  fallbackTangent?: THREE.Vector3,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  _fromDir.copy(fromPosition).normalize();
  _toDir.copy(toPosition).normalize();
  _tangent.copy(_toDir).addScaledVector(_fromDir, -_toDir.dot(_fromDir));
  if (_tangent.lengthSq() > 1e-10) return out.copy(_tangent).normalize();
  if (fallbackTangent) {
    out.copy(fallbackTangent).addScaledVector(_fromDir, -fallbackTangent.dot(_fromDir));
    if (out.lengthSq() > 1e-10) return out.normalize();
  }
  return anyTangent(_fromDir, out);
}

/**
 * HUD arrow rotation in degrees (CSS convention: 0 = ahead, positive =
 * clockwise/right, ±180 = behind), relative to the camera.
 * `cameraForward` is the world-space camera view direction.
 */
export function arrowAngleDeg(
  playerPosition: THREE.Vector3,
  targetPosition: THREE.Vector3,
  cameraForward: THREE.Vector3,
): number {
  const up = _fromDir.copy(playerPosition).normalize(); // reused buffer, read below copies
  const camTangent = new THREE.Vector3()
    .copy(cameraForward)
    .addScaledVector(up, -cameraForward.dot(up));
  if (camTangent.lengthSq() < 1e-10) anyTangent(up, camTangent);
  camTangent.normalize();
  // after anyTangent, `up` (== _fromDir) still holds the surface normal;
  // greatCircleDirection reuses its own buffers.
  const toTarget = greatCircleDirection(
    playerPosition,
    targetPosition,
    camTangent,
    new THREE.Vector3(),
  );
  const cross = new THREE.Vector3().crossVectors(camTangent, toTarget);
  const mathDeg = (Math.atan2(cross.dot(up), camTangent.dot(toTarget)) * 180) / Math.PI;
  let cssDeg = -mathDeg;
  if (cssDeg <= -180) cssDeg += 360;
  if (cssDeg > 180) cssDeg -= 360;
  return cssDeg;
}
