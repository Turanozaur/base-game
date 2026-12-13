import { clamp, length, type DeployState, type FlightPhase, type PhysicsSnapshot } from '../physics';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Wind Bed: Brown/Pink lowpass + White bandpass
  private windLowGain: GainNode | null = null;
  private windLowFilter: BiquadFilterNode | null = null;
  private windHighGain: GainNode | null = null;
  private windHighFilter: BiquadFilterNode | null = null;

  // Body / Suit Flutter (>25 m/s)
  private flutterGain: GainNode | null = null;
  private flutterLfo: OscillatorNode | null = null;

  // Canopy & Line Whistle (1.2-3.5 kHz, driven by canopyAirspeed & gForce)
  private whistleGain: GainNode | null = null;
  private whistleFilter: BiquadFilterNode | null = null;

  // Toggle / Stall Luffing Buffet (4-8 Hz LFO)
  private buffetGain: GainNode | null = null;
  private buffetLfo: OscillatorNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;

  private lastDeployState: DeployState = 'PACKED';
  private lastPhase: FlightPhase = 'PLATFORM';
  private muted = false;

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isRunning(): boolean {
    return this.ctx?.state === 'running';
  }

  public initOnGesture(): void {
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

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    if (this.ctx.state !== 'running') {
      void this.ctx.resume();
    }

    try {
      const unlockBuf = this.ctx.createBuffer(1, 1, 22050);
      const unlockSrc = this.ctx.createBufferSource();
      unlockSrc.buffer = unlockBuf;
      unlockSrc.connect(this.ctx.destination);
      unlockSrc.start(0);
    } catch {
      // ignore
    }

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 1;
    this.masterGain.connect(this.ctx.destination);

    // 2-second white noise & pink/brown noise buffers
    const sampleRate = this.ctx.sampleRate;
    const len = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
    this.brownBuffer = this.ctx.createBuffer(1, len, sampleRate);
    const whiteData = this.noiseBuffer.getChannelData(0);
    const brownData = this.brownBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      whiteData[i] = w;
      lastOut = (lastOut + 0.045 * w) / 1.045;
      brownData[i] = clamp(lastOut * 3.4, -1, 1);
    }

    // 1. Lowpass Brown/Pink Wind Bed (120 Hz -> 2400 Hz)
    const brownSrc = this.ctx.createBufferSource();
    brownSrc.buffer = this.brownBuffer;
    brownSrc.loop = true;
    this.windLowFilter = this.ctx.createBiquadFilter();
    this.windLowFilter.type = 'lowpass';
    this.windLowFilter.frequency.value = 140;
    this.windLowFilter.Q.value = 0.7;
    this.windLowGain = this.ctx.createGain();
    this.windLowGain.gain.value = 0.015;
    brownSrc.connect(this.windLowFilter);
    this.windLowFilter.connect(this.windLowGain);
    this.windLowGain.connect(this.masterGain);
    brownSrc.start();

    // 2. High-speed White Noise Bandpass Bed
    const whiteSrc = this.ctx.createBufferSource();
    whiteSrc.buffer = this.noiseBuffer;
    whiteSrc.loop = true;
    this.windHighFilter = this.ctx.createBiquadFilter();
    this.windHighFilter.type = 'bandpass';
    this.windHighFilter.frequency.value = 320;
    this.windHighFilter.Q.value = 0.75;
    this.windHighGain = this.ctx.createGain();
    this.windHighGain.gain.value = 0.01;
    whiteSrc.connect(this.windHighFilter);
    this.windHighFilter.connect(this.windHighGain);
    this.windHighGain.connect(this.masterGain);
    whiteSrc.start();

    // 3. Body / Suit Flutter (high-Q bandpass modulated by 6-14 Hz LFO)
    const flutterSrc = this.ctx.createBufferSource();
    flutterSrc.buffer = this.noiseBuffer;
    flutterSrc.loop = true;
    const flutterFilter = this.ctx.createBiquadFilter();
    flutterFilter.type = 'bandpass';
    flutterFilter.frequency.value = 340;
    flutterFilter.Q.value = 5.2;
    this.flutterGain = this.ctx.createGain();
    this.flutterGain.gain.value = 0;

    this.flutterLfo = this.ctx.createOscillator();
    this.flutterLfo.frequency.value = 8;
    const flutterLfoGain = this.ctx.createGain();
    flutterLfoGain.gain.value = 130;
    this.flutterLfo.connect(flutterLfoGain);
    flutterLfoGain.connect(flutterFilter.frequency);
    this.flutterLfo.start();

    flutterSrc.connect(flutterFilter);
    flutterFilter.connect(this.flutterGain);
    this.flutterGain.connect(this.masterGain);
    flutterSrc.start();

    // 4. Canopy & Line Whistle (soft, broad 0.95-2.1 kHz airflow over lines)
    const whistleSrc = this.ctx.createBufferSource();
    whistleSrc.buffer = this.noiseBuffer;
    whistleSrc.loop = true;
    this.whistleFilter = this.ctx.createBiquadFilter();
    this.whistleFilter.type = 'bandpass';
    this.whistleFilter.frequency.value = 1100;
    this.whistleFilter.Q.value = 1.35;
    this.whistleGain = this.ctx.createGain();
    this.whistleGain.gain.value = 0;
    whistleSrc.connect(this.whistleFilter);
    this.whistleFilter.connect(this.whistleGain);
    this.whistleGain.connect(this.masterGain);
    whistleSrc.start();

    // 5. Stall / Toggle Luffing Buffet (4-8 Hz LFO)
    const buffetSrc = this.ctx.createBufferSource();
    buffetSrc.buffer = this.brownBuffer;
    buffetSrc.loop = true;
    const buffetFilter = this.ctx.createBiquadFilter();
    buffetFilter.type = 'bandpass';
    buffetFilter.frequency.value = 165;
    buffetFilter.Q.value = 1.6;
    this.buffetGain = this.ctx.createGain();
    this.buffetGain.gain.value = 0;

    const buffetMod = this.ctx.createGain();
    buffetMod.gain.value = 0.12;
    this.buffetLfo = this.ctx.createOscillator();
    this.buffetLfo.frequency.value = 5.5;
    const buffetLfoAmp = this.ctx.createGain();
    buffetLfoAmp.gain.value = 0.08;
    this.buffetLfo.connect(buffetLfoAmp);
    buffetLfoAmp.connect(buffetMod.gain);
    this.buffetLfo.start();

    buffetSrc.connect(buffetFilter);
    buffetFilter.connect(buffetMod);
    buffetMod.connect(this.buffetGain);
    this.buffetGain.connect(this.masterGain);
    buffetSrc.start();
  }

  private playOneShotBurst(
    freqHz: number,
    q: number,
    durationSec: number,
    gainPeak: number,
    isThump = false,
    useMuffled = false
  ): void {
    if (this.muted || !this.ctx || !this.noiseBuffer || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    if (isThump) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = useMuffled ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freqHz, now);
      osc.frequency.exponentialRampToValueAtTime(22, now + durationSec);
      g.gain.setValueAtTime(gainPeak, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + durationSec);
      return;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = useMuffled && this.brownBuffer ? this.brownBuffer : this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = useMuffled ? 'lowpass' : 'bandpass';
    filter.frequency.setValueAtTime(freqHz, now);
    filter.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainPeak, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + durationSec);
  }

  public update(snapshot: PhysicsSnapshot, isSliderOff: boolean): void {
    if (
      !this.ctx ||
      !this.windLowGain ||
      !this.windLowFilter ||
      !this.windHighGain ||
      !this.windHighFilter ||
      !this.flutterGain ||
      !this.flutterLfo ||
      !this.whistleGain ||
      !this.whistleFilter ||
      !this.buffetGain ||
      !this.buffetLfo ||
      this.ctx.state !== 'running'
    ) {
      this.lastDeployState = snapshot.deployState;
      this.lastPhase = snapshot.phase;
      return;
    }

    const now = this.ctx.currentTime;
    const airSpeed = length(snapshot.airVelocity);
    const normSpeed = clamp(airSpeed / 55, 0, 1);
    const isGrounded = snapshot.phase === 'LANDED' || snapshot.phase === 'CRASHED';
    const isOnExit = snapshot.phase === 'PLATFORM';

    const underCanopy =
      snapshot.phase === 'CANOPY' ||
      snapshot.deployState === 'LINE_STRETCH' ||
      snapshot.deployState === 'INFLATING';

    // 1. Wind Bed: quiet on exit platform/ground (near-zero in calm wind), crisp airflow in flight
    const lowTargetGain =
      isGrounded || isOnExit
        ? clamp(airSpeed * 0.0035, 0.001, 0.045)
        : (0.010 + Math.pow(normSpeed, 1.75) * 0.14) * (underCanopy ? 0.65 : 1.0);
    const lowTargetFreq = 160 + Math.pow(normSpeed, 1.0) * (underCanopy ? 520 : 950) + snapshot.turbulenceLevel * 120;

    const highTargetGain =
      isGrounded || isOnExit
        ? clamp(airSpeed * 0.0018, 0.0005, 0.022)
        : (0.014 + Math.pow(normSpeed, 1.55) * 0.30) * (underCanopy ? 0.68 : 1.0);
    const highTargetFreq = 220 + normSpeed * (underCanopy ? 780 : 1250) + snapshot.turbulenceLevel * 180;

    this.windLowGain.gain.setTargetAtTime(lowTargetGain, now, 0.07);
    this.windLowFilter.frequency.setTargetAtTime(lowTargetFreq, now, 0.07);
    this.windHighGain.gain.setTargetAtTime(highTargetGain, now, 0.07);
    this.windHighFilter.frequency.setTargetAtTime(highTargetFreq, now, 0.07);

    // 2. Suit / Body Flutter when |v_air| > 25 m/s (freefall only)
    const flutterAmount = !isGrounded && !underCanopy && airSpeed > 25 ? clamp((airSpeed - 25) / 28, 0, 1) : 0;
    this.flutterGain.gain.setTargetAtTime(flutterAmount * 0.09, now, 0.08);
    this.flutterLfo.frequency.setTargetAtTime(6 + flutterAmount * 8, now, 0.1);

    // 3. Canopy & Line Whistle (subtle 0.95-2.1 kHz) driven by canopyAirspeed & gForce
    const canopySpdNorm = clamp((snapshot.canopyAirspeedMs - 5) / 14, 0, 1);
    const gBoost = clamp((snapshot.gForce - 1.0) / 1.5, 0, 1);
    const whistleAmt = underCanopy ? clamp(canopySpdNorm * 0.55 + gBoost * 0.45, 0, 1) : 0;
    this.whistleGain.gain.setTargetAtTime(whistleAmt * 0.022, now, 0.08);
    this.whistleFilter.frequency.setTargetAtTime(950 + canopySpdNorm * 700 + gBoost * 450, now, 0.08);

    // 4. Stall Luffing Buffet (4-8 Hz) only when actually stalled
    const stallAudio = snapshot.phase === 'CANOPY' && snapshot.isStalled ? 0.85 : 0;
    this.buffetGain.gain.setTargetAtTime(stallAudio * 0.45, now, 0.07);
    this.buffetLfo.frequency.setTargetAtTime(4.5 + stallAudio * 3.5, now, 0.1);

    // 5. Deployment & Landing Foley
    if (snapshot.deployState !== this.lastDeployState) {
      if (snapshot.deployState === 'PC_PITCH') {
        // Barely audible soft toss swoosh
        this.playOneShotBurst(650, 1.2, 0.11, 0.045);
      } else if (snapshot.deployState === 'BRIDLE_STRETCH') {
        // Subtle nylon bridle unspool
        this.playOneShotBurst(820, 1.4, 0.14, 0.03);
      } else if (snapshot.deployState === 'INFLATING') {
        // Tight, punchy opening snap without lingering decay tail
        this.playOneShotBurst(isSliderOff ? 480 : 340, 0.9, isSliderOff ? 0.16 : 0.26, isSliderOff ? 0.34 : 0.20);
        this.playOneShotBurst(isSliderOff ? 110 : 85, 1.0, 0.16, isSliderOff ? 0.30 : 0.18, true);
      }
      this.lastDeployState = snapshot.deployState;
    }

    if (snapshot.phase !== this.lastPhase) {
      if (snapshot.phase === 'LANDED') {
        if (snapshot.landingOutcome === 'CLEAN') {
          // Subtle, low muffled grass step
          this.playOneShotBurst(62, 1.0, 0.10, 0.06, true, true);
          this.playOneShotBurst(140, 0.65, 0.14, 0.05, false, true);
        } else {
          // PLF heavier muffled thud + low dirt roll
          this.playOneShotBurst(72, 1.0, 0.24, 0.30, true, true);
          this.playOneShotBurst(165, 0.65, 0.26, 0.16, false, true);
        }
      } else if (snapshot.phase === 'CRASHED') {
        if (snapshot.crashReason === 'POWERLINE') {
          this.playOneShotBurst(120, 1.5, 0.55, 0.45, true);
          this.playOneShotBurst(1800, 4.0, 0.45, 0.35);
        } else {
          const impactIntensity = clamp(length(snapshot.velocity) / 42, 0.35, 1.0);
          this.playOneShotBurst(68, 1.0, 0.45, 0.58 * impactIntensity, true, true);
          this.playOneShotBurst(155, 0.65, 0.32, 0.38 * impactIntensity, false, true);
          if (impactIntensity > 0.45 && this.ctx) {
            setTimeout(() => {
              this.playOneShotBurst(54, 1.0, 0.28, 0.30 * impactIntensity, true, true);
              this.playOneShotBurst(130, 0.65, 0.24, 0.18 * impactIntensity, false, true);
            }, 170);
          }
        }
      }
      this.lastPhase = snapshot.phase;
    }
  }
}
