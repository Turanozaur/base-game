import * as THREE from 'three';

/** Procedural ripstop nylon texture with cell seams & GTA SA-style baked shading */
export function createCanopyRipstopTexture(baseHex: string, accentHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle fabric gradient for mid-2000s baked lighting feel
  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, 'rgba(255,255,255,0.12)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Ripstop grid
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 1;
  const step = 16;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Reinforced rib seams
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#08080a';
  ctx.strokeRect(2, 2, size - 4, size - 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural GTA SA-style clothing texture with baked folds & seams */
export function createClothingTexture(baseHex: string, foldHex: string, withZipper = false): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle fabric weave noise
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  // Painted fabric folds (classic mid-2000s character texture look)
  ctx.strokeStyle = foldHex;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.45;
  for (let y = 24; y < size; y += 38) {
    ctx.beginPath();
    ctx.moveTo(12, y);
    ctx.quadraticCurveTo(size * 0.5, y + (y % 76 === 24 ? 10 : -8), size - 12, y + 4);
    ctx.stroke();
  }

  if (withZipper) {
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#383b42';
    ctx.fillRect(size * 0.48, 0, 8, size);
    ctx.fillStyle = '#6e737d';
    for (let y = 6; y < size; y += 10) {
      ctx.fillRect(size * 0.49, y, 4, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Black BASE rig texture with Cordura weave, stitched flaps & yellow vertical stripe */
export function createRigTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#141518';
  ctx.fillRect(0, 0, w, h);

  // Cordura weave
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let y = 0; y < h; y += 4) {
    for (let x = 0; x < w; x += 4) {
      if ((x + y) % 8 === 0) ctx.fillRect(x, y, 2, 2);
    }
  }

  // Stitched pin-cover flap lines
  ctx.strokeStyle = '#2d3038';
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 12, w - 20, h - 24);
  ctx.beginPath();
  ctx.moveTo(12, h * 0.35);
  ctx.lineTo(w - 12, h * 0.35);
  ctx.moveTo(12, h * 0.72);
  ctx.lineTo(w - 12, h * 0.72);
  ctx.stroke();

  // Full-length vertical yellow stripe
  ctx.fillStyle = '#f2c811';
  ctx.fillRect(w * 0.41, 0, w * 0.18, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
