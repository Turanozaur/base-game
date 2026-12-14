import { clamp, type ControlInput, type FlightPhase } from '../physics';

export class InputManager {
  private keys = new Set<string>();
  private actionHeld = false;
  private prevActionHeld = false;
  private touchActionHeld = false;

  private stickX = 0;
  private stickY = 0;
  private leftSlider = 0; // -1 (front riser) .. +1 (pull down toggle/rear)
  private rightSlider = 0;

  private isDraggingCamera = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activeCameraPointerId: number | null = null;

  public readonly isTouchDevice: boolean;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onOrbitDelta: (dyaw: number, dpitch: number) => void
  ) {
    this.isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.bindKeyboard();
    this.bindPointerOrbit();
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        this.actionHeld = true;
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.actionHeld = false;
      }
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.actionHeld = false;
      this.touchActionHeld = false;
    });
  }

  private bindPointerOrbit(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.activeCameraPointerId !== null) return;
      this.activeCameraPointerId = e.pointerId;
      this.isDraggingCamera = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDraggingCamera || e.pointerId !== this.activeCameraPointerId) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      const sign = e.pointerType === 'touch' ? -1 : 1;
      this.onOrbitDelta(-dx * 0.006 * sign, dy * 0.005 * sign);
    });

    const endDrag = (e: PointerEvent) => {
      if (e.pointerId === this.activeCameraPointerId) {
        this.isDraggingCamera = false;
        this.activeCameraPointerId = null;
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  public setTouchStick(x: number, y: number): void {
    this.stickX = clamp(x, -1, 1);
    this.stickY = clamp(y, -1, 1);
  }

  public setTouchAction(held: boolean): void {
    this.touchActionHeld = held;
  }

  public setTouchSliders(left: number, right: number): void {
    this.leftSlider = this.shapeCanopySlider(left);
    this.rightSlider = this.shapeCanopySlider(right);
  }

  /** Softer through the travel. Front risers (negative) are eased more — that end of the slider is short. */
  private shapeCanopySlider(v: number): number {
    const clamped = clamp(v, -1, 1);
    const mag = Math.abs(clamped);
    if (mag < 1e-4) return 0;
    const eased = clamped < 0 ? Math.pow(mag, 1.65) : Math.pow(mag, 1.22);
    return Math.sign(clamped) * eased;
  }

  public poll(aimYaw: number, phase: FlightPhase, togglesUnstowed: boolean): ControlInput {
    const kLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const kRight = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const kFwd = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const kBack = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;

    const held = this.actionHeld || this.touchActionHeld;
    const justPressed = held && !this.prevActionHeld;
    const justReleased = !held && this.prevActionHeld;
    this.prevActionHeld = held;

    const isWalking = phase === 'PLATFORM' || phase === 'LANDED';
    const stickMag = Math.hypot(this.stickX, this.stickY);
    let sx = this.stickX;
    let sy = this.stickY;
    if (isWalking && stickMag > 0.001) {
      // Slightly gentler, progressive mobile stick curve when walking on platform/ground
      const shapedMag = Math.pow(Math.min(1, stickMag), 1.35) * 0.82;
      const ratio = shapedMag / stickMag;
      sx *= ratio;
      sy *= ratio;
    }

    const moveX = clamp(kRight - kLeft + sx, -1, 1);
    const moveY = clamp(kFwd - kBack + sy, -1, 1);

    let leftControl = this.leftSlider;
    let rightControl = this.rightSlider;
    let flareControl = 0;

    if (phase === 'CANOPY' || phase === 'DEPLOYING') {
      if (kFwd) {
        // W (Front Risers): -1 on both, or asymmetric front-riser turn when combined with A/D
        if (kLeft && !kRight) {
          leftControl = -1;
          rightControl = -0.25;
        } else if (kRight && !kLeft) {
          leftControl = -0.25;
          rightControl = -1;
        } else {
          leftControl = -1;
          rightControl = -1;
        }
      } else if (kBack || (togglesUnstowed && held)) {
        // S / Space (Brakes / Flare): combined with A/D produces a flat braked turn
        flareControl = 1;
        if (kLeft && !kRight) {
          leftControl = 1;
          rightControl = 0.55;
        } else if (kRight && !kLeft) {
          leftControl = 0.55;
          rightControl = 1;
        }
      } else {
        if (kLeft) leftControl = Math.max(leftControl, 1);
        if (kRight) rightControl = Math.max(rightControl, 1);
      }
    }

    return {
      moveX,
      moveY,
      aimYaw,
      actionHeld: held,
      actionJustPressed: justPressed,
      actionJustReleased: justReleased,
      leftControl,
      rightControl,
      flareControl,
      rearRiserLeft: 0,
      rearRiserRight: 0,
    };
  }
}
