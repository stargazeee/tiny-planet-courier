# Tiny Planet Courier

A 3D browser game: run around a small round planet, picking up parcels and
delivering them before time runs out.

Built with Next.js (App Router), TypeScript (strict), three.js /
@react-three/fiber / @react-three/drei, Zustand and Vitest. 3D code is loaded
only on the client (`next/dynamic` with `ssr: false`).

## Status

- **Phase 1 (done):** planet (radius 20), player movement, gravity toward the
  planet centre, pole-safe third-person camera, fixed-timestep movement.
- Phase 2: parcels, houses, surface arrow, 3-minute timer, score, start /
  pause / results screens.
- Phase 3: obstacles (trees, rocks, ponds), jumping polish, touch controls.
- Phase 4: visual polish and sound; CC0 `.glb` models with licences recorded
  here when added.
- Phase 5: Supabase leaderboard with nickname submission (Row Level Security:
  public read, no direct public writes; submissions validated server-side).

## Phase 1 mechanics

- Gravity always points to the planet centre; the player stands upright on
  the surface anywhere, including the "bottom".
- Movement is vector/quaternion based (great-circle rotation on the sphere),
  **not** latitude/longitude — so there is no singularity at the poles.
- Controls: `W`/`S` forward/back, `A`/`D` turn, `Shift` sprint, `Space` jump.
- Fixed timestep (60 Hz) for movement, separate from rendering.
- Game logic lives in `game/logic.ts` (pure, unit-tested) and is kept separate
  from rendering in `components/GameCanvas.tsx`.

## Develop

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # Vitest unit tests for game logic
npm run build   # production build
```

## Test Phase 1 manually

1. Open the page — you should see a small green planet under a starry sky
   with the courier standing on it.
2. Hold `W` — the courier runs forward and the camera follows smoothly.
   Keep holding to walk over the "pole" and around to the underside of the
   planet: the courier must stay upright the whole way (no flipping).
3. Press `Space` — the courier jumps away from the surface and lands again.
4. Hold `Shift` + `W` — noticeably faster than walking.
5. Press `A`/`D` — the courier turns left/right in place.
6. Check the HUD: height, speed and Grounded/Airborne update live.

## Notes

- Repeated scenery uses instancing (`InstancedMesh`).
- Leaderboard note (Phase 5): client-submitted scores can still be faked by
  a determined user; server-side validation and rate limiting reduce abuse
  but do not make client scores trustworthy.
