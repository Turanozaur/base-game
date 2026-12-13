import type { Vec3 } from './math';

export type DeploymentMethod = 'static-line' | 'hand-held' | 'boc';
export type SliderConfig = 'slider-off' | 'slider-up';

export type FlightPhase =
  | 'PLATFORM'
  | 'FREEFALL'
  | 'DEPLOYING'
  | 'CANOPY'
  | 'LANDED'
  | 'CRASHED';

export type DeployState =
  | 'PACKED'
  | 'HAND_REACH'
  | 'PC_PITCH'
  | 'BRIDLE_STRETCH'
  | 'LINE_STRETCH'
  | 'INFLATING'
  | 'OPEN'
  | 'COLLAPSED';

export type LandingOutcome = 'NONE' | 'CLEAN' | 'PLF' | 'CRASH';
export type CrashReason = 'NONE' | 'GROUND' | 'TOWER' | 'POWERLINE';

export interface RigConfig {
  deploymentMethod: DeploymentMethod;
  sliderConfig: SliderConfig;
  pcSizeInches: number;
  bridleLengthM: number;
}

export interface WindConfig {
  baseSpeedMs: number;
  /** Meteorological direction wind is blowing FROM in degrees (0 = North/-Z, 90 = East/+X) */
  directionDeg: number;
  gustStrength: number;
}

export interface ControlInput {
  /** -1..1 walk/roll left-right */
  moveX: number;
  /** -1..1 walk forward-back / pitch track-arch */
  moveY: number;
  /** Camera / aim yaw in radians */
  aimYaw: number;
  /** Unified primary action button (Jump / Pitch PC / Unstow Toggles) */
  actionHeld: boolean;
  actionJustPressed: boolean;
  actionJustReleased: boolean;
  /** Canopy left control: 0..1 pull down (toggle or rear riser), -1..0 push up (front riser) */
  leftControl: number;
  /** Canopy right control: 0..1 pull down (toggle or rear riser), -1..0 push up (front riser) */
  rightControl: number;
  /** Explicit symmetrical flare/brake (0..1) */
  flareControl: number;
  /** Explicit rear risers (0..1) */
  rearRiserLeft: number;
  rearRiserRight: number;
}

export interface PhysicsSnapshot {
  phase: FlightPhase;
  deployState: DeployState;
  landingOutcome: LandingOutcome;
  crashReason: CrashReason;
  position: Vec3;
  velocity: Vec3;
  airVelocity: Vec3;
  windAtJumper: Vec3;
  inWindShadow: boolean;
  turbulenceLevel: number;
  headingRad: number;
  pitchRad: number;
  rollRad: number;
  altitudeAGL: number;
  sinkRateMs: number;
  horizontalAirspeedMs: number;
  groundSpeedMs: number;
  togglesUnstowed: boolean;
  inflationProgress: number;
  sliderProgress: number;
  collapseProgress: number;
  canopyPacked: boolean;
  postLandingTime: number;
  pcPosition: Vec3;
  pcDeployed: boolean;
  handOnPc: boolean;
  canopyPosition: Vec3;
  canopyHeadingRad: number;
  canopyPitchRad: number;
  canopyRollRad: number;
  offHeadingDeg: number;
  stallWarning: boolean;
  isStalled: boolean;
  freefallTime: number;
  canopyTime: number;
  leftToggleDeflection: number;
  rightToggleDeflection: number;
  frontRiserDeflection: number;
  rearRiserDeflection: number;
  onPlatformEdge: boolean;
  staticLineAttached: boolean;
  staticLineRiggingTimer: number;
  staticLineRiggingProgress: number;
  staticLineAnchor: Vec3;
  handReachProgress: number;
  pcInBurble: boolean;
  lineTwistTurns: number;
  lineTwistAngleRad: number;
  gForce: number;
  aoaRatio: number;
  canopyAirspeedMs: number;
  pcInflation: number;
}
