"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Stars } from "@react-three/drei";
import * as THREE from "three";
import {
  FIXED_STEP,
  PLANET_RADIUS,
  cameraLookTarget,
  dampFactor,
  desiredCameraPosition,
  getHeight,
  stepPlayer,
  surfaceNormal,
  type PlayerInput,
  type PlayerState,
} from "@/game/logic";
import {
  OBSTACLE_SEED,
  createObstacles,
  resolveCollisions,
  speedFactorAt,
  type Obstacle,
} from "@/game/obstacles";
import { mergeStickInput, type StickInput } from "@/game/touch";
import {
  arrowAngleDeg,
  createLayout,
  createRoundState,
  getObjective,
  spawnPlayerState,
  surfaceDistance,
  updateGame,
  type Layout,
  type Rng,
  type RoundState,
  type Site,
} from "@/game/rules";
import { useGameStore } from "@/game/store";
import Hud from "@/components/Hud";
import TouchControls from "@/components/TouchControls";

/** Instanced obstacle rendering, driven by the same data used for collision. */
function ObstaclesView({ obstacles }: { obstacles: Obstacle[] }) {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const canopies = useRef<THREE.InstancedMesh>(null);
  const rocks = useRef<THREE.InstancedMesh>(null);
  const ponds = useRef<THREE.InstancedMesh>(null);
  const trees = useMemo(() => obstacles.filter((o) => o.kind === "tree"), [obstacles]);
  const rockList = useMemo(() => obstacles.filter((o) => o.kind === "rock"), [obstacles]);
  const pondList = useMemo(() => obstacles.filter((o) => o.kind === "pond"), [obstacles]);

  useEffect(() => {
    const m = new THREE.Matrix4();
    const offset = new THREE.Matrix4();
    const base = new THREE.Matrix4();
    const setFrom = (
      mesh: THREE.InstancedMesh | null,
      list: Obstacle[],
      make: (o: Obstacle) => void,
    ) => {
      list.forEach((o, i) => {
        base.compose(o.position, o.quaternion, new THREE.Vector3(1, 1, 1));
        make(o);
        mesh?.setMatrixAt(i, m);
      });
      if (mesh) mesh.instanceMatrix.needsUpdate = true;
    };
    // Tree trunks (offset up 0.6 * scale)
    setFrom(trunks.current, trees, (o) => {
      offset.makeScale(o.scale, o.scale, o.scale).setPosition(0, 0.6 * o.scale, 0);
      m.multiplyMatrices(base, offset);
    });
    // Tree canopies (cone centre above the trunk)
    setFrom(canopies.current, trees, (o) => {
      offset.makeScale(o.scale, o.scale, o.scale).setPosition(0, 2.1 * o.scale, 0);
      m.multiplyMatrices(base, offset);
    });
    // Rocks (flattened dodecahedra, radius matches collider)
    setFrom(rocks.current, rockList, (o) => {
      const s = o.radius;
      offset.makeScale(s, s * 0.62, s).setPosition(0, s * 0.3, 0);
      m.multiplyMatrices(base, offset);
    });
    // Ponds (flat discs just above the surface)
    setFrom(ponds.current, pondList, (o) => {
      offset.makeScale(o.radius, 1, o.radius).setPosition(0, 0.04, 0);
      m.multiplyMatrices(base, offset);
    });
  }, [trees, rockList, pondList]);

  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, Math.max(trees.length, 1)]} castShadow>
        <cylinderGeometry args={[0.12, 0.18, 1.2, 6]} />
        <meshStandardMaterial color="#7a4a21" flatShading />
      </instancedMesh>
      <instancedMesh ref={canopies} args={[undefined, undefined, Math.max(trees.length, 1)]} castShadow>
        <coneGeometry args={[0.9, 2.2, 7]} />
        <meshStandardMaterial color="#2e7d32" flatShading />
      </instancedMesh>
      <instancedMesh ref={rocks} args={[undefined, undefined, Math.max(rockList.length, 1)]} castShadow receiveShadow>
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#8d8d99" flatShading roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={ponds} args={[undefined, undefined, Math.max(pondList.length, 1)]} receiveShadow>
        <cylinderGeometry args={[1, 1, 0.07, 24]} />
        <meshStandardMaterial color="#2196f3" transparent opacity={0.78} roughness={0.25} />
      </instancedMesh>
    </group>
  );
}

const HOUSE_COLORS = [
  "#e57373", "#64b5f6", "#81c784", "#ffd54f",
  "#ba68c8", "#4db6ac", "#f06292", "#aed581",
];

function Building({ site, color, scale = 1 }: { site: Site; color: string; scale?: number }) {
  return (
    <group position={site.position} quaternion={[site.quaternion.x, site.quaternion.y, site.quaternion.z, site.quaternion.w]} scale={scale}>
      <mesh position={[0, 0.9, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.3, 1.8, 2]} />
        <meshStandardMaterial color={color} flatShading />
      </mesh>
      <mesh position={[0, 2.35, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <coneGeometry args={[1.95, 1.4, 4]} />
        <meshStandardMaterial color="#6d4c41" flatShading />
      </mesh>
      <mesh position={[0, 0.65, -1.02]} castShadow>
        <boxGeometry args={[0.62, 1.3, 0.08]} />
        <meshStandardMaterial color="#4e342e" flatShading />
      </mesh>
    </group>
  );
}

function Buildings({ layout }: { layout: Layout }) {
  return (
    <group>
      {/* Post office: larger, blue with a parcel stack and sign pole */}
      <Building site={layout.postOffice} color="#1976d2" scale={1.45} />
      <group position={layout.postOffice.position} quaternion={[layout.postOffice.quaternion.x, layout.postOffice.quaternion.y, layout.postOffice.quaternion.z, layout.postOffice.quaternion.w]}>
        <mesh position={[1.9, 0.4, -0.9]} castShadow>
          <boxGeometry args={[0.8, 0.8, 0.8]} />
          <meshStandardMaterial color="#c98a4b" flatShading />
        </mesh>
        <mesh position={[1.9, 1.15, -0.9]} castShadow>
          <boxGeometry args={[0.6, 0.6, 0.6]} />
          <meshStandardMaterial color="#a9713a" flatShading />
        </mesh>
      </group>
      {layout.houses.map((site, i) => (
        <Building key={i} site={site} color={HOUSE_COLORS[i % HOUSE_COLORS.length]} />
      ))}
    </group>
  );
}

function Beacon({ layout }: { layout: Layout }) {
  const carrying = useGameStore((s) => s.carrying);
  const targetHouseId = useGameStore((s) => s.targetHouseId);
  const phase = useGameStore((s) => s.phase);
  const outer = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (mat.current) mat.current.opacity = 0.26 + Math.sin(t * 3) * 0.09;
    if (outer.current) {
      const s = 1 + Math.sin(t * 3) * 0.06;
      outer.current.scale.set(s, 1, s);
    }
  });

  if (phase !== "playing" && phase !== "paused") return null;
  const site =
    carrying && targetHouseId !== null ? layout.houses[targetHouseId] : layout.postOffice;

  return (
    <group position={site.position} quaternion={[site.quaternion.x, site.quaternion.y, site.quaternion.z, site.quaternion.w]}>
      <mesh ref={outer} position={[0, 7, 0]}>
        <cylinderGeometry args={[0.55, 0.85, 14, 12, 1, true]} />
        <meshStandardMaterial
          ref={mat}
          color="#ffd54a"
          emissive="#ffbf00"
          emissiveIntensity={1.6}
          transparent
          opacity={0.3}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh position={[0, 7, 0]}>
        <cylinderGeometry args={[0.16, 0.16, 14, 8, 1, true]} />
        <meshBasicMaterial color="#fff3b0" transparent opacity={0.75} depthWrite={false} />
      </mesh>
      <pointLight position={[0, 3.5, 0]} intensity={26} distance={20} color="#ffcf4d" />
    </group>
  );
}

function PlayerRig({ state }: { state: PlayerState }) {
  const carrying = useGameStore((s) => s.carrying);
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!group.current) return;
    group.current.position.copy(state.position);
    group.current.quaternion.copy(state.quaternion);
  });
  return (
    <group ref={group}>
      {/* Body */}
      <mesh position={[0, 0.85, 0]} castShadow>
        <capsuleGeometry args={[0.42, 0.55, 6, 12]} />
        <meshStandardMaterial color="#ff7a1a" flatShading />
      </mesh>
      {/* Head */}
      <mesh position={[0, 1.85, 0]} castShadow>
        <sphereGeometry args={[0.34, 16, 12]} />
        <meshStandardMaterial color="#ffd9b3" flatShading />
      </mesh>
      {/* Cap — brim toward -Z (forward) */}
      <mesh position={[0, 2.05, 0]} castShadow>
        <cylinderGeometry args={[0.36, 0.38, 0.18, 12]} />
        <meshStandardMaterial color="#1565c0" flatShading />
      </mesh>
      <mesh position={[0, 1.98, -0.38]} rotation={[Math.PI / 2.15, 0, 0]} castShadow>
        <boxGeometry args={[0.45, 0.35, 0.06]} />
        <meshStandardMaterial color="#1565c0" flatShading />
      </mesh>
      {/* Parcel on the back — only while carrying */}
      <mesh position={[0, 1.05, 0.48]} castShadow visible={carrying}>
        <boxGeometry args={[0.55, 0.55, 0.35]} />
        <meshStandardMaterial color="#c98a4b" flatShading />
      </mesh>
    </group>
  );
}

interface SimRefs {
  state: PlayerState;
  round: RoundState;
  rng: Rng;
  input: PlayerInput;
  touch: StickInput;
  touchJumpQueued: boolean;
  accumulator: number;
  jumpQueued: boolean;
  camPos: THREE.Vector3;
  camUp: THREE.Vector3;
  hudTimer: number;
  lastPos: THREE.Vector3;
}

function Simulation({ sim, layout, obstacles }: { sim: SimRefs; layout: Layout; obstacles: Obstacle[] }) {
  const camera = useThree((s) => s.camera);
  const desired = useRef(new THREE.Vector3());
  const look = useRef(new THREE.Vector3());
  const tmpUp = useRef(new THREE.Vector3());
  const camDir = useRef(new THREE.Vector3());

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const store = useGameStore.getState();
    // Zustand owns the UI phase; the pure rules state mirrors it each frame.
    sim.round.phase = store.phase;

    let roundChanged = false;
    if (store.phase === "playing") {
      sim.accumulator += dt;
      let steps = 0;
      while (sim.accumulator >= FIXED_STEP && steps < 10) {
        const effective = mergeStickInput(sim.input, sim.touch);
        const speedFactor = speedFactorAt(obstacles, sim.state.position, getHeight(sim.state));
        stepPlayer(
          sim.state,
          { ...effective, jump: sim.jumpQueued || sim.touchJumpQueued, speedFactor },
          FIXED_STEP,
        );
        sim.jumpQueued = false;
        sim.touchJumpQueued = false;
        resolveCollisions(sim.state, obstacles);
        sim.accumulator -= FIXED_STEP;
        steps++;
        const ev = updateGame(sim.round, layout, sim.state.position, FIXED_STEP, sim.rng);
        if (ev.kind !== "none") {
          roundChanged = true;
          if (ev.kind === "finish") useGameStore.getState().finishGame();
        }
        if (sim.round.phase === "finished") break;
      }
      if (steps >= 10) sim.accumulator = 0; // avoid spiral of death
    } else {
      // Start / paused / finished: freeze movement and the timer.
      sim.input.forward = 0;
      sim.input.turn = 0;
      sim.input.sprint = false;
      sim.touch.forward = 0;
      sim.touch.turn = 0;
      sim.touch.sprint = false;
      sim.touchJumpQueued = false;
      sim.jumpQueued = false;
      sim.accumulator = 0;
      sim.lastPos.copy(sim.state.position);
    }

    // Camera: smooth position, and smooth up-vector (lerp + normalise).
    desiredCameraPosition(sim.state, desired.current);
    sim.camPos.lerp(desired.current, dampFactor(4.5, dt));
    camera.position.copy(sim.camPos);

    tmpUp.current.copy(sim.state.position).normalize();
    sim.camUp.lerp(tmpUp.current, dampFactor(6, dt)).normalize();
    camera.up.copy(sim.camUp);
    cameraLookTarget(sim.state, look.current);
    camera.lookAt(look.current);

    // Throttled HUD sync (~10 Hz), immediate on pickup/delivery/finish.
    sim.hudTimer += dt;
    if (sim.hudTimer > 0.1 || roundChanged) {
      sim.hudTimer = 0;
      const speed =
        store.phase === "playing"
          ? sim.lastPos.distanceTo(sim.state.position) / Math.max(dt, 1e-4)
          : 0;
      sim.lastPos.copy(sim.state.position);
      const objective = getObjective(sim.round, layout);
      camera.getWorldDirection(camDir.current);
      useGameStore.getState().sync({
        phase: sim.round.phase,
        score: sim.round.score,
        deliveries: sim.round.deliveries,
        timeLeft: sim.round.timeLeft,
        carrying: sim.round.carrying,
        targetHouseId: sim.round.targetHouseId,
        objectiveKind: objective.kind,
        arrowAngleDeg: arrowAngleDeg(sim.state.position, objective.position, camDir.current),
        distanceToObjective: surfaceDistance(sim.state.position, objective.position),
        lastBonus: sim.round.lastBonus,
        lastDeliveryPoints: sim.round.lastDeliveryPoints,
        height: sim.state.position.length() - PLANET_RADIUS,
        speed,
        grounded: sim.state.grounded,
      });
    }
  });
  return null;
}

export default function GameCanvas() {
  const layout = useMemo(() => createLayout(), []);
  const obstacles = useMemo(() => createObstacles(layout, OBSTACLE_SEED), [layout]);
  const sim = useRef<SimRefs | null>(null);
  if (!sim.current) {
    const state = spawnPlayerState(layout);
    const camPos = desiredCameraPosition(state);
    sim.current = {
      state,
      round: createRoundState(),
      rng: Math.random,
      input: { forward: 0, turn: 0, sprint: false, jump: false },
      touch: { forward: 0, turn: 0, sprint: false },
      touchJumpQueued: false,
      accumulator: 0,
      jumpQueued: false,
      camPos,
      camUp: layout.postOffice.direction.clone(),
      hudTimer: 0,
      lastPos: state.position.clone(),
    };
  }

  const handleTouchStick = (forward: number, turn: number, sprint: boolean) => {
    const t = sim.current!.touch;
    t.forward = forward;
    t.turn = turn;
    t.sprint = sprint;
  };
  const handleTouchJump = () => {
    sim.current!.touchJumpQueued = true;
  };

  const handlePlayAgain = () => {
    const s = sim.current!;
    const fresh = spawnPlayerState(layout);
    s.state.position.copy(fresh.position);
    s.state.quaternion.copy(fresh.quaternion);
    s.state.radialVelocity = 0;
    s.state.grounded = true;
    s.round = createRoundState();
    s.input.forward = 0;
    s.input.turn = 0;
    s.input.sprint = false;
    s.touch = { forward: 0, turn: 0, sprint: false };
    s.touchJumpQueued = false;
    s.accumulator = 0;
    s.jumpQueued = false;
    s.camPos.copy(desiredCameraPosition(s.state));
    s.camUp.copy(surfaceNormal(s.state.position, new THREE.Vector3()));
    s.lastPos.copy(s.state.position);
    useGameStore.getState().startNewRound();
  };

  useEffect(() => {
    const s = sim.current!;
    const keys = new Set<string>();
    const apply = () => {
      s.input.forward =
        (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) -
        (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      s.input.turn =
        (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0) -
        (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0);
      s.input.sprint = keys.has("ShiftLeft") || keys.has("ShiftRight");
    };
    const down = (e: KeyboardEvent) => {
      if (e.code === "Escape" && !e.repeat) {
        keys.clear();
        apply();
        useGameStore.getState().togglePause();
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) s.jumpQueued = true;
      }
      keys.add(e.code);
      apply();
    };
    const up = (e: KeyboardEvent) => {
      keys.delete(e.code);
      apply();
    };
    const blur = () => {
      keys.clear();
      apply();
    };
    const visibility = () => {
      // Hidden tab: pause so the round timer stops.
      if (document.hidden) {
        keys.clear();
        apply();
        useGameStore.getState().pauseGame();
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  const height = useGameStore((s) => s.height);
  const speed = useGameStore((s) => s.speed);
  const grounded = useGameStore((s) => s.grounded);

  return (
    <div
      className="game-root"
      style={{ height: "100vh", width: "100vw", position: "relative", touchAction: "none" }}
    >
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ fov: 55, near: 0.1, far: 400, position: [0, 26, 34] }}
        gl={{ antialias: true }}
      >
        <color attach="background" args={["#0b1026"]} />
        <Stars radius={120} depth={40} count={3500} factor={4} fade speed={0.6} />
        <hemisphereLight args={["#bcd7ff", "#2e5d2e", 0.75]} />
        <ambientLight intensity={0.35} />
        <directionalLight
          position={[35, 45, 25]}
          intensity={1.6}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-32}
          shadow-camera-right={32}
          shadow-camera-top={32}
          shadow-camera-bottom={-32}
          shadow-camera-near={1}
          shadow-camera-far={130}
        />
        {/* Planet */}
        <mesh receiveShadow>
          <sphereGeometry args={[PLANET_RADIUS, 48, 32]} />
          <meshStandardMaterial color="#58b368" flatShading roughness={0.9} />
        </mesh>
        <ObstaclesView obstacles={obstacles} />
        <Buildings layout={layout} />
        <Beacon layout={layout} />
        <PlayerRig state={sim.current.state} />
        <Simulation sim={sim.current} layout={layout} obstacles={obstacles} />
      </Canvas>

      <Hud onPlayAgain={handlePlayAgain} />
      <TouchControls onStick={handleTouchStick} onJump={handleTouchJump} />

      <div
        className="debug-chip"
        style={{
          position: "absolute",
          fontSize: 12,
          opacity: 0.75,
          background: "rgba(8,12,28,0.55)",
          borderRadius: 8,
          padding: "6px 10px",
          pointerEvents: "none",
        }}
      >
        Height {height.toFixed(1)}m · {speed.toFixed(1)} m/s · {grounded ? "Grounded" : "Airborne"} · Esc pause
      </div>
    </div>
  );
}
