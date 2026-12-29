import * as THREE from "three";
import {
  PLANET_RADIUS,
  getForward,
  getHeight,
  type PlayerState,
} from "./logic";
import type { Layout } from "./rules";

/** Random source: returns a float in [0, 1). */
export type Rng = () => number;

/** Deterministic seeded RNG (mulberry32) so obstacle layouts are stable. */
export function createSeededRng(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const OBSTACLE_SEED = 12345;
export const TREE_COUNT = 24;
export const ROCK_COUNT = 16;
export const POND_COUNT = 9;

/** Player body radius used by circle colliders, in surface units. */
export const PLAYER_RADIUS = 0.45;
/** Minimum arc distance from an obstacle centre to any building/spawn. */
export const BUILDING_CLEARANCE = 4.5;
/** Extra surface gap guaranteed between any two obstacle colliders. */
export const MIN_CORRIDOR = 1.4;
/** Player height (above surface) needed to jump-clear a rock. */
export const ROCK_CLEAR_HEIGHT = 0.9;
/** Movement speed multiplier while grounded in a pond. */
export const POND_SPEED_FACTOR = 0.5;
/** Above this height the player is airborne (ponds do not slow them). */
export const GROUND_EPSILON = 0.05;

export type ObstacleKind = "tree" | "rock" | "pond";

export interface Obstacle {
  kind: ObstacleKind;
  /** Unit surface direction. */
  direction: THREE.Vector3;
  position: THREE.Vector3;
  /** Upright on the surface: local +Y aligned with the surface normal. */
  quaternion: THREE.Quaternion;
  /** Circle collider radius in surface (arc) units. */
  radius: number;
  scale: number;
}

export function makeObstacle(
  kind: ObstacleKind,
  direction: THREE.Vector3,
  radius: number,
  scale: number,
): Obstacle {
  const dir = direction.clone().normalize();
  return {
    kind,
    direction: dir,
    position: dir.clone().multiplyScalar(PLANET_RADIUS),
    quaternion: new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir,
    ),
    radius,
    scale,
  };
}

/** Shortest arc distance between two unit directions. */
export function arcDistance(a: THREE.Vector3, b: THREE.Vector3): number {
  return Math.acos(THREE.MathUtils.clamp(a.dot(b), -1, 1)) * PLANET_RADIUS;
}

interface KindSpec {
  kind: ObstacleKind;
  count: number;
  makeRadiusScale: (rng: Rng) => { radius: number; scale: number };
}

const SPECS: KindSpec[] = [
  {
    kind: "tree",
    count: TREE_COUNT,
    makeRadiusScale: (rng) => {
      const scale = 0.85 + rng() * 0.5;
      return { radius: 0.7 * scale + 0.15, scale };
    },
  },
  {
    kind: "rock",
    count: ROCK_COUNT,
    makeRadiusScale: (rng) => {
      const scale = 0.8 + rng() * 0.5;
      return { radius: 1.05 * scale, scale };
    },
  },
  {
    kind: "pond",
    count: POND_COUNT,
    makeRadiusScale: (rng) => {
      const radius = 2.6 + rng() * 0.8;
      return { radius, scale: radius };
    },
  },
];

function randomDirection(rng: Rng, out: THREE.Vector3): THREE.Vector3 {
  const y = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  return out.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
}

/**
 * Seeded obstacle placement. Every accepted obstacle keeps its centre at
 * least BUILDING_CLEARANCE from the post office/houses (ponds additionally
 * keep their whole disc clear), and every pair of obstacles keeps a clear
 * corridor of MIN_CORRIDOR between colliders — so buildings always have
 * open approach space and no chain of obstacles can seal off a house.
 */
export function createObstacles(layout: Layout, seed: number = OBSTACLE_SEED): Obstacle[] {
  const rng = createSeededRng(seed);
  const sites = [layout.postOffice, ...layout.houses];
  const accepted: Obstacle[] = [];
  const candidate = new THREE.Vector3();

  for (const spec of SPECS) {
    let placed = 0;
    let attempts = 0;
    while (placed < spec.count && attempts++ < 4000) {
      randomDirection(rng, candidate);
      const { radius, scale } = spec.makeRadiusScale(rng);
      const buildingMin =
        BUILDING_CLEARANCE + (spec.kind === "pond" ? radius : 0);
      let ok = true;
      for (const site of sites) {
        if (arcDistance(candidate, site.direction) < buildingMin) {
          ok = false;
          break;
        }
      }
      if (ok) {
        for (const other of accepted) {
          if (
            arcDistance(candidate, other.direction) <
            radius + other.radius + MIN_CORRIDOR
          ) {
            ok = false;
            break;
          }
        }
      }
      if (!ok) continue;
      accepted.push(makeObstacle(spec.kind, candidate, radius, scale));
      placed++;
    }
  }
  return accepted;
}

/** True when a grounded player at this position is inside a pond disc. */
export function isInPond(
  obstacles: Obstacle[],
  position: THREE.Vector3,
  height: number,
): boolean {
  if (height > GROUND_EPSILON) return false;
  const dir = position.clone().normalize();
  return obstacles.some(
    (o) => o.kind === "pond" && arcDistance(dir, o.direction) < o.radius,
  );
}

/** Movement speed multiplier at a position: ponds halve grounded speed. */
export function speedFactorAt(
  obstacles: Obstacle[],
  position: THREE.Vector3,
  height: number,
): number {
  return isInPond(obstacles, position, height) ? POND_SPEED_FACTOR : 1;
}

const _playerDir = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _targetDir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _currentUp = new THREE.Vector3();

/**
 * Push the player out of solid tree/rock circle colliders on the sphere.
 * Only the into-obstacle component is removed (position is clamped to the
 * collider boundary along the surface), so tangential motion continues
 * and the player slides around obstacles instead of sticking.
 * Trees always block (even airborne); rocks block only below
 * ROCK_CLEAR_HEIGHT, so a jump clears them. Mutates `state`.
 */
export function resolveCollisions(state: PlayerState, obstacles: Obstacle[]): void {
  for (let pass = 0; pass < 2; pass++) {
    for (const obs of obstacles) {
      if (obs.kind === "pond") continue;
      const height = getHeight(state);
      if (obs.kind === "rock" && height >= ROCK_CLEAR_HEIGHT) continue;

      _playerDir.copy(state.position).normalize();
      const dot = THREE.MathUtils.clamp(_playerDir.dot(obs.direction), -1, 1);
      const dist = Math.acos(dot) * PLANET_RADIUS;
      const minDist = obs.radius + PLAYER_RADIUS;
      if (dist >= minDist) continue;

      // Tangent direction from the obstacle centre toward the player.
      _tangent.copy(_playerDir).addScaledVector(obs.direction, -dot);
      if (_tangent.lengthSq() < 1e-10) {
        // Player is (near) the centre: fall back to facing direction.
        getForward(state, _tangent);
      } else {
        _tangent.normalize();
      }
      _axis.crossVectors(obs.direction, _tangent);
      if (_axis.lengthSq() < 1e-12) continue;
      _axis.normalize();
      _q.setFromAxisAngle(_axis, minDist / PLANET_RADIUS);
      _targetDir.copy(obs.direction).applyQuaternion(_q);
      state.position.copy(_targetDir).multiplyScalar(PLANET_RADIUS + height);

      // Re-align local +Y with the new surface normal (stay upright).
      _currentUp.set(0, 1, 0).applyQuaternion(state.quaternion);
      if (_currentUp.dot(_targetDir) < 0.999999) {
        _q.setFromUnitVectors(_currentUp, _targetDir);
        state.quaternion.premultiply(_q);
      }
    }
  }
}
