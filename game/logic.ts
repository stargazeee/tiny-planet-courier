import * as THREE from "three";

/** Planet radius in world units. */
export const PLANET_RADIUS = 20;
/** Fixed physics timestep (seconds). Movement only advances in these steps. */
export const FIXED_STEP = 1 / 60;
export const WALK_SPEED = 6;
export const SPRINT_SPEED = 10;
export const TURN_SPEED = 2.4; // rad/s
export const GRAVITY = -22; // toward planet centre, units/s^2
export const JUMP_VELOCITY = 8;

export interface PlayerInput {
  /** -1 (back) .. 1 (forward) */
  forward: number;
  /** -1 (right) .. 1 (left) */
  turn: number;
  sprint: boolean;
  /** Edge-triggered: true only on the step the jump key was pressed. */
  jump: boolean;
  /** Optional speed multiplier (e.g. 0.5 in a pond). Default 1. */
  speedFactor?: number;
}

export interface PlayerState {
  /** World position. |position| - PLANET_RADIUS = height above surface. */
  position: THREE.Vector3;
  /** Orientation. Local +Y is "up" (away from planet centre), -Z is forward. */
  quaternion: THREE.Quaternion;
  /** Radial velocity (positive = away from centre). */
  radialVelocity: number;
  grounded: boolean;
}

export function createInitialState(): PlayerState {
  return {
    // North pole spawn: up is +Y, identity quaternion is already upright.
    position: new THREE.Vector3(0, PLANET_RADIUS, 0),
    quaternion: new THREE.Quaternion(),
    radialVelocity: 0,
    grounded: true,
  };
}

const _up = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _currentUp = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** Unit vector from planet centre (origin) to a surface point. */
export function surfaceNormal(position: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
  return out.copy(position).normalize();
}

/** Horizontal (tangent) forward direction of the player, unit length. */
export function getForward(state: PlayerState, out = new THREE.Vector3()): THREE.Vector3 {
  _up.copy(state.position).normalize();
  out.set(0, 0, -1).applyQuaternion(state.quaternion);
  // Remove any radial component so forward stays tangent to the sphere.
  out.addScaledVector(_up, -out.dot(_up));
  if (out.lengthSq() < 1e-8) out.set(0, 0, -1);
  return out.normalize();
}

/** Height of the player above the surface. */
export function getHeight(state: PlayerState): number {
  return state.position.length() - PLANET_RADIUS;
}

/**
 * Advance the player by one fixed timestep using great-circle movement
 * on the sphere (no latitude/longitude, so no pole singularities).
 * Mutates `state`.
 */
export function stepPlayer(state: PlayerState, input: PlayerInput, dt: number): void {
  const up = _up.copy(state.position).normalize();

  // 1) Turn in place around the local surface normal.
  if (input.turn !== 0) {
    _q.setFromAxisAngle(up, input.turn * TURN_SPEED * dt);
    state.quaternion.premultiply(_q);
  }

  // 2) Move along the sphere: rotate the position around the axis
  //    perpendicular to up x moveDir by distance / radius.
  const speed = (input.sprint ? SPRINT_SPEED : WALK_SPEED) * (input.speedFactor ?? 1);
  const distance = input.forward * speed * dt;
  if (distance !== 0) {
    const oldUp = up.clone();
    getForward(state, _forward);
    _moveDir.copy(_forward).multiplyScalar(Math.sign(distance));
    _axis.crossVectors(oldUp, _moveDir);
    if (_axis.lengthSq() > 1e-10) {
      _axis.normalize();
      _q.setFromAxisAngle(_axis, Math.abs(distance) / PLANET_RADIUS);
      state.position.applyQuaternion(_q);
      // Re-align orientation so local +Y matches the new surface normal.
      const newUp = surfaceNormal(state.position, new THREE.Vector3());
      _q.setFromUnitVectors(oldUp, newUp);
      state.quaternion.premultiply(_q);
    }
  }

  // 3) Jump + gravity along the radial direction.
  if (state.grounded && input.jump) {
    state.radialVelocity = JUMP_VELOCITY;
    state.grounded = false;
  }
  if (!state.grounded) {
    state.radialVelocity += GRAVITY * dt;
    const height = Math.max(0, getHeight(state) + state.radialVelocity * dt);
    _dir.copy(state.position).normalize();
    state.position.copy(_dir).multiplyScalar(PLANET_RADIUS + height);
    if (height === 0) {
      state.radialVelocity = 0;
      state.grounded = true;
    }
  }

  // 4) Final upright correction: force local +Y onto the surface normal.
  //    This keeps the player upright everywhere, including the "bottom".
  const finalUp = surfaceNormal(state.position, new THREE.Vector3());
  _currentUp.set(0, 1, 0).applyQuaternion(state.quaternion);
  if (_currentUp.dot(finalUp) < 0.999999) {
    _q.setFromUnitVectors(_currentUp, finalUp);
    state.quaternion.premultiply(_q);
  }
}

/** Exponential smoothing factor for frame-rate independent damping. */
export function dampFactor(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * dt);
}

/**
 * Desired camera position for a third-person follow camera:
 * behind and above the player relative to the surface normal.
 * Anchored on the player's surface point (jump height ignored), so the
 * camera does not bob or shake while jumping.
 * Pure function — rendering code applies smoothing on top of this.
 */
export function desiredCameraPosition(
  state: PlayerState,
  out = new THREE.Vector3(),
  distance = 11,
  height = 4.5,
): THREE.Vector3 {
  const up = surfaceNormal(state.position, new THREE.Vector3());
  const forward = getForward(state, new THREE.Vector3());
  out
    .copy(up)
    .multiplyScalar(PLANET_RADIUS)
    .addScaledVector(forward, -distance)
    .addScaledVector(up, height);
  return out;
}

/** Point the camera at (surface point + a little up). Pure helper. */
export function cameraLookTarget(state: PlayerState, out = new THREE.Vector3()): THREE.Vector3 {
  const up = surfaceNormal(state.position, new THREE.Vector3());
  out.copy(up).multiplyScalar(PLANET_RADIUS).addScaledVector(up, 1.6);
  return out;
}
