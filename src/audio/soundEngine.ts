import { clamp, length, type DeployState, type FlightPhase, type PhysicsSnapshot } from '../physics';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private lastDeployState: DeployState = 'PACKED';
  private lastPhase: FlightPhase = 'PLATFORM';
  private muted = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.windGain && this.ctx) {
      this.windGain.gain.setTargetAtTime(muted ? 0 : 0.025, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isRunning(): boolean {
    return this.ctx?.state === 'running';
  }

  public initOnGesture(): void {
    // iOS 16.4+/17/18 Safari: allow Web Audio playback even when hardware Silent switch is enabled
    try {
      const nav = navigator as unknown as { audioSession?: { type: string } };
      if (nav.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // ignore if unsupported
    }

    if (this.ctx) {
      if (this.ctx.state !== 'running') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
    }

    // iOS Safari unlock: play a 1-sample silent buffer synchronously inside the user gesture
    try {
      const unlockBuf = this.ctx.createBuffer(1, 1, 22050);
      const unlockSrc = this.ctx.createBufferSource();
      unlockSrc.buffer = unlockBuf;
      unlockSrc.connect(this.ctx.destination);
      unlockSrc.start(0);
    } catch {
      // ignore
    }

    // 2-second looping white noise buffer
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = this.noiseBuffer;
    noiseSrc.loop = true;

    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 280;
    this.windFilter.Q.value = 0.85;

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.02;

    noiseSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.ctx.destination);
    noiseSrc.start();
  }

  private playOneShotBurst(freqHz: number, q: number, durationSec: number, gainPeak: number, isThump = false): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (isThump) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqHz, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + durationSec);
      g.gain.setValueAtTime(gainPeak, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec);
      return;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freqHz, now);
    filter.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + durationSec);
  }

  public update(snapshot: PhysicsSnapshot, isSliderOff: boolean): void {
    if (!this.ctx || !this.windGain || !this.windFilter || this.ctx.state !== 'running') {
      this.lastDeployState = snapshot.deployState;
      this.lastPhase = snapshot.phase;
      return;
    }

    const now = this.ctx.currentTime;
    const airSpeed = length(snapshot.airVelocity);

    // Continuous wind pitch & volume driven by relative airspeed
    const normSpeed = clamp(airSpeed / 45, 0, 1);
    const targetGain = this.muted
      ? 0
      : snapshot.phase === 'LANDED' || snapshot.phase === 'CRASHED'
        ? clamp(length(snapshot.windAtJumper) * 0.006, 0.01, 0.05)
        : 0.025 + Math.pow(normSpeed, 1.35) * 0.34;
    const targetFreq = 220 + normSpeed * 1150 + snapshot.turbulenceLevel * 180;

    this.windGain.gain.setTargetAtTime(targetGain, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);

    // Deployment & landing SFX triggers
    if (snapshot.deployState !== this.lastDeployState) {
      if (snapshot.deployState === 'PC_PITCH') {
        this.playOneShotBurst(650, 1.2, 0.18, 0.14);
      } else if (snapshot.deployState === 'INFLATING') {
        // Opening snap / fabric crack!
        this.playOneShotBurst(isSliderOff ? 480 : 340, 0.9, isSliderOff ? 0.32 : 0.55, isSliderOff ? 0.36 : 0.22);
        this.playOneShotBurst(isSliderOff ? 115 : 85, 1.0, 0.24, isSliderOff ? 0.32 : 0.18, true);
      }
      this.lastDeployState = snapshot.deployState;
    }

    if (snapshot.phase !== this.lastPhase) {
      if (snapshot.phase === 'LANDED') {
        this.playOneShotBurst(95, 1.0, 0.18, snapshot.landingOutcome === 'PLF' ? 0.28 : 0.15, true);
      } else if (snapshot.phase === 'CRASHED') {
        if (snapshot.crashReason === 'POWERLINE') {
          this.playOneShotBurst(120, 1.5, 0.55, 0.45, true);
          this.playOneShotBurst(1800, 4.0, 0.45, 0.35);
        } else {
          // Layered realistic heavy ground/tower impact scaled by impact speed
          const impactIntensity = clamp(length(snapshot.velocity) / 42, 0.35, 1.0);
          // 1. Deep sub-bass earth thud
          this.playOneShotBurst(95, 1.0, 0.48, 0.55 * impactIntensity, true);
          // 2. Dirt/grass crunch & body impact burst
          this.playOneShotBurst(420, 0.7, 0.32, 0.42 * impactIntensity);
          this.playOneShotBurst(1600, 1.2, 0.2, 0.24 * impactIntensity);
          // 3. Secondary bounce/skid thud for high-speed impacts
          if (impactIntensity > 0.45 && this.ctx) {
            setTimeout(() => {
              this.playOneShotBurst(65, 1.0, 0.28, 0.28 * impactIntensity, true);
              this.playOneShotBurst(300, 0.8, 0.22, 0.18 * impactIntensity);
            }, 170);
          }
        }
      }
      this.lastPhase = snapshot.phase;
    }
  }
}
