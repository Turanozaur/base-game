import { showVersionNotice } from './ui/versionNotice';
import './ui/styles.css';
import RAPIER from '@dimforge/rapier3d-compat';
import { SoundEngine } from './audio';
import { BaseJumpSimulation, clamp, SPAWN_HEADING_RAD, type WindConfig } from './physics';
import { WorldScene } from './scene';
import { GameHud, InputManager } from './ui';
import { initAnalytics } from './analytics';

async function bootstrap() {
  initAnalytics();
  await showVersionNotice();
  // Initialize Rapier WASM (used for terrain/tower colliders and ragdoll expansion)
  await RAPIER.init();

  const app = document.getElementById('app');
  if (!app) throw new Error('Missing #app root');

  const sim = new BaseJumpSimulation(
    {
      deploymentMethod: 'boc',
      sliderConfig: 'slider-off',
      pcSizeInches: 40,
      bridleLengthM: 2.9,
    },
    rollWind()
  );

  const world = new WorldScene(app);
  const sound = new SoundEngine();

  const unlockAudio = () => {
    sound.initOnGesture();
    if (sound.isRunning()) {
      window.removeEventListener('touchend', unlockAudio, true);
      window.removeEventListener('click', unlockAudio, true);
      window.removeEventListener('keydown', unlockAudio, true);
    }
  };
  // Use capture phase so e.stopPropagation() on touch controls/buttons never blocks audio unlock!
  window.addEventListener('touchend', unlockAudio, { capture: true, passive: true });
  window.addEventListener('click', unlockAudio, { capture: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });

  const resetGame = () => {
    sim.reset();
    sim.windField.setConfig(rollWind());
    hud.applyWind(sim.windField.getConfig());
    world.snapCameraBehind(SPAWN_HEADING_RAD);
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
      onToggleMute: () => {
        sound.initOnGesture();
        const next = !sound.isMuted();
        sound.setMuted(next);
        return next;
      },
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

function rollWind(): WindConfig {
  // A little different each launch and reset — still the same kind of day.
  const speed = Math.round(clamp(4 + (Math.random() - 0.42) * 3.2, 1.5, 7) * 2) / 2;
  let directionDeg = Math.round(((Math.random() - 0.5) * 80) / 5) * 5;
  if (directionDeg < 0) directionDeg += 360;
  return { baseSpeedMs: speed, directionDeg, gustStrength: 1 };
}

bootstrap().catch((err) => {
  console.error('Failed to start simulator:', err);
});
