import * as THREE from 'three';
import type { Vec3 } from '../physics';

const PARTICLE_COUNT = 240;
const BOX_RADIUS = 38;

export class WindParticles {
  public readonly points: THREE.Points;
  private readonly positions: Float32Array;
  private readonly geometry: THREE.BufferGeometry;

  constructor() {
    this.positions = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.positions[i * 3] = (Math.random() - 0.5) * BOX_RADIUS * 2;
      this.positions[i * 3 + 1] = Math.random() * BOX_RADIUS * 1.4;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * BOX_RADIUS * 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0xf2f7ff,
      size: 0.22,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    this.points = new THREE.Points(this.geometry, mat);
    this.points.frustumCulled = false;
  }

  public update(dt: number, center: Vec3, wind: Vec3): void {
    const posAttr = this.geometry.getAttribute('position') as THREE.BufferAttribute;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const ix = i * 3;
      let x = this.positions[ix] + wind.x * dt;
      let y = this.positions[ix + 1] + (wind.y - 0.35) * dt;
      let z = this.positions[ix + 2] + wind.z * dt;

      // Wrap around jumper's position so particles stay in view
      if (x - center.x > BOX_RADIUS) x -= BOX_RADIUS * 2;
      if (x - center.x < -BOX_RADIUS) x += BOX_RADIUS * 2;
      if (y - center.y > BOX_RADIUS) y -= BOX_RADIUS * 2;
      if (y - center.y < -BOX_RADIUS || y < 0.1) y += BOX_RADIUS * 1.6;
      if (z - center.z > BOX_RADIUS) z -= BOX_RADIUS * 2;
      if (z - center.z < -BOX_RADIUS) z += BOX_RADIUS * 2;

      this.positions[ix] = x;
      this.positions[ix + 1] = y;
      this.positions[ix + 2] = z;
    }

    posAttr.needsUpdate = true;
  }
}
