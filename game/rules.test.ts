import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { FIXED_STEP, PLANET_RADIUS } from "./logic";
import {
  HOUSE_COUNT,
  INTERACTION_RADIUS,
  ROUND_SECONDS,
  arrowAngleDeg,
  createLayout,
  createRoundState,
  getObjective,
  pickTargetHouse,
  resetRoundState,
  speedBonus,
  spawnPlayerState,
  surfaceDistance,
  tickRound,
  updateGame,
  type Rng,
  type RoundState,
} from "./rules";
import { useGameStore } from "./store";

const layout = createLayout();

function playingState(): RoundState {
  const s = createRoundState();
  s.phase = "playing";
  return s;
}

/** Deterministic RNG for repeatability in tests. */
function mulberry32(seed: number): Rng {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("layout", () => {
  it("places 1 post office and 8 houses on the surface", () => {
    expect(layout.houses).toHaveLength(HOUSE_COUNT);
    const sites = [layout.postOffice, ...layout.houses];
    for (const site of sites) {
      expect(site.direction.length()).toBeCloseTo(1, 9);
      expect(site.position.length()).toBeCloseTo(PLANET_RADIUS, 9);
      // Upright: local +Y aligned with surface normal.
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(site.quaternion);
      expect(up.dot(site.direction)).toBeCloseTo(1, 9);
    }
  });

  it("spaces sites evenly (min pairwise angle is large)", () => {
    const sites = [layout.postOffice, ...layout.houses];
    let min = Infinity;
    for (let i = 0; i < sites.length; i++) {
      for (let j = i + 1; j < sites.length; j++) {
        min = Math.min(min, sites[i].direction.angleTo(sites[j].direction));
      }
    }
    expect(min).toBeGreaterThan(0.8); // > ~46 degrees apart
  });

  it("spawn is at the post office, upright and grounded", () => {
    const s = spawnPlayerState(layout);
    expect(s.position.distanceTo(layout.postOffice.position)).toBeCloseTo(0, 9);
    expect(s.grounded).toBe(true);
  });
});

describe("target selection", () => {
  it("maps RNG rolls onto candidates excluding the last house", () => {
    // Last = 3, candidates [0,1,2,4,5,6,7]
    expect(pickTargetHouse(() => 0, 3)).toBe(0);
    expect(pickTargetHouse(() => 0.5, 3)).toBe(4); // floor(3.5)=3 -> candidates[3]
    expect(pickTargetHouse(() => 0.999, 3)).toBe(7);
    expect(pickTargetHouse(() => 0, null)).toBe(0);
    expect(pickTargetHouse(() => 0.999, null)).toBe(7);
  });

  it("never picks the same house twice in a row", () => {
    const rng = mulberry32(42);
    let last: number | null = null;
    for (let i = 0; i < 1000; i++) {
      const next = pickTargetHouse(rng, last);
      expect(next).not.toBe(last);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThan(HOUSE_COUNT);
      last = next;
    }
  });
});

describe("pickup", () => {
  it("walking into the post office gives a parcel and a target", () => {
    const s = playingState();
    const ev = updateGame(s, layout, layout.postOffice.position, FIXED_STEP, () => 0);
    expect(ev.kind).toBe("pickup");
    expect(s.carrying).toBe(true);
    expect(s.targetHouseId).toBe(0);
    expect(s.pickupElapsed).toBe(s.elapsed);
    expect(s.pickupDistance).toBeGreaterThan(0);
    expect(s.pickupDistance).toBeCloseTo(
      surfaceDistance(layout.postOffice.position, layout.houses[0].position),
      9,
    );
  });

  it("does not pick up outside the radius or without playing", () => {
    const s = playingState();
    const far = layout.houses[0].position;
    expect(updateGame(s, layout, far, FIXED_STEP, () => 0).kind).toBe("none");
    expect(s.carrying).toBe(false);

    const idle = createRoundState(); // phase "start"
    expect(
      updateGame(idle, layout, layout.postOffice.position, FIXED_STEP, () => 0).kind,
    ).toBe("none");
    expect(idle.carrying).toBe(false);
  });

  it("does not re-pickup while already carrying", () => {
    const s = playingState();
    updateGame(s, layout, layout.postOffice.position, FIXED_STEP, () => 0);
    const target = s.targetHouseId;
    const ev = updateGame(s, layout, layout.postOffice.position, FIXED_STEP, () => 0.9);
    expect(ev.kind).toBe("none");
    expect(s.targetHouseId).toBe(target);
  });
});

describe("delivery and scoring", () => {
  it("delivering to the target scores 100 plus the speed bonus", () => {
    const s = playingState();
    updateGame(s, layout, layout.postOffice.position, 0, () => 0);
    // Force a known fast delivery: 60 units in 6 s = sprint pace = +50.
    s.pickupDistance = 60;
    s.pickupElapsed = s.elapsed;
    s.elapsed += 6;
    const ev = updateGame(s, layout, layout.houses[0].position, 0, () => 0);
    expect(ev.kind).toBe("delivery");
    expect(ev.bonus).toBe(50);
    expect(ev.points).toBe(150);
    expect(s.score).toBe(150);
    expect(s.deliveries).toBe(1);
    expect(s.carrying).toBe(false);
    expect(s.targetHouseId).toBeNull();
    expect(s.lastHouseId).toBe(0);
    expect(s.lastBonus).toBe(50);
  });

  it("a slow (walking-pace) delivery earns no bonus", () => {
    const s = playingState();
    updateGame(s, layout, layout.postOffice.position, 0, () => 0.2);
    const target = s.targetHouseId!;
    s.pickupDistance = 60;
    s.pickupElapsed = s.elapsed;
    s.elapsed += 10; // 6 units/s = walk speed
    const ev = updateGame(s, layout, layout.houses[target].position, 0, () => 0);
    expect(ev).toMatchObject({ kind: "delivery", bonus: 0, points: 100 });
    expect(s.score).toBe(100);
  });

  it("does not deliver at the wrong house", () => {
    const s = playingState();
    updateGame(s, layout, layout.postOffice.position, 0, () => 0);
    const wrong = (s.targetHouseId! + 1) % HOUSE_COUNT;
    const ev = updateGame(s, layout, layout.houses[wrong].position, FIXED_STEP, () => 0);
    expect(ev.kind).toBe("none");
    expect(s.carrying).toBe(true);
    expect(s.deliveries).toBe(0);
    expect(s.score).toBe(0);
  });

  it("next pickup never targets the just-delivered house", () => {
    const rng = mulberry32(7);
    const s = playingState();
    for (let round = 0; round < 20; round++) {
      updateGame(s, layout, layout.postOffice.position, FIXED_STEP, rng);
      const t = s.targetHouseId!;
      expect(t).not.toBe(s.lastHouseId);
      updateGame(s, layout, layout.houses[t].position, FIXED_STEP, rng);
      expect(s.lastHouseId).toBe(t);
    }
    expect(s.deliveries).toBe(20);
  });

  it("speedBonus is 50 at sprint pace, 0 at walk pace, clamped outside", () => {
    expect(speedBonus(60, 6)).toBe(50); // 10 u/s
    expect(speedBonus(60, 10)).toBe(0); // 6 u/s
    expect(speedBonus(48, 6)).toBe(25); // 8 u/s, halfway
    expect(speedBonus(60, 12)).toBe(0); // below walk pace
    expect(speedBonus(120, 10)).toBe(50); // above sprint pace
  });
});

describe("objective", () => {
  it("is the post office when empty-handed, the house when carrying", () => {
    const s = playingState();
    expect(getObjective(s, layout)).toMatchObject({ kind: "post-office", houseId: null });
    updateGame(s, layout, layout.postOffice.position, FIXED_STEP, () => 0.3);
    const obj = getObjective(s, layout);
    expect(obj.kind).toBe("house");
    expect(obj.houseId).toBe(s.targetHouseId);
    expect(obj.position.distanceTo(layout.houses[s.targetHouseId!].position)).toBe(0);
  });
});

describe("surface distance", () => {
  it("antipodal points are half the circumference apart", () => {
    const d = surfaceDistance(
      new THREE.Vector3(0, PLANET_RADIUS, 0),
      new THREE.Vector3(0, -PLANET_RADIUS, 0),
    );
    expect(d).toBeCloseTo(Math.PI * PLANET_RADIUS, 9);
    expect(INTERACTION_RADIUS).toBeGreaterThan(0);
  });
});

describe("arrow direction", () => {
  const player = new THREE.Vector3(0, PLANET_RADIUS, 0); // north pole, up +Y
  const camFwd = new THREE.Vector3(0, 0, -1); // facing -Z
  const tilted = (x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z).normalize().multiplyScalar(PLANET_RADIUS);
  const t = 0.6;

  it("target straight ahead gives 0 degrees", () => {
    const target = tilted(0, Math.cos(t), -Math.sin(t));
    expect(arrowAngleDeg(player, target, camFwd)).toBeCloseTo(0, 6);
  });

  it("target to the right gives +90, to the left -90 (CSS clockwise)", () => {
    expect(arrowAngleDeg(player, tilted(Math.sin(t), Math.cos(t), 0), camFwd)).toBeCloseTo(90, 6);
    expect(arrowAngleDeg(player, tilted(-Math.sin(t), Math.cos(t), 0), camFwd)).toBeCloseTo(-90, 6);
  });

  it("target behind gives 180 degrees", () => {
    const angle = arrowAngleDeg(player, tilted(0, Math.cos(t), Math.sin(t)), camFwd);
    expect(Math.abs(angle)).toBeCloseTo(180, 6);
  });

  it("target on the opposite side of the planet stays finite and ahead", () => {
    const antipode = new THREE.Vector3(0, -PLANET_RADIUS, 0);
    const angle = arrowAngleDeg(player, antipode, camFwd);
    expect(Number.isFinite(angle)).toBe(true);
    // Degenerate great-circle direction falls back to camera forward.
    expect(angle).toBeCloseTo(0, 6);
  });

  it("works at the antipode (bottom of the planet) too", () => {
    const bottom = new THREE.Vector3(0, -PLANET_RADIUS, 0); // up is -Y
    const fwd = new THREE.Vector3(0, 0, 1); // camera facing +Z tangent here
    const ahead = tilted(0, -Math.cos(t), Math.sin(t));
    expect(arrowAngleDeg(bottom, ahead, fwd)).toBeCloseTo(0, 6);
    const right = tilted(Math.sin(t), -Math.cos(t), 0);
    expect(arrowAngleDeg(bottom, right, fwd)).toBeCloseTo(90, 6);
  });
});

describe("timer", () => {
  it("counts down only while playing and finishes at zero", () => {
    const s = playingState();
    tickRound(s, 60);
    expect(s.timeLeft).toBeCloseTo(ROUND_SECONDS - 60, 9);
    expect(s.phase).toBe("playing");
    tickRound(s, ROUND_SECONDS);
    expect(s.timeLeft).toBe(0);
    expect(s.phase).toBe("finished");
    tickRound(s, 10); // never negative, stays finished
    expect(s.timeLeft).toBe(0);
    expect(s.elapsed).toBeLessThanOrEqual(ROUND_SECONDS + 60);
  });

  it("does not tick while paused, started-but-idle, or finished", () => {
    for (const phase of ["paused", "start", "finished"] as const) {
      const s = createRoundState();
      s.phase = phase;
      const before = s.timeLeft;
      tickRound(s, 30);
      expect(s.timeLeft).toBe(before);
      expect(s.elapsed).toBe(0);
    }
  });

  it("updateGame reports finish when the timer reaches zero", () => {
    const s = playingState();
    const ev = updateGame(s, layout, layout.postOffice.position, ROUND_SECONDS + 1, () => 0);
    expect(ev.kind).toBe("finish");
    expect(s.phase).toBe("finished");
    expect(s.carrying).toBe(false); // no pickup after time expires
  });
});

describe("reset", () => {
  it("resetRoundState restores initial values", () => {
    const s = playingState();
    updateGame(s, layout, layout.postOffice.position, FIXED_STEP, () => 0);
    s.score = 999;
    s.deliveries = 3;
    s.elapsed = 42;
    s.timeLeft = 5;
    resetRoundState(s);
    expect(s).toEqual(createRoundState());
  });

  it("store startNewRound resets score/timer/carrying and plays", () => {
    const store = useGameStore.getState();
    store.sync({ score: 500, deliveries: 4, timeLeft: 12, carrying: true, phase: "paused" });
    useGameStore.getState().startNewRound();
    const s = useGameStore.getState();
    expect(s).toMatchObject({
      phase: "playing",
      score: 0,
      deliveries: 0,
      timeLeft: ROUND_SECONDS,
      carrying: false,
      targetHouseId: null,
    });
  });

  it("store pause/resume only transition between playing and paused", () => {
    useGameStore.getState().startNewRound();
    useGameStore.getState().pauseGame();
    expect(useGameStore.getState().phase).toBe("paused");
    useGameStore.getState().pauseGame();
    expect(useGameStore.getState().phase).toBe("paused");
    useGameStore.getState().togglePause();
    expect(useGameStore.getState().phase).toBe("playing");
    useGameStore.getState().finishGame();
    useGameStore.getState().togglePause();
    expect(useGameStore.getState().phase).toBe("finished");
  });
});
