import { clamp, degToRad, length, noise3D, normalize, scale, vec3, type Vec3 } from './math';
import type { WindConfig } from './types';

export const ANTENNA_HEIGHT_M = 109.0;
export const TOWER_BASE_HALF_WIDTH_M = 10.0; // 20m x 20m square base
export const TOWER_TOP_HALF_WIDTH_M = 0.75; // 1.5m wide at top

export function getTowerHalfWidthAtY(y: number): number {
  const t = clamp(y / ANTENNA_HEIGHT_M, 0, 1);
  // Straight linear taper from 17m base to 1.5m top
  return TOWER_BASE_HALF_WIDTH_M + (TOWER_TOP_HALF_WIDTH_M - TOWER_BASE_HALF_WIDTH_M) * t;
}

export interface WindSample {
  wind: Vec3;
  inShadow: boolean;
  turbulence: number;
}

export class WindField {
  private config: WindConfig;
  private terrainHeightFn?: (x: number, z: number) => number;

  constructor(config: WindConfig, terrainHeightFn?: (x: number, z: number) => number) {
    this.config = { ...config };
    this.terrainHeightFn = terrainHeightFn;
  }

  public setTerrainHeightFn(fn?: (x: number, z: number) => number): void {
    this.terrainHeightFn = fn;
  }

  public setConfig(config: Partial<WindConfig>): void {
    this.config = { ...this.config, ...config };
  }

  public getConfig(): WindConfig {
    return { ...this.config };
  }

  /** Direction vector that wind is blowing TOWARDS (normalized XZ) */
  public getBlowDirection(): Vec3 {
    const rad = degToRad(this.config.directionDeg);
    return {
      x: -Math.sin(rad),
      y: 0,
      z: Math.cos(rad),
    };
  }

  public sample(pos: Vec3, timeSec: number): WindSample {
    const blowDir = this.getBlowDirection();
    const baseSpeed = this.config.baseSpeedMs;

    // Height boundary layer: slightly less wind near ground
    const heightFactor = clamp(0.55 + 0.45 * Math.pow(clamp(pos.y / 60, 0, 1), 0.35), 0.55, 1.0);
    let speed = baseSpeed * heightFactor;

    // 3D noise gusts
    const gustAmp = this.config.gustStrength * (0.4 + baseSpeed * 0.14);
    const nx = noise3D(pos.x * 0.045 + timeSec * 0.25, pos.y * 0.045, pos.z * 0.045 + timeSec * 0.18);
    const ny = noise3D(pos.x * 0.06, pos.y * 0.06 + timeSec * 0.3, pos.z * 0.06);
    const nz = noise3D(pos.x * 0.045 - timeSec * 0.2, pos.y * 0.045, pos.z * 0.045 - timeSec * 0.22);

    let wx = blowDir.x * speed + nx * gustAmp;
    let wy = ny * gustAmp * 0.35;
    let wz = blowDir.z * speed + nz * gustAmp;

    // Wind shadow & rotor behind the 109m lattice antenna tower
    // Lattice tower is porous, so it reduces wind by ~45% in wake and creates rotors near edges
    let inShadow = false;
    let turbulence = Math.abs(nx) * 0.25 * this.config.gustStrength;

    if (pos.y >= 0 && pos.y <= ANTENNA_HEIGHT_M + 3 && baseSpeed > 0.5) {
      // Project position onto blowDir from tower center (0, y, 0)
      const along = pos.x * blowDir.x + pos.z * blowDir.z;
      if (along > 0 && along < 45) {
        const perpX = pos.x - blowDir.x * along;
        const perpZ = pos.z - blowDir.z * along;
        const lateralDist = Math.sqrt(perpX * perpX + perpZ * perpZ);
        const towerHalfW = getTowerHalfWidthAtY(clamp(pos.y, 0, ANTENNA_HEIGHT_M));
        const wakeHalfW = towerHalfW * (1.2 + along * 0.035);

        if (lateralDist < wakeHalfW * 1.35) {
          const distDecay = clamp(1 - along / 45, 0, 1);
          if (lateralDist < wakeHalfW) {
            inShadow = true;
            const shadowFactor = 1 - 0.48 * distDecay * (1 - lateralDist / wakeHalfW);
            wx *= shadowFactor;
            wz *= shadowFactor;
          }

          // Rotor / eddy turbulence concentrated near wake boundary
          const edgeProximity = 1 - Math.min(1, Math.abs(lateralDist - wakeHalfW * 0.85) / (wakeHalfW * 0.65));
          const rotorStrength = edgeProximity * distDecay * Math.min(1, baseSpeed / 8);
          turbulence += rotorStrength * 0.9;

          const rotorWave = Math.sin(timeSec * 6.5 + along * 0.7 + pos.y * 0.3);
          const rotorCross = Math.cos(timeSec * 5.2 + pos.y * 0.4);
          wy += rotorWave * rotorStrength * 1.8;
          wx += (-blowDir.z) * rotorCross * rotorStrength * 1.4;
          wz += blowDir.x * rotorCross * rotorStrength * 1.4;
        }
      }
    }

    // Upwind terrain raymarch for cliff/ridge wind shadow & leeward rotors (works on any terrain heightfield)
    if (this.terrainHeightFn && baseSpeed > 0.5) {
      let maxObstruction = 0;
      let obstructionDist = 120;
      const steps = 16;
      const maxRay = 110;
      for (let i = 1; i <= steps; i++) {
        const d = (i / steps) * maxRay;
        const rx = pos.x - blowDir.x * d;
        const rz = pos.z - blowDir.z * d;
        const terrainY = this.terrainHeightFn(rx, rz);
        const rayY = pos.y + d * 0.08; // slight upward cone for leeward wake expansion
        const block = terrainY - rayY;
        if (block > maxObstruction) {
          maxObstruction = block;
          obstructionDist = d;
        }
      }
      if (maxObstruction > 0.5) {
        const distDecay = clamp(1 - obstructionDist / maxRay, 0, 1);
        const depthFactor = clamp(maxObstruction / 12, 0.25, 1);
        inShadow = true;
        const terrainShadow = 1 - 0.72 * distDecay * depthFactor;
        wx *= terrainShadow;
        wz *= terrainShadow;

        const rotorStrength = distDecay * depthFactor * Math.min(1, baseSpeed / 6);
        turbulence += rotorStrength * 0.85;
        const rotorWave = Math.sin(timeSec * 5.8 + obstructionDist * 0.22 + pos.y * 0.25);
        wy += rotorWave * rotorStrength * 2.1;
      }
    }

    const wind = vec3(wx, wy, wz);
    if (length(wind) < 1e-4) {
      return { wind: vec3(0, 0, 0), inShadow, turbulence };
    }

    return {
      wind: scale(normalize(wind), length(wind)),
      inShadow,
      turbulence: clamp(turbulence, 0, 1),
    };
  }
}
