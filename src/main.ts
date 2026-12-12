import './ui/styles.css';
import RAPIER from '@dimforge/rapier3d-compat';
import { SoundEngine } from './audio';
import { BaseJumpSimulation } from './physics';
import { WorldScene } from './scene';
import { GameHud, InputManager } from './ui';

async function bootstrap() {
  // Initialize Rapier WASM (used for terrain/tower colliders and ragdoll expansion)
  await RAPIER.init();

  const app = document.getElementById('app');
  if (!app) throw new Error('Missing #app root');

  const sim = new BaseJumpSimulation(
    {
      deploymentMethod: 'boc',
      sliderConfig: 'slider-off',
      pcSizeInches: 42,
      bridleLengthM: 2.7,
    },
    {
      baseSpeedMs: 4.0,
      directionDeg: 0,
      gustStrength: 1.0,
    }
  );

  const world = new WorldScene(app);
  const sound = new SoundEngine();

  const unlockAudio = () => {
    sound.initOnGesture();
    if (sound.isRunning()) {
      window.removeEventListener('touchstart', unlockAudio);
      window.removeEventListener('touchend', unlockAudio);
      window.removeEventListener('click', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    }
  };
  window.addEventListener('touchstart', unlockAudio, { passive: true });
  window.addEventListener('touchend', unlockAudio, { passive: true });
  window.addEventListener('click', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  const resetGame = () => {
    sim.reset();
    world.snapCameraBehind(0);
  };

  const input = new InputManager(
    world.renderer.domElement,
    (dyaw, dpitch) => world.addOrbitDelta(dyaw, dpitch)
  );

  const hud = new GameHud(
    app,
    sim.getRigConfig(),
    sim.windField.getConfig(),
    input,
    {
      onRigChange: (cfg) => sim.setRigConfig(cfg),
      onWindChange: (cfg) => sim.windField.setConfig(cfg),
      onReset: resetGame,
    }
  );

  let lastTime = performance.now();
  let elapsedSec = 0;

  const loop = (now: number) => {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    elapsedSec += dt;

    const preSnapshot = sim.getSnapshot();
    const ctrl = input.poll(world.getAimYaw(), preSnapshot.phase, preSnapshot.togglesUnstowed);

    sim.step(dt, ctrl);

    const snapshot = sim.getSnapshot();
    const rig = sim.getRigConfig();
    const windCfg = sim.windField.getConfig();

    world.update(
      dt,
      elapsedSec,
      snapshot,
      rig.sliderConfig === 'slider-up',
      rig.deploymentMethod === 'boc',
      sim.windField.getBlowDirection(),
      windCfg.baseSpeedMs
    );
    sound.update(snapshot, rig.sliderConfig === 'slider-off');
    hud.update(snapshot, rig);

    requestAnimationFrame(loop);
  };

  requestAnimationFrame(loop);
}

bootstrap().catch((err) => {
  console.error('Failed to start simulator:', err);
});
