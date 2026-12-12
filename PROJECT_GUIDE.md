# BASE Jump Simulator — Project Rules & Architecture Guide

## Overview
3D WebGL (Three.js + TypeScript + Vite) BASE jumping simulator (`https://turanozaur.github.io/base-game/`, repo `Turanozaur/base-game`), playable on desktop and mobile (portrait & landscape).

## Spots (Locations)
1. **Antenna 109m — Kazakhstan (`kz-antenna`)**:
   - Real-world 109m lattice antenna near Almaty (towards Baiserke), T-platform exit, steel cabin at base, curving dirt road, power lines (ЛЭП, lethal), distant Kokterek Space Center (unreachable), A3 highway.
2. **Tamgaly-Tas Cliff — Kazakhstan (`kz-tamgaly-tas`)**:
   - Real-world cliff over the Ili River: 60m total drop, **36m sheer vertical drop** onto a rocky boulder talus slope, overhanging exit ledge with iron anchor pin, finite cliff wall (~20m left into green hills, ~70m right into flat plain), circular wooden boardwalk on grassy hill to the right, green landing meadow to the left along the road/river.
   - Default Tamgaly-Tas setup: **Static-Line** + **2.0 m/s wind left-to-right (`270°`)**.

## Core Engineering & Physics Rules (Global Across All Spots)
- **Single shared physics & canopy behavior**: Any fix to jumper movement, freefall, deployment, canopy flight, pendulum swing, landing thresholds, or post-landing canopy collapse MUST work uniformly across ALL spots via `getGroundHeightAt(x, z)` and explicit `crashReason` checks (`TOWER`, `POWERLINE`, `CLIFF`, `WATER`, `GROUND`) — never hardcode `y = 0` or `position.y >= 0.8` assumptions.
- **Canopy specs & flight**:
  - Visual 7-cell FLiK canopy scaled to **6.5m span** (AR ~2.1:1), with zero inter-cell gaps, trailing-edge-only toggle curl, straight A/B/C/D black lines + 1-to-4 red steering cascades.
  - Trim airspeed ~7.7 m/s (~28 km/h) at ~2:1 glide, stopping/drifting slightly backward in a 10 m/s headwind unless diving on front risers.
  - Realistic human landing thresholds: `CLEAN` (`<= 4.2 m/s` sink, `<= 7.5 m/s` horiz), `PLF` (`<= 6.0 m/s` sink, `<= 10.5 m/s` horiz), `CRASH` above that.
  - Post-landing collapse: canopy deflates softly (`collapseProgress` + wind drift while airborne), settles onto `groundY`, and hides slack lines so they never poke through the top skin.
- **Static-Line rigging**:
  - 2.4s one-knee kneeling animation at the exit edge: ties thin dark anchor rope to the exit pin/rail, then ties a small breakcord loop onto the bridle ~1.05m from the pilot chute.
- **Camera**:
  - GTA-style 3rd-person orbit camera that follows behind during flight, leads slightly into turns, delivers a crisp opening shock jolt scaled by freefall delay, and clamps above `getGroundHeightAt(camX, camZ)` (and above cliff lips) so it never clips underground.
- **Workflow**:
  - Always run `npm run build` (`tsc && vite build`) to verify zero errors.
  - Only push to `main` (production) when the user explicitly asks to push.
