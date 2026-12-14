import {
  add,
  clamp,
  dot,
  length,
  lerp,
  lerpAngleRad,
  lerpVec3,
  normalize,
  radToDeg,
  scale,
  sub,
  vec3,
  wrapAngleRad,
  type Vec3,
} from './math';
import type {
  ControlInput,
  CrashReason,
  DeployState,
  FlightPhase,
  LandingOutcome,
  PhysicsSnapshot,
  RigConfig,
  WindConfig,
} from './types';
import { ANTENNA_HEIGHT_M, getTowerHalfWidthAtY, WindField } from './wind';

/** Face +Z, toward the Zailiyskiy Alatau ridge. */
export const SPAWN_HEADING_RAD = Math.PI;

export const PLATFORM_HALF_X_M = 5.5; // 11.0m long T-platform
export const PLATFORM_HALF_Z_M = 0.75; // 1.5m wide (flush with tower top)
export const JUMPER_HEIGHT_M = 1.7;
const GRAVITY = 9.81;
const AIR_DENSITY = 1.15; // Slightly lower at ~700m Almaty steppe elevation
const JUMPER_MASS_KG = 82;

export class BaseJumpSimulation {
  public readonly windField: WindField;
  private rigConfig: RigConfig;

  private phase: FlightPhase = 'PLATFORM';
  private deployState: DeployState = 'PACKED';
  private landingOutcome: LandingOutcome = 'NONE';
  private crashReason: CrashReason = 'NONE';

  private position: Vec3 = vec3(0, ANTENNA_HEIGHT_M, 0);
  private velocity: Vec3 = vec3(0, 0, 0);
  private headingRad = 0; // 0 = -Z (North)
  private pitchRad = 0; // + = head up / arch, - = head down / track
  private rollRad = 0;

  private simTime = 0;
  private freefallTime = 0;
  private canopyTime = 0;
  private deployTimer = 0;
  private handReachTimer = 0;
  private autoPitchPending = false;
  private handOnPc = false;
  private waitingForJumpRelease = false;

  private pcPosition: Vec3 = vec3(0, ANTENNA_HEIGHT_M, 0);
  private pcVelocity: Vec3 = vec3(0, 0, 0);
  private pcDeployed = false;
  private pcHesitationTimer = 0;
  private lineTwistAngleRad = 0;

  private canopyPosition: Vec3 = vec3(0, ANTENNA_HEIGHT_M, 0);
  private canopyHeadingRad = 0;
  private canopyTurnRate = 0;
  private canopyPitchRad = 0;
  private canopyRollRad = 0;
  private prevBankMag = 0;
  private offHeadingRad = 0;
  private targetOffHeadingRad = 0;

  private inflationProgress = 0;
  private sliderProgress = 0; // 0 = at canopy, 1 = down at risers
  private collapseProgress = 0;
  private packTimer = 0;
  private canopyPacked = false;
  private togglesUnstowed = false;

  private leftToggleDeflection = 0;
  private rightToggleDeflection = 0;
  private frontRiserDeflection = 0;
  private rearRiserDeflection = 0;
  /** Builds while a toggle is buried against the opposite front riser. Deepens the spin. */
  private crossSpinBuild = 0;
  private stallLevel = 0;
  private stallWarning = false;
  private isStalled = false;
  private onPlatformEdge = false;
  private staticLineAttached = false;
  private staticLineRiggingTimer = 0;
  private staticLineAnchor: Vec3 = vec3(0, ANTENNA_HEIGHT_M + 0.8, 0);
  private static readonly STATIC_LINE_RIG_DURATION = 2.4;

  // Physical pendulum state for jumper swinging on the ~5m suspension lines
  private swingPitchRad = 0;
  private swingPitchVel = 0;
  private swingRollRad = 0;
  private swingRollVel = 0;
  private prevHorizAir = 0;
  private prevSymBrake = 0;
  private prevCanopyRoll = 0;
  private brakeSurgeLevel = 0;

  private static readonly FIXED_DT = 1 / 120;
  private fixedAccumulator = 0;
  private pendingJustPressed = false;
  private pendingJustReleased = false;
  private prevPos: Vec3 = vec3(0, ANTENNA_HEIGHT_M, 0);
  private prevCanopyPos: Vec3 = vec3(0, ANTENNA_HEIGHT_M, 0);
  private prevHeadingRad = 0;
  private prevPitchRad = 0;
  private prevRollRad = 0;
  private prevCanopyHeadingRad = 0;
  private prevCanopyPitchRad = 0;
  private prevCanopyRollRad = 0;
  private currentGForce = 1.0;
  private currentAoaRatio = 0;
  private currentCanopyAirspeed = 0;
  private pcInflation = 1.0;

  private lastWindSample = {
    wind: vec3(0, 0, 0),
    inShadow: false,
    turbulence: 0,
  };
  private canopyWindSample = {
    wind: vec3(0, 0, 0),
    inShadow: false,
    turbulence: 0,
  };

  constructor(rigConfig?: Partial<RigConfig>, windConfig?: Partial<WindConfig>) {
    this.rigConfig = {
      deploymentMethod: 'boc',
      sliderConfig: 'slider-off',
      pcSizeInches: 40,
      bridleLengthM: 2.9,
      ...rigConfig,
    };
    this.windField = new WindField({
      baseSpeedMs: 4.5,
      directionDeg: 0,
      gustStrength: 1.0,
      ...windConfig,
    });
    this.reset();
  }

  public setRigConfig(config: Partial<RigConfig>): void {
    this.rigConfig = { ...this.rigConfig, ...config };
    if (this.phase === 'PLATFORM') {
      this.handOnPc =
      this.rigConfig.deploymentMethod === 'hand-held' ||
      (this.rigConfig.deploymentMethod === 'static-line' && this.staticLineAttached);
      if (this.rigConfig.deploymentMethod !== 'static-line') {
        this.staticLineAttached = false;
        this.staticLineRiggingTimer = 0;
      }
    }
  }

  public getRigConfig(): RigConfig {
    return { ...this.rigConfig };
  }

  public reset(): void {
    this.phase = 'PLATFORM';
    this.deployState = 'PACKED';
    this.landingOutcome = 'NONE';
    this.crashReason = 'NONE';
    this.position = vec3(0, ANTENNA_HEIGHT_M, 0);
    this.velocity = vec3(0, 0, 0);
    this.headingRad = SPAWN_HEADING_RAD;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.freefallTime = 0;
    this.canopyTime = 0;
    this.deployTimer = 0;
    this.handReachTimer = 0;
    this.autoPitchPending = false;
    this.handOnPc =
      this.rigConfig.deploymentMethod === 'hand-held' ||
      (this.rigConfig.deploymentMethod === 'static-line' && this.staticLineAttached);
    this.waitingForJumpRelease = false;
    this.pcDeployed = false;
    this.pcHesitationTimer = 0;
    this.lineTwistAngleRad = 0;
    this.pcPosition = vec3(0, ANTENNA_HEIGHT_M, 0);
    this.pcVelocity = vec3(0, 0, 0);
    this.canopyPosition = vec3(0, ANTENNA_HEIGHT_M, 0);
    this.canopyHeadingRad = SPAWN_HEADING_RAD;
    this.canopyTurnRate = 0;
    this.canopyPitchRad = 0;
    this.canopyRollRad = 0;
    this.prevBankMag = 0;
    this.offHeadingRad = 0;
    this.targetOffHeadingRad = 0;
    this.inflationProgress = 0;
    this.sliderProgress = this.rigConfig.sliderConfig === 'slider-off' ? 1 : 0;
    this.collapseProgress = 0;
    this.packTimer = 0;
    this.canopyPacked = false;
    this.togglesUnstowed = false;
    this.leftToggleDeflection = 0;
    this.rightToggleDeflection = 0;
    this.frontRiserDeflection = 0;
    this.rearRiserDeflection = 0;
    this.crossSpinBuild = 0;
    this.stallLevel = 0;
    this.stallWarning = false;
    this.isStalled = false;
    this.onPlatformEdge = false;
    this.staticLineAttached = false;
    this.staticLineRiggingTimer = 0;
    this.staticLineAnchor = vec3(0, ANTENNA_HEIGHT_M + 0.8, 0);
    this.swingPitchRad = 0;
    this.swingPitchVel = 0;
    this.swingRollRad = 0;
    this.swingRollVel = 0;
    this.prevHorizAir = 0;
    this.prevSymBrake = 0;
    this.prevCanopyRoll = 0;
    this.brakeSurgeLevel = 0;
    this.fixedAccumulator = 0;
    this.pendingJustPressed = false;
    this.pendingJustReleased = false;
    this.prevPos = { ...this.position };
    this.prevCanopyPos = { ...this.canopyPosition };
    this.prevHeadingRad = this.headingRad;
    this.prevPitchRad = this.pitchRad;
    this.prevRollRad = this.rollRad;
    this.prevCanopyHeadingRad = this.canopyHeadingRad;
    this.prevCanopyPitchRad = this.canopyPitchRad;
    this.prevCanopyRollRad = this.canopyRollRad;
    this.currentGForce = 1.0;
    this.currentAoaRatio = 0;
    this.currentCanopyAirspeed = 0;
    this.pcInflation = 1.0;
  }

  public step(dt: number, input: ControlInput): void {
    const frameDt = clamp(dt, 0, 0.05);
    this.fixedAccumulator += frameDt;
    if (input.actionJustPressed) this.pendingJustPressed = true;
    if (input.actionJustReleased) this.pendingJustReleased = true;

    const maxSubSteps = 8;
    let steps = 0;
    while (this.fixedAccumulator >= BaseJumpSimulation.FIXED_DT && steps < maxSubSteps) {
      this.prevPos = { ...this.position };
      this.prevCanopyPos = { ...this.canopyPosition };
      this.prevHeadingRad = this.headingRad;
      this.prevPitchRad = this.pitchRad;
      this.prevRollRad = this.rollRad;
      this.prevCanopyHeadingRad = this.canopyHeadingRad;
      this.prevCanopyPitchRad = this.canopyPitchRad;
      this.prevCanopyRollRad = this.canopyRollRad;

      const subInput: ControlInput = {
        ...input,
        actionJustPressed: this.pendingJustPressed,
        actionJustReleased: this.pendingJustReleased,
      };
      this.pendingJustPressed = false;
      this.pendingJustReleased = false;
      this.stepFixed(BaseJumpSimulation.FIXED_DT, subInput);
      this.fixedAccumulator -= BaseJumpSimulation.FIXED_DT;
      steps++;
    }
  }

  private stepFixed(dt: number, input: ControlInput): void {
    this.simTime += dt;
    this.lastWindSample = this.windField.sample(this.position, this.simTime);
    this.canopyWindSample = this.windField.sample(this.canopyPosition, this.simTime);

    switch (this.phase) {
      case 'PLATFORM':
        this.stepPlatform(dt, input);
        break;
      case 'FREEFALL':
        this.stepFreefall(dt, input);
        break;
      case 'DEPLOYING':
        this.stepDeploying(dt, input);
        break;
      case 'CANOPY':
        this.stepCanopy(dt, input);
        break;
      case 'LANDED':
      case 'CRASHED':
        this.stepPostLanding(dt, input);
        break;
    }
  }

  private forwardXZ(yaw: number): Vec3 {
    return { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
  }

  private rightXZ(yaw: number): Vec3 {
    return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  }

  private stepPlatform(dt: number, input: ControlInput): void {
    // Handle 4.5s kneeling static-line rigging sequence (anchor rope + breakcord to bridle)
    if (this.staticLineRiggingTimer > 0) {
      this.staticLineRiggingTimer = Math.max(0, this.staticLineRiggingTimer - dt);
      this.velocity = vec3(0, 0, 0);
      this.position.y = ANTENNA_HEIGHT_M;
      this.onPlatformEdge = true;
      if (this.staticLineRiggingTimer <= 0) {
        this.staticLineAttached = true;
        this.staticLineAnchor = vec3(
          clamp(this.position.x, -PLATFORM_HALF_X_M, PLATFORM_HALF_X_M),
          ANTENNA_HEIGHT_M + 0.85,
          clamp(this.position.z, -PLATFORM_HALF_Z_M, PLATFORM_HALF_Z_M)
        );
        this.handOnPc = true;
      }
      this.pcPosition = add(this.position, vec3(0, 1.0, 0));
      this.canopyPosition = vec3(this.position.x, this.position.y + 1.0, this.position.z);
      return;
    }

    const fwd = this.forwardXZ(input.aimYaw);
    const right = this.rightXZ(input.aimYaw);

    const walkSpeed = 2.6;
    const moveDir = this.staticLineAttached
      ? vec3(0, 0, 0)
      : add(scale(fwd, input.moveY), scale(right, input.moveX));
    const moveLen = length(moveDir);
    const normMove = moveLen > 1 ? scale(moveDir, 1 / moveLen) : moveDir;

    if (!this.staticLineAttached) {
      this.position.x = clamp(
        this.position.x + normMove.x * walkSpeed * dt,
        -PLATFORM_HALF_X_M,
        PLATFORM_HALF_X_M
      );
      this.position.z = clamp(
        this.position.z + normMove.z * walkSpeed * dt,
        -PLATFORM_HALF_Z_M,
        PLATFORM_HALF_Z_M
      );
    }
    this.position.y = ANTENNA_HEIGHT_M;
    this.velocity = {
      x: normMove.x * walkSpeed,
      y: 0,
      z: normMove.z * walkSpeed,
    };
    this.handOnPc =
      this.rigConfig.deploymentMethod === 'hand-held' ||
      (this.rigConfig.deploymentMethod === 'static-line' && this.staticLineAttached);

    if (moveLen > 0.08) {
      this.headingRad = Math.atan2(-normMove.x, -normMove.z);
    } else {
      this.headingRad = input.aimYaw;
    }

    const nearEdgeX = Math.abs(this.position.x) > PLATFORM_HALF_X_M - 0.55;
    const nearEdgeZ = Math.abs(this.position.z) > PLATFORM_HALF_Z_M - 0.42;
    this.onPlatformEdge = nearEdgeX || nearEdgeZ;

    this.pcPosition = add(this.position, vec3(0, 1.0, 0));
    this.canopyPosition = vec3(this.position.x, this.position.y + 1.0, this.position.z);

    if (input.actionJustPressed && this.onPlatformEdge) {
      // In Static Line mode, first press starts 2.4s kneeling rigging at the exit anchor; second press jumps!
      if (this.rigConfig.deploymentMethod === 'static-line' && !this.staticLineAttached) {
        this.staticLineRiggingTimer = BaseJumpSimulation.STATIC_LINE_RIG_DURATION;
        return;
      }

      // Push off from the platform edge in the direction the jumper is facing
      const jumpDir = this.forwardXZ(this.headingRad);
      const outX = nearEdgeX ? Math.sign(this.position.x) * 0.4 : 0;
      const outZ = nearEdgeZ ? Math.sign(this.position.z) * 0.4 : 0;
      const launchDir = normalize({
        x: jumpDir.x + outX,
        y: 0,
        z: jumpDir.z + outZ,
      });

      const runSpeed = moveLen > 0.2 ? 1.4 : 0;
      this.velocity = {
        x: launchDir.x * (3.8 + runSpeed),
        y: 0.45, // realistic step-off push over the rail (immediate gravity acceleration)
        z: launchDir.z * (3.8 + runSpeed),
      };
      // Step slightly past rail so we don't immediately clip platform
      this.position.x += launchDir.x * 0.55;
      this.position.z += launchDir.z * 0.55;
      this.position.y = ANTENNA_HEIGHT_M + 0.15;

      this.pitchRad = -0.15; // slight forward pitch on exit
      this.phase = 'FREEFALL';
      this.freefallTime = 0;
      this.waitingForJumpRelease = input.actionHeld;
      this.handOnPc =
      this.rigConfig.deploymentMethod === 'hand-held' ||
      (this.rigConfig.deploymentMethod === 'static-line' && this.staticLineAttached);
    }
  }

  private stepFreefall(dt: number, input: ControlInput): void {
    this.freefallTime += dt;

    // Relative airspeed (needed first to compute aerodynamic control authority)
    const airVel = sub(this.velocity, this.lastWindSample.wind);
    const speed = length(airVel);
    const fwd = this.forwardXZ(this.headingRad);

    // Aerodynamic control authority scales with airflow speed (~minimal in first 1.5-2s, stronger by 3s+)
    const airAuthority = clamp((speed - 5.0) / 22.0, 0.08, 1.0);

    // Body attitude control: minimal yaw/roll at low speed; can pitch head-down if holding W
    const minPitch = -2.15; // full head-down possible
    const maxPitch = 0.25; // clean belly arch, never tipping feet-down
    const naturalPitchTorque = -0.08;
    const pitchRate = 0.65 + airAuthority * 1.35;
    this.pitchRad = clamp(
      this.pitchRad + (naturalPitchTorque - input.moveY * pitchRate) * dt,
      minPitch,
      maxPitch
    );
    // Left/Right input tilts (banks) the body in freefall; heading only begins to carve after ~1.5s
    // and scales up with airspeed.
    const targetRoll = -input.moveX * 0.65 * clamp(0.45 + airAuthority * 0.55, 0.45, 1.0);
    this.rollRad = clamp(lerp(this.rollRad, targetRoll, dt * 4.2), -0.78, 0.78);
    const turnDelayGate = clamp((this.freefallTime - 1.5) / 1.5, 0, 1);
    const speedTurnScale = clamp((speed - 12.0) / 26.0, 0, 1);
    this.headingRad = wrapAngleRad(this.headingRad + this.rollRad * 1.25 * turnDelayGate * speedTurnScale * dt);

    // Realistic AoA-driven freefall aerodynamics:
    // - Belly-to-earth (arch): A=0.66 m², Cd~0.78 -> ~52-55 m/s terminal
    // - Tracking: pitched forward -> higher Cl (L/D up to ~1.25), lower sink
    // - Steep/head-down or excessive AoA: tracking stall & roll/pitch instability
    const horizAirSpd = Math.sqrt(airVel.x * airVel.x + airVel.z * airVel.z);
    const airDiveAngle = Math.atan2(-airVel.y, Math.max(1.0, horizAirSpd));
    const headDownFactor = clamp((-this.pitchRad - 1.15) / 1.0, 0, 1);
    const trackAmount = clamp((-this.pitchRad - 0.25) / 0.72, 0, 1) * (1 - headDownFactor * 0.78);
    const trackAoA = clamp(airDiveAngle - (-this.pitchRad * 0.58), -0.45, 1.35);
    const trackStall =
      trackAmount > 0.35
        ? clamp((Math.abs(this.rollRad) - 0.68) / 0.35 + Math.max(0, -this.pitchRad - 1.5) * 0.9, 0, 1)
        : 0;

    const area = lerp(0.66, 0.36, headDownFactor);
    const cd = (0.78 - trackAmount * 0.28 + trackStall * 0.16) * (1 - headDownFactor * 0.28);
    const cl = trackAmount * clamp(0.35 + trackAoA * 0.42, 0.1, 0.64) * (1 - trackStall * 0.75);
    const q = 0.5 * AIR_DENSITY * speed * speed * area;

    if (speed > 0.1) {
      const airDir = normalize(airVel);
      const dragDir = scale(airDir, -1);
      const dragForce = scale(dragDir, q * cd);
      // Lift perpendicular to airflow in the forward-up plane
      const liftDir = normalize(add(scale(fwd, 0.86), vec3(0, 0.50, 0)));
      const liftForce = scale(liftDir, q * cl);
      const accel = add(scale(add(dragForce, liftForce), 1 / JUMPER_MASS_KG), vec3(0, -GRAVITY, 0));
      this.velocity = add(this.velocity, scale(accel, dt));
    } else {
      this.velocity.y -= GRAVITY * dt;
    }

    this.position = add(this.position, scale(this.velocity, dt));
    this.pcPosition = add(this.position, vec3(0, 0.9, 0));
    this.canopyPosition = vec3(this.position.x, this.position.y + 0.9, this.position.z);

    // Wait for the jump button to be released before listening for PC pitch input
    if (this.waitingForJumpRelease) {
      if (!input.actionHeld) {
        this.waitingForJumpRelease = false;
      }
      this.checkCollisions();
      return;
    }

    // Check deployment triggers
    if (this.rigConfig.deploymentMethod === 'static-line') {
      // Static-line triggers when distance from exit anchor reaches bridle length
      const staticDist = length(sub(this.position, this.staticLineAnchor));
      if (staticDist >= this.rigConfig.bridleLengthM || this.freefallTime >= 0.85) {
        this.beginDeployment('LINE_STRETCH');
      }
    } else if (this.rigConfig.deploymentMethod === 'hand-held') {
      this.handOnPc = true;
      if (input.actionJustPressed && !this.autoPitchPending) {
        // Tiny windup (~0.14s) then throw PC out to the right and slightly forward
        this.autoPitchPending = true;
        this.handReachTimer = 0;
      }
      if (this.autoPitchPending) {
        this.handReachTimer += dt;
        if (this.handReachTimer >= 0.14) {
          this.autoPitchPending = false;
          this.beginDeployment('PC_PITCH');
        }
      }
    } else {
      // BOC: any press (even a quick tap) commits to ~0.48s reach-and-grab before pitching;
      // holding keeps PC in hand after grab until released.
      if (input.actionJustPressed && this.deployState !== 'HAND_REACH') {
        this.deployState = 'HAND_REACH';
        this.handOnPc = true;
        this.handReachTimer = 0;
      }
      if (this.deployState === 'HAND_REACH') {
        this.handReachTimer += dt;
        if (this.handReachTimer >= 0.48 && !input.actionHeld) {
          this.beginDeployment('PC_PITCH');
        }
      }
    }

    this.checkCollisions();
  }

  private beginDeployment(initialState: DeployState): void {
    this.phase = 'DEPLOYING';
    this.deployState = initialState;
    this.deployTimer = 0;
    this.handOnPc = false;
    this.pcDeployed = true;

    const fwd = this.forwardXZ(this.headingRad);
    const right = this.rightXZ(this.headingRad);
    // Throw PC out to the right and slightly forward (~115 deg from rear longitudinal body axis)
    const relThrow = vec3(right.x * 5.0 + fwd.x * 2.3, 2.3, right.z * 5.0 + fwd.z * 2.3);
    this.pcPosition = add(
      this.position,
      vec3(right.x * 0.48 + fwd.x * 0.22, 0.92, right.z * 0.48 + fwd.z * 0.22)
    );
    this.pcVelocity = add(this.velocity, relThrow);

    // Burble check: wake behind jumper points strictly opposite v_air
    const airVel = sub(this.velocity, this.lastWindSample.wind);
    const airSpd = length(airVel);
    this.pcHesitationTimer = 0;
    if (initialState === 'PC_PITCH' && this.rigConfig.deploymentMethod === 'boc' && airSpd > 6) {
      const burbleDir = normalize(scale(airVel, -1));
      const throwAlign = dot(normalize(relThrow), burbleDir);
      const unstablePose = Math.abs(this.rollRad) > 0.42 || this.pitchRad < -1.15;
      if (unstablePose || throwAlign > 0.65) {
        this.pcHesitationTimer = clamp(0.55 + Math.abs(this.rollRad) * 0.7, 0.55, 1.35);
      }
    }

    // Calculate realistic off-heading based on body roll asymmetry, slider mode & short-delay slider risk
    const isSliderOff = this.rigConfig.sliderConfig === 'slider-off';
    this.targetOffHeadingRad = this.computeTargetOffHeading(isSliderOff, right);
    this.offHeadingRad = 0;
    this.canopyHeadingRad = this.headingRad;
    this.sliderProgress = isSliderOff ? 1 : 0;
    this.inflationProgress = 0;
  }

  private computeTargetOffHeading(isSliderOff: boolean, right: Vec3): number {
    const shortSliderRisk =
      !isSliderOff && !this.staticLineAttached && this.freefallTime < 4.0
        ? clamp((4.0 - this.freefallTime) / 3.0, 0, 1)
        : 0;
    const bodyStraight = Math.abs(this.rollRad) < 0.08;
    const rollScale = isSliderOff ? 2.1 : bodyStraight ? 0.45 : 0.7 + shortSliderRisk * 2.2;
    const jitterScale = isSliderOff ? 0.55 : bodyStraight ? 0.14 : 0.18 + shortSliderRisk * 0.85;
    const rollAsym = this.rollRad * rollScale;
    const crossWind = dot(this.lastWindSample.wind, right);
    const randomJitter = ((Math.sin(this.simTime * 37.3) + Math.cos(this.simTime * 19.1)) * 0.5) * jitterScale;
    return clamp(rollAsym + crossWind * 0.03 + randomJitter, -Math.PI * 0.95, Math.PI * 0.95);
  }

  private stepDeploying(dt: number, input: ControlInput): void {
    this.deployTimer += dt;
    const isSliderOff = this.rigConfig.sliderConfig === 'slider-off';

    // Airspeed at jumper drives how fast the 46" PC extracts bridle, lines, and inflates the canopy!
    // Higher freefall delay = higher airspeed = faster extraction in seconds, larger vertical distance covered.
    const jumperAirSpeed = length(sub(this.velocity, this.lastWindSample.wind));
    const speedFactor = clamp(jumperAirSpeed / 22.0, 0.45, 2.0);

    // Update PC drag relative to air (starts folded with low drag, fills as bridle stretches taut)
    const pcAirVel = sub(this.pcVelocity, this.lastWindSample.wind);
    const pcSpeed = length(pcAirVel);
    const offsetNow = sub(this.pcPosition, this.position);
    const distNow = length(offsetNow);
    const bridleMax = this.rigConfig.bridleLengthM;
    if (pcSpeed > 0.05) {
      const pcFill =
        this.deployState === 'PC_PITCH'
          ? 0.22
          : this.deployState === 'BRIDLE_STRETCH'
            ? clamp(distNow / Math.max(0.5, bridleMax), 0.28, 1.0)
            : 1.0;
      const pcDrag = scale(normalize(pcAirVel), -0.5 * AIR_DENSITY * pcSpeed * pcSpeed * 0.95 * pcFill);
      this.pcVelocity = add(this.pcVelocity, scale(pcDrag, dt / 0.85));
    }
    this.pcVelocity.y -= GRAVITY * 0.35 * dt;
    this.pcPosition = add(this.pcPosition, scale(this.pcVelocity, dt));

    const lineLength = 6.2; // proportional line length for 6.5m canopy span

    if (this.deployState === 'PC_PITCH' || this.deployState === 'BRIDLE_STRETCH') {
      // Jumper is still in freefall until line stretch: allow body tilt/pitch (affects off-heading & line twist)
      const airAuthority = clamp((jumperAirSpeed - 5.0) / 22.0, 0.08, 1.0);
      this.pitchRad = clamp(this.pitchRad - input.moveY * (0.5 + airAuthority) * dt, -1.8, 0.25);
      const targetRoll = -input.moveX * 0.65 * clamp(0.45 + airAuthority * 0.55, 0.45, 1.0);
      this.rollRad = clamp(lerp(this.rollRad, targetRoll, dt * 4.2), -0.78, 0.78);
    }

    if (this.deployState === 'PC_PITCH') {
      if (this.pcHesitationTimer > 0) {
        // PC caught in jumper's burble wake behind back: stays near wake until timer expires or pose levels
        this.pcHesitationTimer = Math.max(0, this.pcHesitationTimer - dt * (Math.abs(this.rollRad) < 0.22 ? 1.8 : 1.0));
        this.pcPosition = lerpVec3(this.pcPosition, add(this.position, vec3(0, 1.15, 0)), dt * 4);
      }
      const burbleDuration = 0.38 / clamp(speedFactor, 0.65, 1.55);
      this.applyFreefallGravityAndDrag(dt, 1.0);
      const rigOrigin = add(this.position, vec3(0, 0.9, 0));
      const pitchOffset = sub(this.pcPosition, rigOrigin);
      if (length(pitchOffset) > bridleMax) {
        this.pcPosition = add(rigOrigin, scale(normalize(pitchOffset), bridleMax));
      }
      if (this.pcHesitationTimer <= 0 && this.deployTimer >= burbleDuration) {
        this.deployState = 'BRIDLE_STRETCH';
        this.deployTimer = 0;
      }
    } else if (this.deployState === 'BRIDLE_STRETCH') {
      this.applyFreefallGravityAndDrag(dt, 1.08);
      const rigOrigin = add(this.position, vec3(0, 0.9, 0));
      const offset = sub(this.pcPosition, rigOrigin);
      const dist = length(offset);
      if (dist > bridleMax) {
        this.pcPosition = add(rigOrigin, scale(normalize(offset), bridleMax));
      }
      const bridleDuration = 0.52 / speedFactor;
      if ((this.deployTimer >= bridleDuration && dist >= bridleMax * 0.88) || this.deployTimer >= bridleDuration * 1.4) {
        // Re-evaluate off-heading from body roll right as lines begin to stretch
        const right = this.rightXZ(this.headingRad);
        this.targetOffHeadingRad = this.computeTargetOffHeading(isSliderOff, right);
        this.deployState = 'LINE_STRETCH';
        this.deployTimer = 0;
      }
    } else if (this.deployState === 'LINE_STRETCH') {
      // Heavy packed canopy extracts & falls with momentum while lines unspool
      const lineDuration = 0.56 / speedFactor;
      const lineT = clamp(this.deployTimer / lineDuration, 0, 1);
      this.applyFreefallGravityAndDrag(dt, 1.28);
      this.canopyPosition = lerpVec3(
        add(this.position, vec3(0, 1.2, 0)),
        add(this.position, vec3(0, lineLength, 0)),
        Math.pow(lineT, 0.85)
      );
      this.pcPosition = add(this.canopyPosition, vec3(0, bridleMax * 0.85, 0));
      if (lineT >= 1) {
        this.deployState = 'INFLATING';
        this.deployTimer = 0;
        // Opening pendulum kick: always present, scaling up with airspeed/delay on slider-off openings
        const rawSpeedKick = this.staticLineAttached
          ? 0.38
          : clamp(0.45 + Math.max(0, jumperAirSpeed - 8.0) / 16.0, 0.45, 1.75);
        const speedKick = rawSpeedKick * (isSliderOff ? 1.15 : 0.65);
        this.swingPitchVel = (1.65 - this.pitchRad * 2.35) * speedKick;
        this.swingRollVel = (-this.rollRad * 3.4 - this.targetOffHeadingRad * 1.55) * speedKick;
        this.prevHorizAir = jumperAirSpeed;

        // Line twists on slider-up openings: much higher risk on <4s delays unless body is perfectly straight
        const bodyStraight = Math.abs(this.rollRad) < 0.08;
        const shortDelaySlider = !isSliderOff && !this.staticLineAttached && this.freefallTime < 4.0;
        const twistRollThresh = shortDelaySlider ? 0.14 : 0.38;
        const twistOffThresh = shortDelaySlider ? 0.72 : 1.15;
        if (!isSliderOff && !bodyStraight && (Math.abs(this.rollRad) > twistRollThresh || Math.abs(this.targetOffHeadingRad) > twistOffThresh)) {
          const twistSign = this.rollRad !== 0 ? Math.sign(this.rollRad) : Math.sign(this.targetOffHeadingRad);
          const twistMag = clamp(Math.abs(this.rollRad) * 1.8 + Math.abs(this.targetOffHeadingRad) * 0.55, 1.0, 2.5);
          this.lineTwistAngleRad = twistSign * twistMag * Math.PI * 2;
        } else {
          this.lineTwistAngleRad = 0;
        }
      }
    } else if (this.deployState === 'INFLATING') {
      // Slider-off snaps open (~0.6-0.9s); slider-up depends on airspeed:
      // ~2.5-3.0s on static-line/low speed, ~2.0-2.5s medium, ~1.5s at 6-7s terminal speed
      const inflateDuration = isSliderOff
        ? 0.72 / clamp(speedFactor, 0.7, 1.45)
        : 1.85 / clamp(speedFactor, 0.68, 1.25);
      const t = clamp(this.deployTimer / inflateDuration, 0, 1);
      const popCurve = isSliderOff ? 1 - Math.pow(1 - t, 2.6) : Math.pow(t, 1.45);
      this.inflationProgress = popCurve;

      if (!isSliderOff) {
        // Slider hesitates at the top during snivel, then accelerates down the lines
        const sNorm = clamp((t - 0.22) / 0.75, 0, 1);
        this.sliderProgress = Math.pow(sNorm, 1.75);
      } else {
        this.sliderProgress = 1;
      }

      // Off-heading develops during inflation
      this.offHeadingRad = lerp(0, this.targetOffHeadingRad, Math.pow(t, 0.7));
      this.canopyHeadingRad = wrapAngleRad(this.headingRad + this.offHeadingRad);

      // Force-integrated A(t), Cd(t), Cl(t) canopy inflation
      const fwd = this.forwardXZ(this.canopyHeadingRad);
      const infAirVel = sub(this.velocity, this.canopyWindSample.wind);
      const infSpeed = length(infAirVel);
      const areaT = lerp(3.2, 24.7, popCurve);
      const cdT = lerp(0.88, 0.29, popCurve);
      const clT = popCurve * 0.64;
      const qInf = 0.5 * AIR_DENSITY * infSpeed * infSpeed * areaT;
      if (infSpeed > 0.1) {
        const infDir = normalize(infAirVel);
        const dragInf = scale(infDir, -qInf * cdT);
        const perpInfUp = normalize({
          x: -infDir.x * infDir.y,
          y: Math.max(0.25, Math.sqrt(infDir.x * infDir.x + infDir.z * infDir.z)),
          z: -infDir.z * infDir.y,
        });
        const liftInf = scale(perpInfUp, qInf * clT);
        // Gentle initial forward surge on opening (brakes stowed -> slow forward speed at OPEN)
        const driveInf = scale(fwd, popCurve * 170);
        const fwdInfAir = dot(infAirVel, fwd);
        const fwdBoost = fwdInfAir < 2.2 ? scale(fwd, (2.2 - fwdInfAir) * 85 * popCurve) : vec3(0, 0, 0);
        const accelInf = add(
          scale(add(add(dragInf, liftInf), add(driveInf, fwdBoost)), 1 / JUMPER_MASS_KG),
          vec3(0, -GRAVITY, 0)
        );
        this.currentGForce = clamp(length(add(accelInf, vec3(0, GRAVITY, 0))) / GRAVITY, 0.2, 6.0);
        this.currentCanopyAirspeed = infSpeed;
        this.velocity = add(this.velocity, scale(accelInf, dt));
      } else {
        this.velocity.y -= GRAVITY * dt;
      }

      this.position = add(this.position, scale(this.velocity, dt));

      // Body & canopy share the exact same pendulum line vector so all lines stay equal length!
      this.stepLinePendulum(dt, 0, popCurve * 0.35, 0);
      const totalPitch = clamp(this.swingPitchRad, -0.65, 0.65);
      const totalRoll = clamp(this.swingRollRad, -0.75, 0.75);
      this.pitchRad = totalPitch;
      this.rollRad = totalRoll;
      this.canopyPitchRad = totalPitch;
      this.canopyRollRad = totalRoll;
      this.headingRad = lerpAngleRad(this.headingRad, wrapAngleRad(this.canopyHeadingRad - this.lineTwistAngleRad), dt * 6);

      const lineHeight = 6.4;
      this.canopyPosition = add(
        this.position,
        this.rotateLineUp(lineHeight, totalPitch, this.canopyHeadingRad, totalRoll)
      );
      if (this.deployTimer < dt * 2) {
        this.pcPosition = add(this.canopyPosition, vec3(-fwd.x * 0.8, bridleMax * 0.7, -fwd.z * 0.8));
        this.pcVelocity = { ...this.velocity };
      }
      this.stepTrailingPilotChute(dt, false);

      // Toggles are active immediately upon opening
      if (t >= 1) {
        this.deployState = 'OPEN';
        this.phase = 'CANOPY';
        this.canopyTime = 0;
        this.togglesUnstowed = true;
      }
    }

    this.checkCollisions();
  }

  private rotateLineUp(len: number, pitch: number, yaw: number, roll: number): Vec3 {
    // Matches Three.js Euler 'YXZ' applied to (0, len, 0):
    // First Z (roll): (-len*sin(roll), len*cos(roll), 0)
    const x1 = -len * Math.sin(roll);
    const y1 = len * Math.cos(roll);
    // Then X (pitch):
    const y2 = y1 * Math.cos(pitch);
    const z2 = y1 * Math.sin(pitch);
    // Then Y (yaw):
    return {
      x: x1 * Math.cos(yaw) + z2 * Math.sin(yaw),
      y: y2,
      z: -x1 * Math.sin(yaw) + z2 * Math.cos(yaw),
    };
  }

  private stepTrailingPilotChute(dt: number, isStalled: boolean): void {
    const canopyApex = add(this.canopyPosition, vec3(0, 0.35, 0));
    const bridleMax = this.rigConfig.bridleLengthM;
    const pcAirVel = sub(this.pcVelocity, this.canopyWindSample.wind);
    const pcAirSpeed = length(pcAirVel);

    // PC pressurization drops in canopy wake / turns / stalls
    const targetInfl = clamp((pcAirSpeed - 3.0) / 6.5, 0.22, 1.0) * (isStalled ? 0.45 : 1.0);
    this.pcInflation = lerp(this.pcInflation, targetInfl, dt * 4.5);

    const pcArea = 0.82 * (0.35 + 0.65 * this.pcInflation);
    const pcDrag =
      pcAirSpeed > 0.05
        ? scale(normalize(pcAirVel), -0.5 * AIR_DENSITY * pcAirSpeed * pcAirSpeed * pcArea * 1.15)
        : vec3(0, 0, 0);

    const flutterAmp = (1.6 + Math.abs(this.canopyTurnRate) * 2.2 + (isStalled ? 2.6 : 0)) * (1.2 - this.pcInflation * 0.4);
    const flutterVec = vec3(
      Math.sin(this.simTime * 7.3) * flutterAmp,
      Math.cos(this.simTime * 5.9) * flutterAmp * 0.6,
      Math.sin(this.simTime * 6.1 + 1.4) * flutterAmp
    );

    const pcAccel = add(scale(pcDrag, 1 / 0.85), add(flutterVec, vec3(0, -GRAVITY * 0.45, 0)));
    this.pcVelocity = add(this.pcVelocity, scale(pcAccel, dt));
    this.pcPosition = add(this.pcPosition, scale(this.pcVelocity, dt));

    const offset = sub(this.pcPosition, canopyApex);
    const dist = length(offset);
    if (dist > bridleMax) {
      const dir = normalize(offset);
      this.pcPosition = add(canopyApex, scale(dir, bridleMax));
      const relV = sub(this.pcVelocity, this.velocity);
      const outward = dot(relV, dir);
      if (outward > 0) {
        this.pcVelocity = sub(this.pcVelocity, scale(dir, outward * 1.05));
      }
    }
  }

  private stepLinePendulum(dt: number, forwardAccelForce: number, turnRollDrive: number, gustTorque: number): void {
    // Realistic underdamped pendulum on ~6.4m lines: natural counter-swing overshoot when releasing turns/brakes
    const k = 9.5;
    const damping = 2.05;

    const pitchAccel = -k * this.swingPitchRad - damping * this.swingPitchVel - forwardAccelForce;
    this.swingPitchVel += pitchAccel * dt;
    this.swingPitchRad += this.swingPitchVel * dt;

    const rollAccel = -k * this.swingRollRad - damping * this.swingRollVel - turnRollDrive * 1.3 + gustTorque;
    this.swingRollVel += rollAccel * dt;
    this.swingRollRad += this.swingRollVel * dt;
  }

  private applyFreefallGravityAndDrag(dt: number, dragMult: number): void {
    const airVel = sub(this.velocity, this.lastWindSample.wind);
    const speed = length(airVel);
    if (speed > 0.1) {
      const drag = scale(normalize(airVel), -0.5 * AIR_DENSITY * speed * speed * 0.75 * dragMult);
      const accel = add(scale(drag, 1 / JUMPER_MASS_KG), vec3(0, -GRAVITY, 0));
      this.velocity = add(this.velocity, scale(accel, dt));
    } else {
      this.velocity.y -= GRAVITY * dt;
    }
    this.position = add(this.position, scale(this.velocity, dt));
    this.canopyPosition = add(this.position, vec3(0, 1.0, 0));
  }

  private stepCanopy(dt: number, input: ControlInput): void {
    this.canopyTime += dt;
    this.togglesUnstowed = true;

    let leftBrake = Math.max(0, input.leftControl);
    let rightBrake = Math.max(0, input.rightControl);
    const frontLeft = Math.max(0, -input.leftControl);
    const frontRight = Math.max(0, -input.rightControl);
    const frontSym = (frontLeft + frontRight) * 0.5;
    const frontTurn = frontRight - frontLeft; // >0 = turn right on right front riser

    // Line twist handling (slider-up only): toggles are locked; A/D automatically steer via Rear Risers;
    // when NOT steering on rear risers, jumper automatically kicks & untwists lines over time!
    const hasTwist = Math.abs(this.lineTwistAngleRad) > 0.35;
    let rearTurn = 0;
    let rearSym = 0;
    if (hasTwist) {
      rearTurn = rightBrake - leftBrake;
      rearSym = Math.abs(rearTurn) * 0.5;
      if (Math.abs(rearTurn) < 0.08) {
        const unwindStep = 4.2 * dt;
        if (Math.abs(this.lineTwistAngleRad) <= unwindStep) {
          this.lineTwistAngleRad = 0;
        } else {
          this.lineTwistAngleRad -= Math.sign(this.lineTwistAngleRad) * unwindStep;
        }
      }
      leftBrake = 0;
      rightBrake = 0;
    } else {
      this.lineTwistAngleRad = 0;
    }

    // Symmetrical flare / deep brakes (preserve differential if S + A/D braked turn is active)
    if (!hasTwist && input.flareControl > 0) {
      if (leftBrake > rightBrake + 0.05) {
        leftBrake = Math.max(leftBrake, 0.92);
        rightBrake = Math.max(rightBrake, 0.52);
      } else if (rightBrake > leftBrake + 0.05) {
        rightBrake = Math.max(rightBrake, 0.92);
        leftBrake = Math.max(leftBrake, 0.52);
      } else {
        leftBrake = Math.max(leftBrake, input.flareControl);
        rightBrake = Math.max(rightBrake, input.flareControl);
      }
    }

    this.leftToggleDeflection = lerp(
      this.leftToggleDeflection,
      leftBrake,
      dt * (leftBrake > this.leftToggleDeflection ? 3.1 : 4.2)
    );
    this.rightToggleDeflection = lerp(
      this.rightToggleDeflection,
      rightBrake,
      dt * (rightBrake > this.rightToggleDeflection ? 3.1 : 4.2)
    );
    // Smooth release on front risers (no abrupt snap when transitioning to brakes)
    this.frontRiserDeflection = lerp(this.frontRiserDeflection, frontSym, frontSym > this.frontRiserDeflection ? dt * 6.5 : dt * 4.5);
    this.rearRiserDeflection = lerp(this.rearRiserDeflection, rearSym, dt * 6.0);

    const symBrake = Math.min(this.leftToggleDeflection, this.rightToggleDeflection);
    const avgBrake = (this.leftToggleDeflection + this.rightToggleDeflection) * 0.5;
    const isBrakedTurn = symBrake > 0.30 && Math.abs(this.rightToggleDeflection - this.leftToggleDeflection) > 0.08;

    // One toggle buried + the opposite front riser twists the wing:
    // braked side drags, front-riser side dives. That is a flat spin with sink,
    // not a carve toward the riser.
    const crossLeft = this.leftToggleDeflection * frontRight;
    const crossRight = this.rightToggleDeflection * frontLeft;
    const crossBlend = clamp(Math.max(crossLeft, crossRight), 0, 1);
    const frontAuthority = 1 - crossBlend;
    // Held cross-control winds the spin up over a few seconds. Release lets it unwind.
    this.crossSpinBuild = clamp(
      this.crossSpinBuild + dt * (crossBlend > 0.62 ? 0.38 : -0.95),
      0,
      1
    );

    // Progressive toggle response + front/rear riser turn authority.
    // One front riser fully out (the other free) is a real diving turn, not a nudge.
    const rawToggleDiff = this.rightToggleDeflection - this.leftToggleDeflection;
    const absToggleDiff = Math.abs(rawToggleDiff);
    const progressiveDiff = Math.sign(rawToggleDiff) * (absToggleDiff * 0.32 + absToggleDiff * absToggleDiff * 0.68);
    const toggleTurn = progressiveDiff * (isBrakedTurn ? 1.35 : 1.0) * frontAuthority;
    const frontRiserTurn = frontTurn * 0.92 * frontAuthority;
    const rearRiserTurn = rearTurn * 1.45;
    // Toggle vs opposite front: fast flat spin, quicker the longer it is held.
    const crossSpin = (crossRight - crossLeft) * (0.92 + this.crossSpinBuild * 0.62);
    const turnInput = toggleTurn + frontRiserTurn + rearRiserTurn + crossSpin;

    const frontMag = Math.abs(frontTurn) * frontAuthority;
    const frontShare = clamp(frontMag / (frontMag + absToggleDiff + 0.001), 0, 1);

    // Canopy heading & bank with smooth canopy inertia (bank lags behind turn rate as canopy accelerates)
    const maxTurnRate = 1.85; // rad/s
    const targetTurnRate = turnInput * maxTurnRate;
    const turnFollow = crossBlend > 0.2 ? 1.55 : frontShare > 0.45 ? 1.65 : 2.1;
    this.canopyTurnRate = lerp(this.canopyTurnRate, targetTurnRate, dt * turnFollow);
    this.canopyHeadingRad = wrapAngleRad(this.canopyHeadingRad - this.canopyTurnRate * dt);
    let bankScale = isBrakedTurn ? 0.22 : rearTurn !== 0 ? 0.38 : lerp(0.76, 0.68, frontShare);
    if (crossBlend > 0.02) bankScale = lerp(bankScale, 0.2, crossBlend);
    const rollShape = isBrakedTurn || rearTurn !== 0
      ? turnInput
      : frontShare > 0.55
        ? Math.sign(frontTurn || turnInput) * Math.pow(Math.min(1, frontMag), 1.1)
        : Math.sign(rawToggleDiff) * Math.pow(absToggleDiff, 1.55);
    const turnMomentum = isBrakedTurn || rearTurn !== 0 ? 1.0 : clamp(Math.abs(this.canopyTurnRate) / 1.35, 0.35, 1.0);
    const targetRoll = clamp(-rollShape * bankScale * turnMomentum, -0.96, 0.96);
    const rollRate = Math.abs(targetRoll) < Math.abs(this.canopyRollRad) ? 1.8 : 1.05;
    this.canopyRollRad = lerp(this.canopyRollRad, targetRoll, dt * rollRate);

    // Relative airspeed vector at canopy
    const airVel = sub(this.velocity, this.canopyWindSample.wind);
    const horizAir = Math.sqrt(airVel.x * airVel.x + airVel.z * airVel.z);
    const totalAirspeed = length(airVel);

    // Progressive deep stall physics:
    // 1) Pure full brakes (symBrake > 0.78) OR excessive rear-riser pull (> 0.62, earlier stall threshold)
    // 2) Sustained deep braked turn (S+A/D): initially flat, then loses airspeed & lift -> worsening sink over time
    if (
      (symBrake > 0.78 && (horizAir < 6.5 || symBrake > 0.88)) ||
      (this.rearRiserDeflection > 0.62 && horizAir < 7.2)
    ) {
      this.stallLevel = clamp(this.stallLevel + dt * 0.34, 0, 1);
    } else if (isBrakedTurn && avgBrake > 0.65 && (horizAir < 5.6 || (this.isStalled && horizAir < 6.2))) {
      this.stallLevel = clamp(this.stallLevel + dt * 0.21, 0, 0.90);
    } else {
      this.stallLevel = clamp(this.stallLevel - dt * 0.95, 0, 1);
    }
    this.isStalled = !isBrakedTurn && this.stallLevel > 0.82;
    const isStalled = this.stallLevel > 0.32;
    this.stallWarning = this.isStalled || (!isBrakedTurn && this.stallLevel > 0.25 && this.position.y > 2.5);

    const fwd = this.forwardXZ(this.canopyHeadingRad);
    const right = this.rightXZ(this.canopyHeadingRad);
    const bankMag = Math.abs(this.canopyRollRad);
    // Flat braked turns stay below 0.16 rad bank and avoid spiral dive altitude loss
    const turnDive = Math.max(0, bankMag - 0.16);
    // One toggle buried in a steep spiral: the wing is loaded on one side and drops hard.
    const steepToggleSpiral =
      absToggleDiff > 0.72 && turnDive > 0.22 && crossBlend < 0.12 && !isStalled;

    // Brake-release surge ("клевок"): releasing deep brakes/stall pitches canopy forward ahead of jumper,
    // drops lift & altitude briefly while accelerating back to trim, and delays re-flare authority.
    const brakeDrop = Math.max(0, (this.prevSymBrake - symBrake) / dt);
    this.prevSymBrake = symBrake;
    if (brakeDrop > 0.25 && (symBrake < 0.75) && (this.stallLevel > 0.08 || horizAir < 6.4)) {
      const surgeBoost = clamp(brakeDrop * 0.38 * (0.45 + this.stallLevel * 0.7), 0, 1.0);
      this.brakeSurgeLevel = Math.max(this.brakeSurgeLevel, surgeBoost);
    }
    const surgeDecay = horizAir > 7.4 ? 1.15 : 0.68;
    this.brakeSurgeLevel = clamp(this.brakeSurgeLevel - dt * surgeDecay, 0, 1);
    const surge = this.brakeSurgeLevel;
    const flareAuth = 1 - surge * 0.78;

    // One buried front riser still dives (not only half of a two-riser pull). Cross-control cancels the dive.
    const asymFrontDive = Math.abs(frontTurn) * 0.78 * clamp(this.frontRiserDeflection / 0.28, 0, 1);
    const frontDive = Math.max(this.frontRiserDeflection, asymFrontDive) * frontAuthority;

    // Swoop / plane-out energy: after a front-riser dive (2-3s+), releasing risers with excess airspeed (>8.2 m/s)
    // pitches the canopy level and converts speed into flat ground-skimming lift ("подушка").
    const excessSpeed =
      !isStalled && surge < 0.15 && turnDive < 0.15 && crossBlend < 0.2 && frontDive < 0.25
        ? clamp((horizAir - 8.2) / 5.5, 0, 1.2)
        : 0;

    // Equilibrium Airfoil Polar (Cl, Cd vs AoA) with pendulum pitch feedback
    const glideAngleRad = Math.atan2(-airVel.y, Math.max(1.0, horizAir));
    const effectiveAoA = clamp(
      glideAngleRad +
        this.swingPitchRad * 0.42 +
        symBrake * 0.36 * flareAuth +
        this.rearRiserDeflection * 0.22 +
        excessSpeed * 0.22 -
        frontDive * 0.46 -
        turnDive * 0.48 -
        surge * 0.34,
      -0.45,
      0.98
    );

    const canopyArea = 24.7;
    let cl = clamp(0.18 + effectiveAoA * 1.08, 0.04, 1.38) * (1 - surge * 0.45);
    const inducedDrag = cl * cl * 0.178;
    let cd =
      0.155 +
      inducedDrag +
      avgBrake * 0.48 * (1 - turnDive * 0.55) -
      frontDive * 0.08 -
      this.rearRiserDeflection * 0.04 +
      turnDive * 0.051;
    if (excessSpeed > 0) {
      cd *= 1 - excessSpeed * 0.32 * (1 - symBrake * 0.7);
    }

    if (isStalled) {
      // Stalled canopy progressively loses lift and collapses drag area over 5-7s -> high sink crash
      const stallFactor = clamp((this.stallLevel - 0.25) / 0.75, 0, 1);
      cl *= lerp(1.0, 0.05, stallFactor);
      cd *= lerp(1.0, 0.18, stallFactor);
    } else if (crossBlend > 0.04) {
      // Twisted wing: lift collapses so it sinks, without a huge overall Cd that would parachute the descent.
      cl *= 1 - crossBlend * (0.62 + this.crossSpinBuild * 0.28);
      cd += crossBlend * 0.12;
    } else if (steepToggleSpiral) {
      // Dump lift so the spiral loses altitude fast. Slightly less drag keeps speed ~15% higher.
      cl *= 0.58;
      cd *= 0.80;
    } else if (turnDive > 0.22) {
      // Other steep turns hold a bit more speed instead of bleeding to a low floor.
      cd *= 0.88;
    }

    // Dynamic pressure
    const q = 0.5 * AIR_DENSITY * totalAirspeed * totalAirspeed * canopyArea;
    const airDir = totalAirspeed > 0.1 ? normalize(airVel) : vec3(0, -1, 0);

    // Drag opposes airVel
    const dragForce = scale(airDir, -q * cd);

    // Lift is perpendicular to airflow in the canopy's forward-up plane (never tilting lift backward!)
    const fwdAir = dot(airVel, fwd);
    const liftHorizDir = fwdAir >= 0 ? vec3(airDir.x, 0, airDir.z) : vec3(fwd.x * 0.35, 0, fwd.z * 0.35);
    const perpUp = normalize({
      x: -liftHorizDir.x * airDir.y,
      y: Math.max(0.2, Math.sqrt(airDir.x * airDir.x + airDir.z * airDir.z)),
      z: -liftHorizDir.z * airDir.y,
    });
    const bankedLiftDir = normalize({
      x: perpUp.x * Math.cos(this.canopyRollRad) - right.x * Math.sin(this.canopyRollRad),
      y: perpUp.y * Math.cos(this.canopyRollRad),
      z: perpUp.z * Math.cos(this.canopyRollRad) - right.z * Math.sin(this.canopyRollRad),
    });

    // Early pressurization settling + low-airspeed sink penalty + realistic swoop lift ceiling
    const pressurizeFactor = clamp(0.78 + (this.canopyTime / 1.1) * 0.22, 0.78, 1.0);
    const lowAirLiftFactor = symBrake > 0.30 ? clamp(0.70 + horizAir / 14.0, 0.70, 1.0) : 1.0;
    const rawLiftMag = q * cl * pressurizeFactor * lowAirLiftFactor * (1.0 - turnDive * 0.28) * (1.0 - surge * 0.22);
    const maxSwoopMult =
      symBrake >= 0.55
        ? this.velocity.y > 0.35 ? 0.85 : 1.42
        : this.velocity.y > -0.6 ? 0.98 : 1.32;
    const liftMag = Math.min(rawLiftMag, JUMPER_MASS_KG * GRAVITY * maxSwoopMult);

    // Front-riser dive thrust, spiral dive speed buildup, brake-release surge, and ram-air recovery (only when brakes released)
    const ramAirRecovery =
      !isStalled && crossBlend < 0.2 && symBrake < 0.25 && fwdAir < 3.0 ? (3.0 - fwdAir) * 0.45 : 0;
    const brakeBackDrive = symBrake > 0.35 ? -symBrake * 0.55 : -symBrake * 0.18;
    // A single buried front riser should accelerate, not just yaw at trim speed.
    const asymFrontDrive =
      Math.abs(frontTurn) * frontAuthority * clamp(this.frontRiserDeflection / 0.3, 0, 1) * 0.65;
    const trimDrive =
      (frontDive * 1.15 +
        asymFrontDrive +
        brakeBackDrive +
        turnDive * 1.52 * frontAuthority +
        (steepToggleSpiral ? 0.34 : 0) +
        surge * 0.55 +
        ramAirRecovery) *
      (isStalled ? 0.02 : 1.0);
    const forwardThrust = scale(fwd, trimDrive * 340);

    // Lateral keel damping (canopy tracks where it's pointed relative to air)
    const sideAirSpeed = dot(airVel, right);
    const sideDamping = scale(right, -sideAirSpeed * 135);

    const liftForce = scale(bankedLiftDir, liftMag);
    // Cross-control kills sideways flight specifically. Vertical drag stays moderate so the spin can descend.
    const crossHorizBrake =
      crossBlend > 0.04 && horizAir > 0.4
        ? scale(normalize(vec3(airVel.x, 0, airVel.z)), -crossBlend * q * 0.85)
        : vec3(0, 0, 0);
    const netForce = add(add(add(dragForce, liftForce), add(forwardThrust, sideDamping)), crossHorizBrake);
    const aeroAccel = scale(netForce, 1 / JUMPER_MASS_KG);
    const accel = add(aeroAccel, vec3(0, -GRAVITY, 0));

    this.currentGForce = clamp(length(aeroAccel) / GRAVITY, 0.2, 5.0);
    this.currentAoaRatio = clamp((effectiveAoA - 0.15) / 0.78, 0, 1.2);
    this.currentCanopyAirspeed = totalAirspeed;

    this.velocity = add(this.velocity, scale(accel, dt));
    // A buried-toggle spiral keeps descending hard, so holding it into the ground is a fast impact.
    if (steepToggleSpiral) {
      this.velocity.y -= 3.6 * dt;
    }
    // Cross-control sink deepens the longer the spin is held — a few seconds of it is not survivable.
    if (crossBlend > 0.45) {
      this.velocity.y -= (4.2 + this.crossSpinBuild * 8.5) * crossBlend * dt;
    }

    // Hard ceiling against sky-rocketing: releasing front risers never climbs (>0);
    // full flare after fast dive allows at most a brief <=0.55 m/s pop-up (~0.5-0.7m total)
    const maxClimbVel = symBrake > 0.70 && horizAir > 10.0 ? 0.55 : 0.0;
    if (this.velocity.y > maxClimbVel) {
      this.velocity.y = maxClimbVel;
    }

    const maxV = 32;
    if (length(this.velocity) > maxV) {
      this.velocity = scale(normalize(this.velocity), maxV);
    }

    this.position = add(this.position, scale(this.velocity, dt));

    // Physical pendulum swing on the 5m lines driven by braking/surge, centrifugal turn force & turbulence
    const horizAccel = (horizAir - this.prevHorizAir) / dt;
    this.prevHorizAir = horizAir;
    const gustTorque = Math.sin(this.simTime * 3.7) * this.canopyWindSample.turbulence * 0.8;
    // Gravity restores pendulum toward vertical; braking/dive recovery & steep turns drive lively swing & backswing!
    const bankDrop = (this.prevBankMag - bankMag) / dt;
    this.prevBankMag = bankMag;
    const dCanopyRoll = (this.canopyRollRad - this.prevCanopyRoll) / dt;
    this.prevCanopyRoll = this.canopyRollRad;
    const pitchDrive = horizAccel * 0.26 - (symBrake * 0.35 - frontDive * 0.45) - Math.max(0, bankDrop) * 0.42 - surge * 1.35;
    const turnCentrifugal = this.canopyTurnRate * 1.05 - dCanopyRoll * 1.35;
    this.stepLinePendulum(dt, pitchDrive, turnCentrifugal, gustTorque);

    // Canopy and jumper share the exact same pendulum line frame so ALL lines stay straight & equal length!
    const targetPitch = isStalled
      ? 0.32
      : -frontDive * 0.36 - turnDive * 0.38 - surge * 0.48;
    const totalPitch = clamp(targetPitch * 0.4 + this.swingPitchRad, -0.65, 0.65);
    const totalRoll = clamp(this.canopyRollRad + this.swingRollRad * 0.85, -1.02, 1.02);
    this.canopyPitchRad = lerp(this.canopyPitchRad, totalPitch, dt * 6);
    this.pitchRad = this.canopyPitchRad;
    this.rollRad = totalRoll;
    this.headingRad = lerpAngleRad(this.headingRad, wrapAngleRad(this.canopyHeadingRad - this.lineTwistAngleRad), dt * 6);

    const lineHeight = 6.4;
    this.canopyPosition = add(
      this.position,
      this.rotateLineUp(lineHeight, this.canopyPitchRad, this.canopyHeadingRad, totalRoll)
    );

    // Real 3D aerodynamic trailing 41" PC on the 3.2m bridle (flutters on turns, loses pressure in stall/wake)
    this.stepTrailingPilotChute(dt, isStalled);

    this.checkCollisions();
  }

  private stepPostLanding(dt: number, input: ControlInput): void {
    // Canopy deflates softly like real nylon and drifts with the wind before settling onto the ground
    this.collapseProgress = clamp(this.collapseProgress + dt * 0.36, 0, 1);

    if (this.phase === 'LANDED') {
      this.packTimer += dt;
      const packDoneTime = this.landingOutcome === 'PLF' ? 4.4 : 3.0;
      if (this.packTimer >= packDoneTime) {
        this.canopyPacked = true;
      }

      if (this.canopyPacked) {
        // After packing canopy into stashbag (~3s), allow walking around the steppe (up to 120m radius)
        const fwd = this.forwardXZ(input.aimYaw);
        const right = this.rightXZ(input.aimYaw);
        const moveDir = add(scale(fwd, input.moveY), scale(right, input.moveX));
        const moveLen = length(moveDir);
        const normMove = moveLen > 1 ? scale(moveDir, 1 / moveLen) : moveDir;
        const walkSpeed = 3.2;

        this.velocity = {
          x: normMove.x * walkSpeed,
          y: 0,
          z: normMove.z * walkSpeed,
        };
        this.position.x = clamp(this.position.x + this.velocity.x * dt, -120, 120);
        this.position.z = clamp(this.position.z + this.velocity.z * dt, -120, 120);
        this.position.y = 0;

        if (moveLen > 0.08) {
          this.headingRad = lerpAngleRad(this.headingRad, Math.atan2(-normMove.x, -normMove.z), dt * 10);
        }
      } else {
        // Packing canopy for ~3s at landing spot
        this.velocity = vec3(0, 0, 0);
        this.canopyPosition.x = lerp(this.canopyPosition.x, this.position.x, dt * 1.1);
        this.canopyPosition.z = lerp(this.canopyPosition.z, this.position.z, dt * 1.1);
      }

      this.pitchRad = lerp(this.pitchRad, 0, dt * 8);
      this.rollRad = lerp(this.rollRad, 0, dt * 8);
    } else {
      // CRASHED: ragdoll bounce/skid preserving impact momentum on ground, or stay hung up if on antenna/powerline
      if (this.crashReason === 'GROUND') {
        if (this.position.y <= 0 && this.velocity.y < -3.5) {
          // Low-restitution bounce on hard impact
          this.velocity.y = -this.velocity.y * 0.24;
        } else if (this.position.y > 0 || this.velocity.y > 0) {
          this.velocity.y -= GRAVITY * dt;
        }
        this.position.x += this.velocity.x * dt;
        this.position.y += this.velocity.y * dt;
        this.position.z += this.velocity.z * dt;
        if (this.position.y <= 0) {
          this.position.y = 0;
          if (this.velocity.y < 0) this.velocity.y = 0;
        }
        const friction = this.position.y > 0.03 ? 0.4 : 4.0;
        this.velocity.x *= Math.max(0, 1 - friction * dt);
        this.velocity.z *= Math.max(0, 1 - friction * dt);

        const horizSpd = Math.hypot(this.velocity.x, this.velocity.z);
        if (horizSpd > 0.4) {
          this.pitchRad += horizSpd * 0.45 * dt;
          this.rollRad += horizSpd * 0.35 * dt;
        }
      } else {
        this.velocity = scale(this.velocity, Math.max(0, 1 - dt * 5));
      }
    }

    // Canopy settles softly relative to ground (or hangs if crashed on antenna/powerline)
    const fwdC = this.forwardXZ(this.canopyHeadingRad);
    const hungOnObstacle = this.crashReason === 'TOWER' || this.crashReason === 'POWERLINE';
    const settleY = hungOnObstacle ? this.position.y + 3.4 : 0.22;
    if (this.collapseProgress < 0.99) {
      if (!hungOnObstacle) {
        // Wind pushes the deflating canopy downwind while it settles (stronger wind blows it further sideways)
        const airborneFactor = clamp(this.canopyPosition.y / 3.5, 0, 1);
        this.canopyPosition.x += this.lastWindSample.wind.x * airborneFactor * 0.65 * dt;
        this.canopyPosition.z += this.lastWindSample.wind.z * airborneFactor * 0.65 * dt;
      }
      this.canopyPosition.y = lerp(this.canopyPosition.y, settleY, dt * (hungOnObstacle ? 2.5 : 1.15));
      this.pcPosition = lerpVec3(
        this.pcPosition,
        vec3(
          this.canopyPosition.x - fwdC.x * (hungOnObstacle ? 0.5 : 1.4),
          hungOnObstacle ? settleY - 1.2 : 0.12,
          this.canopyPosition.z - fwdC.z * (hungOnObstacle ? 0.5 : 1.4)
        ),
        dt * 1.4
      );
    }
  }

  private checkCollisions(): void {
    const canopyOut =
      this.deployState === 'LINE_STRETCH' ||
      this.deployState === 'INFLATING' ||
      this.deployState === 'OPEN';

    // 1. Tower collision (y < ANTENNA_HEIGHT_M - 0.5)
    if (this.position.y > 0.2 && this.position.y < ANTENNA_HEIGHT_M - 0.6) {
      const halfW = getTowerHalfWidthAtY(this.position.y);
      if (Math.abs(this.position.x) < halfW && Math.abs(this.position.z) < halfW) {
        this.phase = 'CRASHED';
        this.landingOutcome = 'CRASH';
        this.crashReason = 'TOWER';
        if (canopyOut) this.deployState = 'COLLAPSED';
        return;
      }
    }

    // 2. High-voltage power-line (ЛЭП) collision along corridor (290, -700) -> (40, +700)
    if (this.position.y >= 11.5 && this.position.y <= 21.0) {
      const ax = 290;
      const az = -700;
      const dx = 40 - ax;
      const dz = 700 - az;
      const lenSq = dx * dx + dz * dz;
      const tProj = clamp(((this.position.x - ax) * dx + (this.position.z - az) * dz) / lenSq, 0, 1);
      const cx = ax + dx * tProj;
      const cz = az + dz * tProj;
      const distToPowerLine = Math.hypot(this.position.x - cx, this.position.z - cz);
      if (distToPowerLine < 4.2) {
        this.phase = 'CRASHED';
        this.landingOutcome = 'CRASH';
        this.crashReason = 'POWERLINE';
        if (canopyOut) this.deployState = 'COLLAPSED';
        return;
      }
    }

    // 3. Ground collision
    if (this.position.y <= 0) {
      this.position.y = 0;
      const sinkRate = Math.max(0, -this.velocity.y);
      const horizSpeed = Math.sqrt(this.velocity.x * this.velocity.x + this.velocity.z * this.velocity.z);

      if (this.phase !== 'CANOPY' && this.deployState !== 'OPEN') {
        // Hit ground before canopy opened: only collapse canopy if it actually left the container!
        this.phase = 'CRASHED';
        this.landingOutcome = 'CRASH';
        this.crashReason = 'GROUND';
        if (canopyOut) this.deployState = 'COLLAPSED';
      } else if (sinkRate < 3.5 && horizSpeed <= 7.5) {
        // Soft stand-up / run-out landing (< 3.5 m/s sink, <= 7.5 m/s horiz)
        this.phase = 'LANDED';
        this.landingOutcome = 'CLEAN';
        this.deployState = 'COLLAPSED';
      } else if (sinkRate < 6.5 && horizSpeed <= 10.5) {
        // Hard landing / PLF tumble threshold (< 6.5 m/s sink, <= 10.5 m/s horiz)
        this.phase = 'LANDED';
        this.landingOutcome = 'PLF';
        this.deployState = 'COLLAPSED';
      } else {
        this.phase = 'CRASHED';
        this.landingOutcome = 'CRASH';
        this.crashReason = 'GROUND';
        this.deployState = 'COLLAPSED';
      }
    }
  }

  public getSnapshot(): PhysicsSnapshot {
    const airVel = sub(this.velocity, this.lastWindSample.wind);
    const horizAir = Math.sqrt(airVel.x * airVel.x + airVel.z * airVel.z);
    const groundSpeed = length(this.velocity);

    const rigProgress =
      this.staticLineRiggingTimer > 0
        ? clamp(1 - this.staticLineRiggingTimer / BaseJumpSimulation.STATIC_LINE_RIG_DURATION, 0, 1)
        : 0;

    const alpha = clamp(this.fixedAccumulator / BaseJumpSimulation.FIXED_DT, 0, 1);
    const renderPos = lerpVec3(this.prevPos, this.position, alpha);
    const renderCanopyPos = lerpVec3(this.prevCanopyPos, this.canopyPosition, alpha);
    const renderHeading = lerpAngleRad(this.prevHeadingRad, this.headingRad, alpha);
    const renderPitch = lerp(this.prevPitchRad, this.pitchRad, alpha);
    const renderRoll = lerp(this.prevRollRad, this.rollRad, alpha);
    const renderCanopyHeading = lerpAngleRad(this.prevCanopyHeadingRad, this.canopyHeadingRad, alpha);
    const renderCanopyPitch = lerp(this.prevCanopyPitchRad, this.canopyPitchRad, alpha);
    const renderCanopyRoll = lerp(this.prevCanopyRollRad, this.canopyRollRad, alpha);

    return {
      phase: this.phase,
      deployState: this.deployState,
      landingOutcome: this.landingOutcome,
      crashReason: this.crashReason,
      position: renderPos,
      velocity: { ...this.velocity },
      airVelocity: airVel,
      windAtJumper: { ...this.lastWindSample.wind },
      inWindShadow: this.lastWindSample.inShadow,
      turbulenceLevel: this.lastWindSample.turbulence,
      headingRad: renderHeading,
      pitchRad: renderPitch,
      rollRad: renderRoll,
      altitudeAGL: Math.max(0, renderPos.y),
      sinkRateMs: -this.velocity.y,
      horizontalAirspeedMs: horizAir,
      groundSpeedMs: groundSpeed,
      togglesUnstowed: this.togglesUnstowed,
      inflationProgress: this.inflationProgress,
      sliderProgress: this.sliderProgress,
      collapseProgress: this.collapseProgress,
      canopyPacked: this.canopyPacked,
      postLandingTime: this.packTimer,
      pcPosition: { ...this.pcPosition },
      pcDeployed: this.pcDeployed,
      handOnPc: this.handOnPc,
      canopyPosition: renderCanopyPos,
      canopyHeadingRad: renderCanopyHeading,
      canopyPitchRad: renderCanopyPitch,
      canopyRollRad: renderCanopyRoll,
      offHeadingDeg: radToDeg(this.offHeadingRad),
      stallWarning: this.stallWarning,
      isStalled: this.isStalled,
      freefallTime: this.freefallTime,
      canopyTime: this.canopyTime,
      leftToggleDeflection: this.leftToggleDeflection,
      rightToggleDeflection: this.rightToggleDeflection,
      frontRiserDeflection: this.frontRiserDeflection,
      rearRiserDeflection: this.rearRiserDeflection,
      onPlatformEdge: this.onPlatformEdge,
      staticLineAttached: this.staticLineAttached,
      staticLineRiggingTimer: this.staticLineRiggingTimer,
      staticLineRiggingProgress: rigProgress,
      staticLineAnchor: { ...this.staticLineAnchor },
      handReachProgress:
        this.deployState === 'HAND_REACH'
          ? clamp(this.handReachTimer / 0.48, 0, 1)
          : this.autoPitchPending
            ? clamp(this.handReachTimer / 0.14, 0, 1)
            : 0,
      pcInBurble: this.pcHesitationTimer > 0,
      lineTwistTurns: Math.round(Math.abs(this.lineTwistAngleRad) / (Math.PI * 2) * 10) / 10,
      lineTwistAngleRad: this.lineTwistAngleRad,
      gForce: this.phase === 'CANOPY' || this.deployState === 'INFLATING' ? this.currentGForce : 1.0,
      aoaRatio: this.phase === 'CANOPY' ? this.currentAoaRatio : 0,
      canopyAirspeedMs: this.phase === 'CANOPY' || this.deployState === 'INFLATING' ? this.currentCanopyAirspeed : 0,
      pcInflation: this.pcInflation,
    };
  }
}
