"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Stars } from "@react-three/drei";
import * as THREE from "three";
import {
  FIXED_STEP,
  PLANET_RADIUS,
  cameraLookTarget,
  createInitialState,
  dampFactor,
  desiredCameraPosition,
  stepPlayer,
  type PlayerInput,
  type PlayerState,
} from "@/game/logic";
import { useHudStore } from "@/game/store";

/** Deterministic pseudo-random scenery placement on the sphere. */
function sceneryMatrices(count: number): THREE.Matrix4[] {
  const seed = mulberry32(12345);
  const out: THREE.Matrix4[] = [];
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    // Uniform-ish direction, keep clear of the spawn pole area.
    let dir = new THREE.Vector3(seed() * 2 - 1, seed() * 2 - 1, seed() * 2 - 1);
    if (dir.lengthSq() < 0.01) dir.set(1, 0, 0);
    dir.normalize();
    if (dir.dot(up) > 0.96) dir.y = 0.9, dir.normalize();
    pos.copy(dir).multiplyScalar(PLANET_RADIUS);
    quat.setFromUnitVectors(up, dir);
    const s = 0.8 + seed() * 0.7;
    scale.set(s, s, s);
    out.push(new THREE.Matrix4().compose(pos, quat.clone(), scale));
  }
  return out;
}

function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DECOR_COUNT = 60;

function Scenery() {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const canopies = useRef<THREE.InstancedMesh>(null);
  const matrices = useMemo(() => sceneryMatrices(DECOR_COUNT), []);

  useEffect(() => {
    const m = new THREE.Matrix4();
    const offset = new THREE.Matrix4();
    matrices.forEach((base, i) => {
      trunks.current?.setMatrixAt(i, base);
      // Canopy sits 1.6 units above the surface point along local up * scale.
      const s = base.elements[0];
      offset.makeTranslation(0, 1.9 / Math.max(s, 0.001), 0);
      m.multiplyMatrices(base, offset);
      canopies.current?.setMatrixAt(i, m);
    });
    if (trunks.current) trunks.current.instanceMatrix.needsUpdate = true;
    if (canopies.current) canopies.current.instanceMatrix.needsUpdate = true;
  }, [matrices]);

  return (
    <group>
      <instancedMesh ref={trunks} args={[undefined, undefined, DECOR_COUNT]} castShadow>
        <cylinderGeometry args={[0.12, 0.18, 1.2, 6]} />
        <meshStandardMaterial color="#7a4a21" flatShading />
      </instancedMesh>
      <instancedMesh ref={canopies} args={[undefined, undefined, DECOR_COUNT]} castShadow>
        <coneGeometry args={[0.9, 2.2, 7]} />
        <meshStandardMaterial color="#2e7d32" flatShading />
      </instancedMesh>
    </group>
  );
}

function PlayerRig({ state }: { state: PlayerState }) {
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
      {/* Parcel on the back */}
      <mesh position={[0, 1.05, 0.48]} castShadow>
        <boxGeometry args={[0.55, 0.55, 0.35]} />
        <meshStandardMaterial color="#c98a4b" flatShading />
      </mesh>
    </group>
  );
}

interface SimRefs {
  state: PlayerState;
  input: PlayerInput;
  accumulator: number;
  jumpQueued: boolean;
  camPos: THREE.Vector3;
  camUp: THREE.Vector3;
  hudTimer: number;
  lastPos: THREE.Vector3;
}

function Simulation({ sim }: { sim: SimRefs }) {
  const camera = useThree((s) => s.camera);
  const desired = useRef(new THREE.Vector3());
  const look = useRef(new THREE.Vector3());
  const tmpUp = useRef(new THREE.Vector3());

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    sim.accumulator += dt;
    let steps = 0;
    while (sim.accumulator >= FIXED_STEP && steps < 10) {
      stepPlayer(
        sim.state,
        { ...sim.input, jump: sim.jumpQueued },
        FIXED_STEP,
      );
      sim.jumpQueued = false;
      sim.accumulator -= FIXED_STEP;
      steps++;
    }
    if (steps >= 10) sim.accumulator = 0; // avoid spiral of death

    // Camera: smooth position, and smooth up-vector (slerped via quat-free lerp+normalise).
    desiredCameraPosition(sim.state, desired.current);
    const pFactor = dampFactor(4.5, dt);
    sim.camPos.lerp(desired.current, pFactor);
    camera.position.copy(sim.camPos);

    tmpUp.current.copy(sim.state.position).normalize();
    sim.camUp.lerp(tmpUp.current, dampFactor(6, dt)).normalize();
    camera.up.copy(sim.camUp);
    cameraLookTarget(sim.state, look.current);
    camera.lookAt(look.current);

    // Throttled HUD sync (~10 Hz).
    sim.hudTimer += dt;
    if (sim.hudTimer > 0.1) {
      sim.hudTimer = 0;
      const speed = sim.lastPos.distanceTo(sim.state.position) / Math.max(dt, 1e-4);
      sim.lastPos.copy(sim.state.position);
      useHudStore.getState().setHud({
        height: sim.state.position.length() - PLANET_RADIUS,
        speed,
        grounded: sim.state.grounded,
        headingDeg:
          (Math.atan2(
            -sim.state.position.x,
            -sim.state.position.z,
          ) * 180) /
          Math.PI,
      });
    }
  });
  return null;
}

export default function GameCanvas() {
  const sim = useRef<SimRefs | null>(null);
  if (!sim.current) {
    const state = createInitialState();
    const camPos = desiredCameraPosition(state);
    sim.current = {
      state,
      input: { forward: 0, turn: 0, sprint: false, jump: false },
      accumulator: 0,
      jumpQueued: false,
      camPos,
      camUp: new THREE.Vector3(0, 1, 0),
      hudTimer: 0,
      lastPos: state.position.clone(),
    };
  }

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
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  const height = useHudStore((s) => s.height);
  const speed = useHudStore((s) => s.speed);
  const grounded = useHudStore((s) => s.grounded);

  return (
    <div style={{ height: "100vh", width: "100vw", position: "relative" }}>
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
        <Scenery />
        <PlayerRig state={sim.current.state} />
        <Simulation sim={sim.current} />
      </Canvas>

      <div
        style={{
          position: "absolute",
          top: 16,
          left: 16,
          background: "rgba(8,12,28,0.65)",
          borderRadius: 12,
          padding: "12px 16px",
          maxWidth: 340,
          pointerEvents: "none",
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 18 }}>Tiny Planet Courier — Phase 1</div>
        <div style={{ opacity: 0.85, marginTop: 6, fontSize: 14, lineHeight: 1.5 }}>
          W/S move · A/D turn · Shift sprint · Space jump
          <br />
          Height: {(height).toFixed(2)} m · Speed: {speed.toFixed(1)} m/s ·{" "}
          {grounded ? "Grounded" : "Airborne"}
        </div>
        <div style={{ opacity: 0.65, marginTop: 4, fontSize: 12 }}>
          Walk over the pole and around the bottom — you stay upright.
        </div>
      </div>
    </div>
  );
}
