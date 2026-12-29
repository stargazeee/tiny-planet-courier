import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  FIXED_STEP,
  PLANET_RADIUS,
  createInitialState,
  desiredCameraPosition,
  getHeight,
  stepPlayer,
  type PlayerInput,
  type PlayerState,
} from "./logic";
import { createLayout, surfaceDistance } from "./rules";
import {
  BUILDING_CLEARANCE,
  MIN_CORRIDOR,
  PLAYER_RADIUS,
  POND_COUNT,
  POND_SPEED_FACTOR,
  ROCK_COUNT,
  ROCK_CLEAR_HEIGHT,
  TREE_COUNT,
  arcDistance,
  createObstacles,
  makeObstacle,
  resolveCollisions,
  speedFactorAt,
  type Obstacle,
} from "./obstacles";

const idle: PlayerInput = { forward: 0, turn: 0, sprint: false, jump: false };

function runSteps(
  state: PlayerState,
  obstacles: Obstacle[],
  input: PlayerInput,
  seconds: number,
  speedFactor?: (s: PlayerState) => number,
) {
  const steps = Math.round(seconds / FIXED_STEP);
  for (let i = 0; i < steps; i++) {
    stepPlayer(
      state,
      speedFactor ? { ...input, speedFactor: speedFactor(state) } : input,
      FIXED_STEP,
    );
    resolveCollisions(state, obstacles);
  }
}

/** Surface point at `angleRad` from the north pole toward `tangentDir`. */
function tiltedPoint(angleRad: number, tangentDir: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3(0, 1, 0)
    .multiplyScalar(Math.cos(angleRad))
    .addScaledVector(tangentDir, Math.sin(angleRad))
    .normalize()
    .multiplyScalar(PLANET_RADIUS);
}

const layout = createLayout();

describe("placement across many seeds", () => {
  it("has exact counts, is deterministic per seed, and differs across seeds", () => {
    const a = createObstacles(layout, 777);
    const b = createObstacles(layout, 777);
    const c = createObstacles(layout, 778);
    expect(a.filter((o) => o.kind === "tree")).toHaveLength(TREE_COUNT);
    expect(a.filter((o) => o.kind === "rock")).toHaveLength(ROCK_COUNT);
    expect(a.filter((o) => o.kind === "pond")).toHaveLength(POND_COUNT);
    expect(a.map((o) => o.direction.toArray())).toEqual(b.map((o) => o.direction.toArray()));
    expect(a.map((o) => o.direction.toArray())).not.toEqual(c.map((o) => o.direction.toArray()));
  });

  it("keeps clear of buildings/spawn and leaves corridors between obstacles (200 seeds)", () => {
    const sites = [layout.postOffice, ...layout.houses];
    for (let seed = 0; seed < 200; seed++) {
      const obstacles = createObstacles(layout, seed);
      expect(obstacles).toHaveLength(TREE_COUNT + ROCK_COUNT + POND_COUNT);
      for (const o of obstacles) {
        expect(o.direction.length()).toBeCloseTo(1, 9);
        for (const site of sites) {
          const d = surfaceDistance(o.position, site.position);
          // Centre clearance; ponds additionally keep the disc itself clear.
          expect(d).toBeGreaterThanOrEqual(BUILDING_CLEARANCE - 1e-9);
          if (o.kind === "pond") expect(d).toBeGreaterThanOrEqual(BUILDING_CLEARANCE + o.radius - 1e-9);
        }
      }
      for (let i = 0; i < obstacles.length; i++) {
        for (let j = i + 1; j < obstacles.length; j++) {
          const d = arcDistance(obstacles[i].direction, obstacles[j].direction);
          expect(d).toBeGreaterThanOrEqual(
            obstacles[i].radius + obstacles[j].radius + MIN_CORRIDOR - 1e-9,
          );
        }
      }
    }
  });

  it("every house stays reachable from the post office (sampled-graph BFS, 30 seeds)", () => {
    // Sample nodes on a Fibonacci sphere once; reuse neighbour lists per seed.
    const N = 400;
    const nodes: THREE.Vector3[] = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - ((i + 0.5) * 2) / N;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const phi = i * golden;
      nodes.push(new THREE.Vector3(Math.cos(phi) * r, y, Math.sin(phi) * r));
    }
    const neighbours: number[][] = nodes.map(() => []);
    for (let i = 0; i < N; i++) {
      for (let j = i + 1; j < N; j++) {
        if (nodes[i].angleTo(nodes[j]) < 0.5) {
          neighbours[i].push(j);
          neighbours[j].push(i);
        }
      }
    }
    const nearest = (target: THREE.Vector3) => {
      let best = 0;
      let bestDot = -Infinity;
      nodes.forEach((n, i) => {
        const d = n.dot(target);
        if (d > bestDot) { bestDot = d; best = i; }
      });
      return best;
    };
    const startNode = nearest(layout.postOffice.direction);
    const houseNodes = layout.houses.map((h) => nearest(h.direction));

    for (let seed = 0; seed < 30; seed++) {
      const obstacles = createObstacles(layout, seed);
      const trees = obstacles.filter((o) => o.kind === "tree");
      // Passable: outside tree colliders (rocks are jumpable, ponds passable).
      const passable = nodes.map(
        (n) => !trees.some((t) => arcDistance(n, t.direction) < t.radius + PLAYER_RADIUS),
      );
      // BFS from post office (its clear disc guarantees a passable start area).
      const seen = new Set<number>([startNode]);
      const queue = [startNode];
      while (queue.length) {
        const cur = queue.pop()!;
        for (const nb of neighbours[cur]) {
          if (!seen.has(nb) && passable[nb]) {
            seen.add(nb);
            queue.push(nb);
          }
        }
      }
      for (const hn of houseNodes) {
        // Reachable if the house node or a sampled neighbour of it is reached.
        const reached =
          seen.has(hn) || neighbours[hn].some((nb) => seen.has(nb));
        expect(reached).toBe(true);
      }
    }
  });
});

describe("collision and sliding", () => {
  it("grounded player is stopped at a tree boundary, not through its centre", () => {
    const treeDir = tiltedPoint(0.3, new THREE.Vector3(0, 0, -1));
    const tree = makeObstacle("tree", treeDir.clone().normalize(), 0.85, 1);
    const s = createInitialState(); // north pole, facing -Z toward the tree
    runSteps(s, [tree], { ...idle, forward: 1 }, 2);
    const d = surfaceDistance(s.position, tree.position);
    expect(d).toBeCloseTo(tree.radius + PLAYER_RADIUS, 1);
    expect(getHeight(s)).toBeCloseTo(0, 6);
  });

  it("grounded player is stopped at a rock boundary too", () => {
    const rockDir = tiltedPoint(0.3, new THREE.Vector3(0, 1, 0).set(0, 0, -1));
    const rock = makeObstacle("rock", rockDir.clone().normalize(), 1.2, 1);
    const s = createInitialState();
    runSteps(s, [rock], { ...idle, forward: 1 }, 2);
    expect(surfaceDistance(s.position, rock.position)).toBeCloseTo(rock.radius + PLAYER_RADIUS, 1);
  });

  it("sliding: a diagonal approach keeps moving sideways instead of sticking", () => {
    // Tree slightly left of straight ahead; player runs forward and grazes it
    // (perpendicular distance ~0.65 units < collider radius 1.3, so it hits
    // the disc at a glancing angle with most velocity tangential).
    const tangent = new THREE.Vector3(-Math.sin(0.13), 0, -Math.cos(0.13));
    const treeDir = tiltedPoint(0.25, tangent);
    const tree = makeObstacle("tree", treeDir.clone().normalize(), 0.85, 1);
    const s = createInitialState();
    runSteps(s, [tree], { ...idle, forward: 1 }, 2.5);
    // Not stuck at the entry point: the tree is left of the path, so the player
    // slides around its right side (x > 0)...
    expect(s.position.x).toBeGreaterThan(0.3);
    // ...and progresses past the tree centre plane (forward -Z component
    // beyond the centre's own offset from the pole).
    const forwardComponent = s.position
      .clone()
      .normalize()
      .dot(new THREE.Vector3(0, 0, -1));
    expect(forwardComponent).toBeGreaterThan(Math.sin(0.25));
  });

  it("resolveCollisions pushes a player inside a disc out to the boundary, still upright", () => {
    const dir = tiltedPoint(0.1, new THREE.Vector3(0, 0, -1));
    const tree = makeObstacle("tree", dir.clone().normalize(), 0.85, 1);
    const s = createInitialState();
    s.position.copy(tree.position); // dead centre (degenerate case)
    resolveCollisions(s, [tree]);
    const d = surfaceDistance(s.position, tree.position);
    expect(d).toBeCloseTo(tree.radius + PLAYER_RADIUS, 6);
    expect(Number.isFinite(s.position.x + s.position.y + s.position.z)).toBe(true);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(s.quaternion);
    expect(up.dot(s.position.clone().normalize())).toBeCloseTo(1, 4);
  });

  it("airborne player still collides with trees but clears rocks", () => {
    const treeDir = tiltedPoint(0.2, new THREE.Vector3(0, 0, -1));
    const tree = makeObstacle("tree", treeDir.clone().normalize(), 0.85, 1);
    const s = createInitialState();
    s.position.copy(tree.position).multiplyScalar((PLANET_RADIUS + 1.3) / PLANET_RADIUS);
    resolveCollisions(s, [tree]);
    expect(getHeight(s)).toBeCloseTo(1.3, 6); // height preserved
    expect(surfaceDistance(s.position, tree.position)).toBeCloseTo(
      tree.radius + PLAYER_RADIUS,
      1,
    );

    const rockDir = tiltedPoint(0.2, new THREE.Vector3(0, 0, -1));
    const rock = makeObstacle("rock", rockDir.clone().normalize(), 1.2, 1);
    const s2 = createInitialState();
    s2.position.copy(rock.position).multiplyScalar((PLANET_RADIUS + 1.3) / PLANET_RADIUS);
    resolveCollisions(s2, [rock]);
    // Untouched: still at the rock centre, above clear height.
    expect(surfaceDistance(s2.position, rock.position)).toBeCloseTo(0, 6);
  });
});

describe("pond slowdown", () => {
  const pond = makeObstacle("pond", new THREE.Vector3(0, 1, 0), 3, 3);

  it("grounded in a pond halves speed; outside / airborne it does not", () => {
    const s = createInitialState(); // at the pond centre (north pole)
    expect(speedFactorAt([pond], s.position, 0)).toBe(POND_SPEED_FACTOR);
    expect(speedFactorAt([pond], s.position, 1)).toBe(1); // airborne over pond
    const outside = tiltedPoint(0.4, new THREE.Vector3(0, 0, -1)); // 8 units away
    expect(speedFactorAt([pond], outside, 0)).toBe(1);
  });

  it("walking in a pond for 1 s covers half the dry distance", () => {
    const s = createInitialState();
    const start = s.position.clone();
    runSteps(s, [pond], { ...idle, forward: 1 }, 1, (state) =>
      speedFactorAt([pond], state.position, getHeight(state)),
    );
    expect(start.angleTo(s.position) * PLANET_RADIUS).toBeCloseTo(3, 0); // 6 * 0.5
  });
});

describe("jumping", () => {
  it("a running jump clears a rock that blocks a grounded player", () => {
    const rockDir = tiltedPoint(0.3, new THREE.Vector3(0, 0, -1)); // 6 units ahead
    const rock = makeObstacle("rock", rockDir.clone().normalize(), 1.2, 1);

    // Grounded: blocked at the boundary forever (2 s of trying).
    const grounded = createInitialState();
    runSteps(grounded, [rock], { ...idle, forward: 1, sprint: true }, 2);
    expect(surfaceDistance(grounded.position, rock.position)).toBeCloseTo(
      rock.radius + PLAYER_RADIUS,
      1,
    );

    // Jump shortly before the rock: crosses its centre while high enough.
    const jumper = createInitialState();
    const start = jumper.position.clone();
    let crossed = false;
    let minHeightOverRock = Infinity;
    let jumped = false;
    for (let i = 0; i < 60 * 3; i++) {
      const distToRock = surfaceDistance(jumper.position, rock.position);
      const wantJump = !jumped && distToRock < 3.2;
      stepPlayer(jumper, { ...idle, forward: 1, sprint: true, jump: wantJump }, FIXED_STEP);
      if (wantJump) jumped = true;
      resolveCollisions(jumper, [rock]);
      if (distToRock < rock.radius) {
        minHeightOverRock = Math.min(minHeightOverRock, getHeight(jumper));
      }
      if (start.angleTo(jumper.position) > 0.3 + 0.15) crossed = true;
    }
    expect(jumped).toBe(true);
    expect(crossed).toBe(true);
    expect(minHeightOverRock).toBeGreaterThanOrEqual(ROCK_CLEAR_HEIGHT);
  });

  it("no double jump: pressing jump mid-air does not reset upward velocity", () => {
    const s = createInitialState();
    stepPlayer(s, { ...idle, jump: true }, FIXED_STEP);
    const v1 = s.radialVelocity;
    stepPlayer(s, { ...idle, jump: true }, FIXED_STEP);
    expect(s.radialVelocity).toBeLessThan(v1); // gravity only, no second jump boost
    expect(s.grounded).toBe(false);
  });

  it("camera does not bob with jump height (desired camera is height-invariant)", () => {
    const grounded = createInitialState();
    const airborne = createInitialState();
    airborne.position.multiplyScalar((PLANET_RADIUS + 1.4) / PLANET_RADIUS);
    airborne.grounded = false;
    expect(desiredCameraPosition(airborne).distanceTo(desiredCameraPosition(grounded))).toBeCloseTo(0, 9);
  });
});
