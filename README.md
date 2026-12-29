# Tiny Planet Courier

A 3D browser game: run around a small round planet, picking up parcels and
delivering them before time runs out.

Built with Next.js (App Router), TypeScript (strict), three.js /
@react-three/fiber / @react-three/drei, Zustand and Vitest. 3D code is loaded
only on the client (`next/dynamic` with `ssr: false`).

## Status

- **Phase 1 (done):** planet (radius 20), player movement, gravity toward the
  planet centre, pole-safe third-person camera, fixed-timestep movement.
- **Phase 2 (done):** 1 post office + 8 houses, parcel pickup/delivery loop,
  great-circle HUD arrow, 180-second timer, score with speed bonus
  (100 per delivery + up to 50 based on average surface speed: walking pace
  earns 0 bonus, sprint pace earns 50), start / pause (Esc) / results screens
  with Play Again. The timer stops while paused or the tab is hidden.
- **Phase 3 (done):** solid trees/rocks with sphere circle-collider sliding,
  ponds that halve grounded speed, jumping (clears rocks and ponds, not
  trees; no double jump; camera does not bob), seeded obstacle placement
  with clear space around buildings, and touch controls (virtual joystick —
  full forward sprints — jump and pause buttons, multi-touch, safe-area
  aware HUD). Collision/jump/touch logic is pure TypeScript in
  `game/obstacles.ts` / `game/touch.ts` / `game/logic.ts`, tested in
  `game/obstacles.test.ts` / `game/touch.test.ts`.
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

## Test Phase 2 manually

1. Open the page — start screen over the planet. Click **Start round**.
   You spawn at the post office and pick up a parcel immediately; the HUD
   shows the target house, a tall glowing beacon marks it, and the arrow at
   the top points the shortest way along the surface (rotate A/D until the
   arrow points straight up, then run forward).
2. Follow the beacon and walk into the house — delivery! Score increases by
   100 plus a speed bonus (sprint for the full 50). The parcel disappears
   from the courier's back and the objective switches back to the post
   office. Repeat — the next target is never the same house twice.
3. Press `Esc` — pause screen; timer and movement freeze. Resume with Esc
   or the button. Switch tabs mid-round — the game auto-pauses.
4. Let the 3-minute timer expire (or just wait) — results screen shows final
   score and deliveries. **Play again** fully resets position, timer, score
   and carrying state.
5. Phase 1 checks still apply: walking over the pole/underside keeps you
   upright; Space jumps; Shift+W sprints.

## Test Phase 3 manually

1. Desktop: trees and rocks block you — you slide around them instead of
   sticking. Jump (Space) over a rock to clear it; jumping into a tree
   still gets blocked. Run through a blue pond: speed halves while
   grounded in it, and jumping over a pond avoids the slowdown.
2. No double jump: press Space again mid-air — nothing happens. The camera
   stays steady while you jump (no bobbing).
3. Touch (phone, or DevTools device emulation with touch): joystick appears
   bottom-left, jump button bottom-right, pause top-right — desktop browser
   without touch shows none of these. Drag the stick (push fully forward to
   sprint), and hold the stick while tapping jump with another finger —
   both work at once. Page must not scroll or zoom while playing.
4. Portrait and landscape on a phone: HUD stays inside the screen and clear
   of notches/home indicators; pause button pauses and the overlay Resume
   button works.

## Notes

- Repeated scenery uses instancing (`InstancedMesh`).
- Leaderboard note (Phase 5): client-submitted scores can still be faked by
  a determined user; server-side validation and rate limiting reduce abuse
  but do not make client scores trustworthy.
