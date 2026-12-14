import * as THREE from 'three';
import { clamp, lerp, SPAWN_HEADING_RAD, type PhysicsSnapshot, type Vec3 } from '../physics';
import { CanopyVisual } from './canopy';
import { buildSteppeEnvironment, type EnvironmentRefs } from './environment';
import { JumperVisual } from './jumper';
import { WindParticles } from './windParticles';

export class WorldScene {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly env: EnvironmentRefs;
  private readonly jumper: JumperVisual;
  private readonly canopy: CanopyVisual;
  private readonly windParticles: WindParticles;

  // 3rd-person GTA-style orbit state
  private camYaw = SPAWN_HEADING_RAD;
  private camPitch = 0.28;
  private camDist = 5.2;
  private orbitIdleTimer = 10;
  private readonly camTarget = new THREE.Vector3(0, 110, 0);
  private readonly camPos = new THREE.Vector3(0, 112, -5);

  private lastWidth = 0;
  private lastHeight = 0;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.lastWidth = container.clientWidth || window.innerWidth;
    this.lastHeight = container.clientHeight || window.innerHeight;
    this.renderer.setSize(this.lastWidth, this.lastHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      this.lastWidth / Math.max(1, this.lastHeight),
      0.15,
      2500
    );

    this.env = buildSteppeEnvironment(this.scene);
    this.jumper = new JumperVisual(this.scene);
    this.canopy = new CanopyVisual(this.scene);
    this.windParticles = new WindParticles();
    this.scene.add(this.windParticles.points);

    window.addEventListener('resize', () => this.onResize());
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.onResize(), 150);
    });
  }

  public getAimYaw(): number {
    return this.camYaw;
  }

  public addOrbitDelta(deltaYaw: number, deltaPitch: number): void {
    this.camYaw += deltaYaw;
    this.camPitch = clamp(this.camPitch + deltaPitch, -1.25, 1.35);
    this.orbitIdleTimer = 0;
  }

  public snapCameraBehind(headingRad: number): void {
    this.camYaw = headingRad;
    this.camPitch = 0.25;
  }

  private onResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (!w || !h) return;
    if (w === this.lastWidth && h === this.lastHeight) return;
    this.lastWidth = w;
    this.lastHeight = h;
    const isLandscapePhone = w > h && h <= 520;
    this.camera.fov = isLandscapePhone ? 53 : 62;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public update(
    dt: number,
    timeSec: number,
    snapshot: PhysicsSnapshot,
    showSlider: boolean,
    isBocMode: boolean,
    windBlowDir: Vec3,
    windSpeed: number
  ): void {
    // Ensure canvas always matches container size after mobile rotation / fullscreen transitions
    this.onResize();
    // Animate aviation obstruction beacons
    const pulse = 1.4 + Math.sin(timeSec * 3.2) * 0.8;
    for (const b of this.env.beaconLights) {
      (b.material as THREE.MeshStandardMaterial).emissiveIntensity = pulse;
    }

    // Orient ground windsock into wind
    const windAngle = Math.atan2(windBlowDir.x, windBlowDir.z);
    const sockDroop = clamp(0.8 - windSpeed * 0.08, 0.05, 0.85);
    const flutter = Math.sin(timeSec * (4 + windSpeed * 0.9)) * 0.06 * Math.min(1, windSpeed / 4);

    const pivot = this.env.windsockGround.getObjectByName('sockPivot');
    if (pivot) {
      pivot.rotation.y = windAngle + flutter;
      pivot.rotation.x = sockDroop;
    }

    // Update canopy & jumper
    this.canopy.update(snapshot, showSlider, timeSec);
    const apexWorld = this.canopy.getApexWorldPosition();
    this.jumper.update(snapshot, apexWorld, timeSec, isBocMode);

    // Update wind dust particles
    this.windParticles.update(dt, snapshot.position, snapshot.windAtJumper);

    // 3rd-person GTA-style camera follow (noticeably closer on landscape phones)
    const isLandscapePhone = this.lastWidth > this.lastHeight && this.lastHeight <= 520;
    const distScale = isLandscapePhone ? 0.74 : 1.0;
    const targetDist =
      (snapshot.phase === 'PLATFORM'
        ? 4.6
        : snapshot.phase === 'FREEFALL'
          ? 5.8
          : snapshot.phase === 'CANOPY' || snapshot.phase === 'DEPLOYING'
            ? 10.6
            : 6.8) * distScale;

    this.camDist = lerp(this.camDist, targetDist, dt * 4);

    // Dynamic FOV from relative airspeed (+up to 9 deg at terminal / spiral)
    const baseFov = isLandscapePhone ? 53 : 62;
    const airSpd = Math.hypot(snapshot.airVelocity.x, snapshot.airVelocity.y, snapshot.airVelocity.z);
    const fovBoost = clamp((airSpd - 8) / 46, 0, 1) * 9.0;
    const nextFov = lerp(this.camera.fov, baseFov + fovBoost, clamp(dt * 4, 0, 1));
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    // GTA-style auto-follow: if user isn't actively dragging, smoothly swing behind moving/flying character
    this.orbitIdleTimer += dt;
    const horizSpeed = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
    const shouldFollow =
      this.orbitIdleTimer > 0.35 &&
      (snapshot.phase === 'FREEFALL' ||
        snapshot.phase === 'DEPLOYING' ||
        snapshot.phase === 'CANOPY' ||
        ((snapshot.phase === 'PLATFORM' || snapshot.phase === 'LANDED') && horizSpeed > 0.25));

    if (shouldFollow) {
      let targetHeading = snapshot.headingRad;
      if (snapshot.phase === 'CANOPY' || snapshot.phase === 'DEPLOYING') {
        // Lead camera slightly into turns so you can see where you're turning before the canopy finishes rotating!
        const turnLead = (snapshot.rightToggleDeflection - snapshot.leftToggleDeflection) * 0.42;
        targetHeading = snapshot.canopyHeadingRad - turnLead;
      }
      const diff = Math.atan2(
        Math.sin(targetHeading - this.camYaw),
        Math.cos(targetHeading - this.camYaw)
      );
      const followRate =
        snapshot.phase === 'CANOPY' && snapshot.canopyTime < 1.5
          ? 5.0
          : snapshot.phase === 'CANOPY' || snapshot.phase === 'DEPLOYING'
            ? 3.8
            : 3.2;
      this.camYaw += diff * Math.min(1, dt * followRate);
    }

    const lookHeight = snapshot.phase === 'CANOPY' ? 3.2 : 1.15;
    const desiredTarget = new THREE.Vector3(
      snapshot.position.x,
      snapshot.position.y + lookHeight,
      snapshot.position.z
    );
    this.camTarget.lerp(desiredTarget, clamp(dt * 14, 0, 1));

    const horizDist = Math.cos(this.camPitch) * this.camDist;
    const vertDist = Math.sin(this.camPitch) * this.camDist;

    const rawPosY = this.camTarget.y + vertDist;
    const clampedPosY = Math.max(0.42, rawPosY);

    // Punchy opening shock action (~0.6-0.75s): always felt on every opening,
    // faster & stronger with longer freefall delay.
    const delayIntensity = snapshot.staticLineAttached
      ? 0.42
      : clamp(0.55 + Math.max(0, snapshot.freefallTime - 0.5) * 0.45, 0.55, 1.85);
    const openingShock =
      snapshot.deployState === 'INFLATING'
        ? Math.sin(snapshot.inflationProgress * Math.PI) * (showSlider ? 0.65 : 1.7) * delayIntensity
        : 0;
    const burst =
      snapshot.deployState === 'INFLATING'
        ? Math.pow(Math.sin(clamp((snapshot.inflationProgress - 0.02) / 0.94, 0, 1) * Math.PI), 0.95)
        : snapshot.phase === 'CANOPY' && snapshot.canopyTime < 0.28
          ? (1 - snapshot.canopyTime / 0.28) * 0.45
          : 0;
    const burstScale = burst * delayIntensity * (showSlider ? 0.5 : 1.15);
    const shakeFreq = 44 + delayIntensity * 26;
    const shockJitterX = (Math.sin(timeSec * shakeFreq) * 0.44 + Math.sin(timeSec * 15) * 0.26) * burstScale;
    const shockJitterY = Math.cos(timeSec * (shakeFreq * 0.88)) * 0.28 * burstScale;
    const shockDropY = -openingShock * 1.55 + shockJitterY;

    const desiredPos = new THREE.Vector3(
      this.camTarget.x + Math.sin(this.camYaw) * (horizDist + openingShock * 1.5),
      clampedPosY,
      this.camTarget.z + Math.cos(this.camYaw) * (horizDist + openingShock * 1.5)
    );
    this.camPos.lerp(desiredPos, clamp(dt * (openingShock > 0.08 ? 22 : 14), 0, 1));

    const rotorAmp =
      snapshot.turbulenceLevel > 0.32 && (snapshot.phase === 'CANOPY' || snapshot.phase === 'FREEFALL')
        ? (snapshot.turbulenceLevel - 0.32) * 0.22
        : 0;
    const rotorShakeX = Math.sin(timeSec * 21) * rotorAmp;
    const rotorShakeY = Math.cos(timeSec * 17) * rotorAmp * 0.7;

    // When looking upward from the ground, tilt lookAt upward instead of stopping at ground level
    const lookTarget = this.camTarget.clone();
    lookTarget.y += (shockDropY + rotorShakeY) * 0.35;
    lookTarget.x += (shockJitterX + rotorShakeX) * 0.45;
    if (rawPosY < 0.42) {
      lookTarget.y += (0.42 - rawPosY) * 1.45;
    }

    this.camera.position.set(
      this.camPos.x + shockJitterX + rotorShakeX,
      Math.max(0.35, this.camPos.y + shockDropY + rotorShakeY),
      this.camPos.z
    );
    this.camera.lookAt(lookTarget);

    this.renderer.render(this.scene, this.camera);
  }
}
