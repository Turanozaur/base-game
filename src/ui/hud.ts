import {
  clamp,
  type DeploymentMethod,
  type PhysicsSnapshot,
  type RigConfig,
  type SliderConfig,
  type WindConfig,
} from '../physics';
import type { InputManager } from './input';

export interface HudCallbacks {
  onRigChange: (cfg: Partial<RigConfig>) => void;
  onWindChange: (cfg: Partial<WindConfig>) => void;
  onReset: () => void;
  onToggleMute: () => boolean;
}

export class GameHud {
  private readonly badgeEl: HTMLElement;
  private readonly altEl: HTMLElement;
  private readonly sinkEl: HTMLElement;
  private readonly airEl: HTMLElement;
  private readonly gndEl: HTMLElement;
  private readonly windEl: HTMLElement;
  private windSpdInput!: HTMLInputElement;
  private windSpdLbl!: HTMLElement;
  private windDirInput!: HTMLInputElement;
  private windDirLbl!: HTMLElement;
  private readonly hintEl: HTMLElement;
  private readonly setupPanel: HTMLElement;
  private readonly windPanel: HTMLElement;
  private readonly setupToggleBtn: HTMLButtonElement;
  private readonly locationBtn: HTMLButtonElement;
  private readonly locationScreen: HTMLElement;
  private readonly postLandingEl: HTMLElement;
  private readonly postTitleEl: HTMLElement;
  private readonly postDescEl: HTMLElement;

  private setupExpanded: boolean;

  private readonly touchLayer: HTMLElement;
  private readonly touchStickZone: HTMLElement;
  private readonly touchStickKnob: HTMLElement;
  private readonly touchActionBtn: HTMLElement;
  private readonly touchLeftSlider: HTMLElement;
  private readonly touchRightSlider: HTMLElement;
  private readonly touchLeftThumb: HTMLElement;
  private readonly touchRightThumb: HTMLElement;

  private postLandingShown = false;
  private leftSliderVal = 0;
  private rightSliderVal = 0;

  constructor(
    root: HTMLElement,
    initialRig: RigConfig,
    initialWind: WindConfig,
    private readonly input: InputManager,
    private readonly callbacks: HudCallbacks
  ) {
    this.setupExpanded = !this.input.isTouchDevice && window.innerWidth > 760;

    const hud = document.createElement('div');
    hud.className = 'hud-layer';
    hud.innerHTML = `
      <div class="hud-top">
        <div style="display:flex;flex-direction:column;align-items:flex-start;gap:6px;">
          <div class="setup-panel" id="wind-panel">
            <div class="setup-group">
              <label>Wind <span id="wind-spd-lbl">${initialWind.baseSpeedMs.toFixed(1)} m/s</span></label>
              <input type="range" id="wind-spd" min="0" max="10" step="0.5" value="${initialWind.baseSpeedMs}" />
            </div>
            <div class="setup-group">
              <label>From <span id="wind-dir-lbl">${initialWind.directionDeg}°</span></label>
              <input type="range" id="wind-dir" min="0" max="355" step="5" value="${initialWind.directionDeg}" />
            </div>
          </div>

          <div class="telemetry-card">
            <div class="phase-badge" id="hud-phase">PLATFORM</div>
            <div class="telemetry-row"><span class="telemetry-label">Alt</span><span class="telemetry-value" id="hud-alt">109.0 m</span></div>
            <div class="telemetry-row"><span class="telemetry-label">Sink</span><span class="telemetry-value" id="hud-sink">0.0 m/s</span></div>
            <div class="telemetry-row"><span class="telemetry-label">Air</span><span class="telemetry-value" id="hud-air">0.0 m/s</span></div>
            <div class="telemetry-row"><span class="telemetry-label">Gnd</span><span class="telemetry-value" id="hud-gnd">0.0 m/s</span></div>
            <div class="telemetry-row"><span class="telemetry-label">Wind</span><span class="telemetry-value" id="hud-wind">4.0 m/s</span></div>
          </div>
        </div>

        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
          <div style="display:flex;gap:6px;">
            <button class="compact-toggle-btn" id="btn-mute" title="Mute / Unmute">🔊</button>
            <button class="compact-toggle-btn" id="btn-location">Spot</button>
            <button class="compact-toggle-btn" id="btn-toggle-setup">${this.setupExpanded ? 'Hide Rig' : 'Rig & Wind'}</button>
          </div>
          <div class="setup-panel" id="setup-panel">
            <div class="setup-title">Antenna 109m • KZ</div>
            <div class="setup-group">
              <label>Deployment</label>
              <div class="btn-row" id="deploy-btns">
                <button class="seg-btn" data-val="static-line">Static Line</button>
                <button class="seg-btn" data-val="hand-held">Hand-Held</button>
                <button class="seg-btn" data-val="boc">BOC</button>
              </div>
            </div>
            <div class="setup-group">
              <div class="btn-row" id="slider-btns">
                <button class="seg-btn" data-val="slider-off">Slider-Off</button>
                <button class="seg-btn" data-val="slider-up">Slider-Up</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="controls-hint" id="hud-hint">
        WASD: Walk platform • Mouse drag: Look • Space: Jump
      </div>
    `;
    root.appendChild(hud);

    const watermark = document.createElement('div');
    watermark.className = 'watermark';
    watermark.textContent = '© Turanozaur';
    root.appendChild(watermark);

    // Location selector modal shown at game start
    this.locationScreen = document.createElement('div');
    this.locationScreen.className = 'location-screen';
    this.locationScreen.innerHTML = `
      <div class="location-card">
        <h1>Select BASE Spot</h1>
        <div class="location-list">
          <button class="location-item active" id="loc-kz-antenna">
            <div>
              <div class="location-name">Antenna 109m — Kazakhstan</div>
              <div class="location-sub">Almaty steppe • T-platform • No guy wires • Low BASE</div>
            </div>
            <span style="color:#f2c811;font-weight:700;font-size:12px;">PLAY</span>
          </button>
          <button class="location-item" disabled>
            <div>
              <div class="location-name">Spot #2 — Coming Soon</div>
              <div class="location-sub">Next location in development</div>
            </div>
            <span style="font-size:11px;color:#888;">LOCKED</span>
          </button>
        </div>
      </div>
    `;
    root.appendChild(this.locationScreen);

    // Post-landing modal
    this.postLandingEl = document.createElement('div');
    this.postLandingEl.className = 'post-landing hidden';
    this.postLandingEl.innerHTML = `
      <h2 id="post-title">CLEAN LANDING</h2>
      <p id="post-desc">Touchdown smooth.</p>
      <button class="primary-btn" id="btn-jump-again">Jump Again</button>
    `;
    root.appendChild(this.postLandingEl);

    // Touch controls layer (auto-shows on touch devices OR on first touch input)
    this.touchLayer = document.createElement('div');
    this.touchLayer.className = `touch-layer ${this.input.isTouchDevice ? 'visible' : ''}`;
    window.addEventListener(
      'touchstart',
      () => {
        this.touchLayer.classList.add('visible');
      },
      { once: true, passive: true }
    );
    this.touchLayer.innerHTML = `
      <div class="touch-stick-zone" id="touch-stick">
        <div class="touch-stick-knob" id="touch-knob"></div>
      </div>
      <div class="touch-action-btn" id="touch-action">JUMP</div>
      <div class="touch-riser-slider left" id="touch-left-slider">
        <div class="touch-riser-thumb" id="touch-left-thumb">L</div>
      </div>
      <div class="touch-riser-slider right" id="touch-right-slider">
        <div class="touch-riser-thumb" id="touch-right-thumb">R</div>
      </div>
    `;
    root.appendChild(this.touchLayer);

    this.badgeEl = hud.querySelector('#hud-phase')!;
    this.altEl = hud.querySelector('#hud-alt')!;
    this.sinkEl = hud.querySelector('#hud-sink')!;
    this.airEl = hud.querySelector('#hud-air')!;
    this.gndEl = hud.querySelector('#hud-gnd')!;
    this.windEl = hud.querySelector('#hud-wind')!;
    this.hintEl = hud.querySelector('#hud-hint')!;
    this.setupPanel = hud.querySelector('#setup-panel')!;
    this.windPanel = hud.querySelector('#wind-panel')!;
    this.setupToggleBtn = hud.querySelector('#btn-toggle-setup')!;
    this.locationBtn = hud.querySelector('#btn-location')!;
    this.postTitleEl = this.postLandingEl.querySelector('#post-title')!;
    this.postDescEl = this.postLandingEl.querySelector('#post-desc')!;

    this.touchStickZone = this.touchLayer.querySelector('#touch-stick')!;
    this.touchStickKnob = this.touchLayer.querySelector('#touch-knob')!;
    this.touchActionBtn = this.touchLayer.querySelector('#touch-action')!;
    this.touchLeftSlider = this.touchLayer.querySelector('#touch-left-slider')!;
    this.touchRightSlider = this.touchLayer.querySelector('#touch-right-slider')!;
    this.touchLeftThumb = this.touchLayer.querySelector('#touch-left-thumb')!;
    this.touchRightThumb = this.touchLayer.querySelector('#touch-right-thumb')!;

    this.bindSetupControls(hud, initialRig, initialWind);
    this.bindTouchControls();

    const muteBtn = hud.querySelector<HTMLButtonElement>('#btn-mute')!;
    muteBtn.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMute();
      muteBtn.textContent = muted ? '🔇' : '🔊';
    });

    this.setupToggleBtn.addEventListener('click', () => {
      this.setupExpanded = !this.setupExpanded;
      this.setupToggleBtn.textContent = this.setupExpanded ? 'Hide Rig' : 'Rig & Wind';
    });

    this.locationBtn.addEventListener('click', () => {
      this.locationScreen.classList.remove('hidden');
    });

    this.locationScreen.querySelector('#loc-kz-antenna')!.addEventListener('click', () => {
      this.locationScreen.classList.add('hidden');
    });

    this.postLandingEl.querySelector('#btn-jump-again')!.addEventListener('click', () => this.callbacks.onReset());
  }

  private bindSetupControls(hud: HTMLElement, initialRig: RigConfig, initialWind: WindConfig): void {
    const deployBtns = hud.querySelectorAll<HTMLButtonElement>('#deploy-btns .seg-btn');
    const syncDeploy = (val: DeploymentMethod) => {
      deployBtns.forEach((b) => b.classList.toggle('active', b.dataset.val === val));
    };
    syncDeploy(initialRig.deploymentMethod);
    deployBtns.forEach((b) => {
      b.addEventListener('click', () => {
        const val = b.dataset.val as DeploymentMethod;
        syncDeploy(val);
        this.callbacks.onRigChange({ deploymentMethod: val });
      });
    });

    const sliderBtns = hud.querySelectorAll<HTMLButtonElement>('#slider-btns .seg-btn');
    const syncSlider = (val: SliderConfig) => {
      sliderBtns.forEach((b) => b.classList.toggle('active', b.dataset.val === val));
    };
    syncSlider(initialRig.sliderConfig);
    sliderBtns.forEach((b) => {
      b.addEventListener('click', () => {
        if (b.disabled) return;
        const val = b.dataset.val as SliderConfig;
        syncSlider(val);
        this.callbacks.onRigChange({ sliderConfig: val });
      });
    });

    this.windSpdInput = hud.querySelector<HTMLInputElement>('#wind-spd')!;
    this.windSpdLbl = hud.querySelector('#wind-spd-lbl')!;
    this.windDirInput = hud.querySelector<HTMLInputElement>('#wind-dir')!;
    this.windDirLbl = hud.querySelector('#wind-dir-lbl')!;
    this.paintWindSetup(initialWind.baseSpeedMs);

    this.windSpdInput.addEventListener('input', () => {
      const v = parseFloat(this.windSpdInput.value);
      this.windSpdLbl.textContent = `${v.toFixed(1)} m/s`;
      this.paintWindSetup(v);
      this.callbacks.onWindChange({ baseSpeedMs: v });
    });

    this.windDirInput.addEventListener('input', () => {
      const v = parseFloat(this.windDirInput.value);
      this.windDirLbl.textContent = `${v}°`;
      this.callbacks.onWindChange({ directionDeg: v });
    });
  }

  public applyWind(cfg: WindConfig): void {
    this.windSpdInput.value = String(cfg.baseSpeedMs);
    this.windSpdLbl.textContent = `${cfg.baseSpeedMs.toFixed(1)} m/s`;
    this.paintWindSetup(cfg.baseSpeedMs);
    const dir = ((cfg.directionDeg % 360) + 360) % 360;
    this.windDirInput.value = String(dir);
    this.windDirLbl.textContent = `${dir}°`;
  }

  private paintWindSetup(speedMs: number): void {
    this.windSpdLbl.classList.toggle('wind-strong', speedMs > 5);
  }

  private bindTouchControls(): void {
    // Virtual joystick
    let stickPointerId: number | null = null;
    const updateStick = (clientX: number, clientY: number) => {
      const rect = this.touchStickZone.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const maxR = rect.width * 0.4;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      const scale = dist > maxR ? maxR / dist : 1;
      const nx = (dx * scale) / maxR;
      const ny = -(dy * scale) / maxR;
      this.touchStickKnob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
      this.input.setTouchStick(nx, ny);
    };

    this.touchStickZone.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      stickPointerId = e.pointerId;
      this.touchStickZone.setPointerCapture(e.pointerId);
      updateStick(e.clientX, e.clientY);
    });
    this.touchStickZone.addEventListener('pointermove', (e) => {
      if (e.pointerId === stickPointerId) updateStick(e.clientX, e.clientY);
    });
    const resetStick = (e: PointerEvent) => {
      if (e.pointerId === stickPointerId) {
        stickPointerId = null;
        this.touchStickKnob.style.transform = 'translate(0px, 0px)';
        this.input.setTouchStick(0, 0);
      }
    };
    this.touchStickZone.addEventListener('pointerup', resetStick);
    this.touchStickZone.addEventListener('pointercancel', resetStick);

    // Unified Action Button (Jump / Hold-Release PC / Unstow)
    this.touchActionBtn.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.touchActionBtn.classList.add('active');
      this.input.setTouchAction(true);
    });
    const releaseAction = (e: PointerEvent) => {
      e.stopPropagation();
      this.touchActionBtn.classList.remove('active');
      this.input.setTouchAction(false);
    };
    this.touchActionBtn.addEventListener('pointerup', releaseAction);
    this.touchActionBtn.addEventListener('pointercancel', releaseAction);

    // Dual canopy sliders (top 32% = neutral; pull down = brake/rear; push up = front riser)
    const bindSlider = (
      el: HTMLElement,
      thumb: HTMLElement,
      onVal: (v: number) => void
    ) => {
      let pid: number | null = null;
      const update = (clientY: number) => {
        const rect = el.getBoundingClientRect();
        const rel = clamp((clientY - rect.top) / rect.height, 0, 1);
        thumb.style.top = `${rel * 100}%`;
        // Neutral at 0.32 -> below is 0..1 pull down, above is -1..0 front riser
        const val = rel >= 0.32 ? (rel - 0.32) / 0.68 : -(0.32 - rel) / 0.32;
        onVal(clamp(val, -1, 1));
      };
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        pid = e.pointerId;
        el.setPointerCapture(e.pointerId);
        update(e.clientY);
      });
      el.addEventListener('pointermove', (e) => {
        if (e.pointerId === pid) update(e.clientY);
      });
      const reset = (e: PointerEvent) => {
        if (e.pointerId === pid) {
          pid = null;
          thumb.style.top = '32%';
          onVal(0);
        }
      };
      el.addEventListener('pointerup', reset);
      el.addEventListener('pointercancel', reset);
    };

    bindSlider(this.touchLeftSlider, this.touchLeftThumb, (v) => {
      this.leftSliderVal = v;
      this.input.setTouchSliders(this.leftSliderVal, this.rightSliderVal);
    });
    bindSlider(this.touchRightSlider, this.touchRightThumb, (v) => {
      this.rightSliderVal = v;
      this.input.setTouchSliders(this.leftSliderVal, this.rightSliderVal);
    });
  }

  public update(snapshot: PhysicsSnapshot, rig: RigConfig): void {
    this.altEl.textContent = `${snapshot.altitudeAGL.toFixed(1)} m`;
    this.sinkEl.textContent = `${snapshot.sinkRateMs.toFixed(1)} m/s`;
    this.airEl.textContent = `${snapshot.horizontalAirspeedMs.toFixed(1)} m/s`;
    const horizGnd = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
    this.gndEl.textContent = `${horizGnd.toFixed(1)} m/s`;
    const windSpd = Math.hypot(snapshot.windAtJumper.x, snapshot.windAtJumper.z);
    this.windEl.textContent = `${windSpd.toFixed(1)} m/s${snapshot.inWindShadow ? ' (SHADOW)' : ''}`;
    this.windEl.classList.toggle('wind-strong', windSpd > 5);

    // Phase badge & contextual hints
    this.badgeEl.className = 'phase-badge';
    if (snapshot.phase === 'PLATFORM') {
      if (snapshot.staticLineRiggingTimer > 0) {
        this.badgeEl.textContent = `RIGGING STATIC LINE (${snapshot.staticLineRiggingTimer.toFixed(1)}s)`;
        this.badgeEl.classList.add('warning');
      } else if (snapshot.staticLineAttached) {
        this.badgeEl.textContent = 'STATIC LINE CLIPPED';
        this.badgeEl.classList.add('ok');
      } else {
        this.badgeEl.textContent = snapshot.onPlatformEdge ? 'EDGE READY' : 'PLATFORM';
        if (snapshot.onPlatformEdge) {
          this.badgeEl.classList.add('ok');
        }
      }
      this.setupPanel.classList.toggle('hidden', !this.setupExpanded);
      this.windPanel.classList.toggle('hidden', !this.setupExpanded);
      this.setupToggleBtn.classList.remove('hidden');
      this.locationBtn.classList.remove('hidden');
      this.postLandingEl.classList.add('hidden');
      this.postLandingShown = false;

      if (snapshot.staticLineRiggingTimer > 0) {
        this.hintEl.textContent = 'Kneeling & tying anchor rope + breakcord to bridle...';
        this.touchActionBtn.textContent = 'RIGGING';
      } else if (snapshot.staticLineAttached) {
        this.hintEl.textContent = 'Static line attached! Press Space to JUMP';
        this.touchActionBtn.textContent = 'JUMP';
      } else if (snapshot.onPlatformEdge) {
        const needsAttach = rig.deploymentMethod === 'static-line';
        this.hintEl.textContent = needsAttach
          ? 'At exit edge! Press Space to TIE static line'
          : 'At exit edge! Press Space to JUMP';
        this.touchActionBtn.textContent = needsAttach ? 'RIG S/L' : 'JUMP';
      } else {
        this.hintEl.textContent = 'WASD: Walk to platform edge • Drag: Aim/Look';
        this.touchActionBtn.textContent = 'GO EDGE';
      }
    } else {
      this.setupPanel.classList.add('hidden');
      this.windPanel.classList.add('hidden');
      this.setupToggleBtn.classList.add('hidden');
      this.locationBtn.classList.add('hidden');
      if (snapshot.phase === 'FREEFALL') {
        if (snapshot.handOnPc) {
          this.badgeEl.textContent = rig.deploymentMethod === 'boc' ? 'HOLDING PC (RELEASE TO PITCH)' : 'HAND-HELD PC';
        } else {
          this.badgeEl.textContent = `FREEFALL (${snapshot.freefallTime.toFixed(1)}s)`;
        }
        this.hintEl.textContent =
          rig.deploymentMethod === 'static-line'
            ? 'Static Line: Auto-deploying... • WASD: Body attitude'
            : rig.deploymentMethod === 'boc'
              ? 'Space: Tap to pitch OR Hold & Release to pull PC • WASD: Track'
              : 'Space: Pitch 46" PC • WASD: Track / Roll';
        this.touchActionBtn.textContent = snapshot.handOnPc ? 'PITCH!' : 'PULL PC';
      } else if (snapshot.phase === 'DEPLOYING') {
        this.badgeEl.textContent = `${snapshot.deployState} (${Math.round(snapshot.offHeadingDeg)}°)`;
        this.hintEl.textContent = 'Deploying...';
        this.touchActionBtn.textContent = 'OPENING';
      } else if (snapshot.phase === 'CANOPY') {
        if (snapshot.stallWarning) {
          this.badgeEl.textContent = 'STALL WARNING!';
          this.badgeEl.classList.add('warning');
        } else {
          this.badgeEl.textContent = 'CANOPY (TOGGLES)';
          this.badgeEl.classList.add('ok');
        }
        if (snapshot.lineTwistTurns > 0.1) {
          this.badgeEl.textContent = `LINE TWIST (${snapshot.lineTwistTurns.toFixed(1)}T)`;
          this.badgeEl.classList.add('warning');
          this.hintEl.textContent = 'LINE TWIST! Auto-untwisting • A/D: Rear Riser Turn';
        } else {
          this.hintEl.textContent = 'A/D: Toggles • S / Space: Flare / Brakes • W: Front Risers';
        }
        this.touchActionBtn.textContent = 'FLARE';
      } else {
        // LANDED / CRASHED
        this.badgeEl.textContent =
          snapshot.phase === 'LANDED' && !snapshot.canopyPacked ? 'PACKING...' : snapshot.landingOutcome;
        this.badgeEl.classList.add(snapshot.landingOutcome === 'CRASH' ? 'warning' : 'ok');
        this.hintEl.textContent =
          snapshot.phase === 'LANDED'
            ? snapshot.canopyPacked
              ? 'WASD: Walk around steppe'
              : 'Packing canopy into stashbag...'
            : 'WASTED';

        if (!this.postLandingShown && (snapshot.landingOutcome === 'CRASH' || snapshot.canopyPacked)) {
          this.postLandingShown = true;
          this.postLandingEl.classList.remove('hidden');
          this.postLandingEl.classList.toggle('wasted', snapshot.landingOutcome === 'CRASH');
          if (snapshot.landingOutcome === 'CLEAN') {
            this.postTitleEl.textContent = 'CLEAN LANDING!';
            this.postDescEl.textContent = 'Soft touchdown on the steppe.';
          } else if (snapshot.landingOutcome === 'PLF') {
            this.postTitleEl.textContent = 'HARD PLF';
            this.postDescEl.textContent = 'Rough landing — flare a bit deeper near ground.';
          } else {
            this.postTitleEl.textContent = 'WASTED';
            this.postDescEl.textContent =
              snapshot.crashReason === 'POWERLINE'
                ? 'Electrocuted on high-voltage power lines!'
                : snapshot.crashReason === 'TOWER'
                  ? 'Struck the 109m antenna tower.'
                  : 'Hard impact. Check your delay, slider, or flare timing.';
          }
        }
      }
    }

    // Show/hide canopy touch sliders vs freefall joystick
    const inCanopy = snapshot.phase === 'CANOPY';
    this.touchStickZone.style.display = inCanopy ? 'none' : 'block';
    this.touchLeftSlider.classList.toggle('visible', inCanopy);
    this.touchRightSlider.classList.toggle('visible', inCanopy);
    this.touchActionBtn.style.display =
      snapshot.phase === 'LANDED' || snapshot.phase === 'CRASHED' || (inCanopy && snapshot.togglesUnstowed)
        ? 'none'
        : 'flex';
  }
}
