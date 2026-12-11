# Project: 3D Browser BASE Jumping Simulator (GTA SA / GTA IV Vibe)

## 1. Core Concept & Visual Direction
- **Genre:** Realistic 3D BASE jumping & canopy piloting simulator in the browser.
- **Visual Style:** Mid-2000s open-world aesthetic (GTA San Andreas / GTA IV). Crisp low/mid-poly geometry, strong directional sunlight with shadows, atmospheric distance fog for scale/altitude perception, wind-driven dust/leaf particles for airspeed/gust readability, and procedural Web Audio API soundscape (wind pitch scaled by airspeed, fabric flutter, opening snap).
- **Camera:** 3rd-person GTA-style follow/orbit camera (1st-person view may be added later).
- **Tech Stack:** Vite + TypeScript + Three.js + `@dimforge/rapier3d-compat` (for terrain/tower collision and ragdoll physics).

## 2. Strict Modular Architecture
Keep physics 100% decoupled from Three.js rendering:
- `src/physics/`: Pure TS aerodynamic & state-machine simulation (no Three.js imports).
- `src/scene/`: Three.js renderer, procedural/morph-target canopy mesh, dynamic line rendering (`LineSegments`), terrain & antenna spot, jumper character, and wind particles.
- `src/audio/`: Web Audio API procedural sound generator driven by physics telemetry.
- `src/ui/`: Minimalist HUD (altitude, vertical/horizontal airspeed, wind indicator, pre-jump rig/deployment setup, touch controls, debug telemetry).

## 3. Initial Location & Equipment Specs

### A. Location #1 (MVP): 109m Steppe Antenna (Almaty-inspired)
- **Structure:** 109-meter free-standing lattice antenna tower in open steppe (no guy wires).
- **Walkable Exit Platform:** Player can walk around the top platform before jumping and choose any exit direction depending on the wind.
- **Future:** Additional locations and a location selection screen/map will be added later.

### B. Jumper, Rig & Canopy
- **Jumper:** 170 cm tall, black clothing, black helmet.
- **Container / Rig:** Black rig with a vertical yellow stripe running along the full length of the container.
- **Pilot Chute (PC):** Fixed 46" PC, orange color (no PC size selection for now).
- **Bridle:** 2.7 m length.
- **Canopy:** Apex FLIK 7-cell BASE canopy — **black** with **only the center cell blue**, featuring **4 bottom-skin vents** (4 щели в нижней оболочке).

## 4. Core Mechanics & Physics Requirements

### A. Pre-Jump Setup
- **Deployment Method:** Selectable between:
  - `static-line` (обрывная стропа — automatic deployment as jumper falls away)
  - `hand-held` (хендхелд — PC already in hand)
  - `boc` (с кармана — reach & pitch)
- **Slider Configuration:** Toggle between `slider-off` (default for 109m low-BASE) and `slider-up`.
- **Wind:** Configurable base wind speed and direction (with visual cues like windsock / dust).

### B. Controls (Desktop + Mobile/Tablet)
- **Desktop (Keyboard + Mouse):**
  - **Platform:** `W/A/S/D` to walk around the top platform, mouse to look/aim exit direction, `Space` to jump/push off.
  - **Freefall:** `W/S` pitch (track/arch), `A/D` roll/heading.
  - **Main Action (`Space`) — Unified Context Button:**
    - On exit: push off.
    - In freefall (`boc`): **quick tap** = auto-reach & throw PC; **hold & release** = hold to reach into pocket and hold the PC in hand, release to pitch!
    - In freefall (`hand-held`): tap/release to pitch PC.
    - Under canopy (toggles stowed): `Space` **unstows the toggles**.
  - **Under Canopy:**
    - Before unstow: `A/D` control **Rear Risers** for rapid off-heading correction.
    - After unstow: `A/D` control **Left / Right Toggles**, `S` (or `Space`) = symmetrical **Brakes / Flare**, `W` = **Front Risers** (`Q/E` optional dedicated rear risers).
- **Mobile & Tablet (Touch, Landscape):**
  - **Platform / Freefall:** Left-thumb virtual stick (walk / pitch & roll) + Right-thumb action button (`JUMP` / `PITCH PC` with hold-and-release support) + center-screen swipe for camera orbit.
  - **Under Canopy:** Two vertical control sliders on left and right screen edges:
    - Pull down = Left / Right Rear Riser (before unstow) or Left / Right Toggle (after unstow).
    - Pull **both down together** = Deep Brakes / **Flare**.
    - Push up = Front Risers.
    - Action button = `UNSTOW` toggles.

### C. Exit, Freefall & Deployment State Machine
- Run-up or static exit push-off impulse; body pitch/roll control.
- Tracking aerodynamics: Lift ($C_L$) and Drag ($C_D$) calculated dynamically from body angle of attack.
- Burble zone behind the jumper's back affecting PC launch.
- State machine + vertex/morph-target deformation (no unstable cloth physics):
  1. `PACKED` -> (`HAND_REACH` if BOC hold) -> `PC_PITCH` -> `BRIDLE_STRETCH` (2.7m) -> `LINE_STRETCH` -> `INFLATING` -> `OPEN` -> `COLLAPSED` (post-landing).
  2. **`slider-off`:** Fast, aggressive inflation (~1.5–2.0s), noticeable pitch-up followed by forward surge. High sensitivity to body asymmetry at pitch (causes realistic `off-heading` openings of 45°–180°).
  3. **`slider-up`:** Staged inflation (~3.5–4.0s). Slider mesh slides down the lines from canopy to risers, gradually unchoking cell spread.

### D. 7-Cell BASE Canopy Aerodynamics
- **Relative Airspeed:** All aerodynamic forces use $\vec{V}_{air} = \vec{V}_{ground} - \vec{V}_{wind}$.
- **Controls:**
  - **Rear Risers:** Active immediately upon opening (before unstowing toggles) for rapid off-heading turn away from tower strikes.
  - **Left / Right Toggles:** Asymmetric drag + lift differential -> roll/bank and turn rate. Both toggles -> deep brakes.
  - **Flare:** Symmetrical rapid toggle input near ground converts forward airspeed into lift to arrest sink rate. Flaring too high causes a stall and hard drop.
  - **Front Risers:** Decreases angle of attack -> increases dive/forward speed to penetrate headwind.

### E. Dynamic Wind, Gusts & Terrain Interaction
- **Base Wind:** Configurable direction and speed (m/s).
- **Gusts:** 3D Simplex/Perlin noise field sampled by position and time, dynamically altering $\vec{V}_{air}$.
- **Wind Shadow & Rotors:** Raycast upwind from canopy position against tower/terrain; reduce wind inside wind shadows and inject localized turbulence/rotors near boundaries.

### F. Landing, Canopy Collapse & Ragdoll
- Evaluate vertical & horizontal impact velocity at touchdown: clean landing vs hard PLF vs crash transition into Rapier ragdoll physics on tower/ground impact.
- **Post-Landing:** Do not end the loop immediately on touchdown — let the canopy deflate and collapse onto the ground like fabric, then present a prompt/button (`R` / "Jump Again") to reset back to the antenna platform.

## 5. Execution Plan (Incremental)
1. **Phase 1 (Core Testbed):** Scaffold project, build `src/physics/` (deployment state machine with BOC hold-release / hand-held / static-line, `slider-off`/`slider-up`, canopy flight, wind + noise gusts), and render a functional graybox 109m steppe antenna + walkable top platform + procedural black/blue Apex FLIK & orange 46" PC + 170cm jumper + live telemetry HUD + desktop & touch controls.
2. **Phase 2 (Environment & Feel):** Upgrade visuals to GTA SA/IV style based on user's reference photos of the antenna and jumper (textures, lighting, fog, wind particles, windsock), add Web Audio wind/opening SFX, and tune flare/off-heading/collapse feel.
