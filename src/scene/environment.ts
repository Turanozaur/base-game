import * as THREE from 'three';
import {
  ANTENNA_HEIGHT_M,
  PLATFORM_HALF_X_M,
  PLATFORM_HALF_Z_M,
  getTowerHalfWidthAtY,
} from '../physics';
import { createRustySteelTexture } from './textures';

export interface EnvironmentRefs {
  windsockGround: THREE.Group;
  beaconLights: THREE.Mesh[];
}

function createSteppeGroundTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Real Baiserke steppe satellite palette: warm rusty-ochre earth & dry scrub patches
  ctx.fillStyle = '#68503e';
  ctx.fillRect(0, 0, size, size);

  // Dark olive-brown scrub & lighter dusty earth patches (matching Google Maps satellite view)
  for (let i = 0; i < 7000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 3 + Math.random() * 14;
    const shade = Math.random();
    if (shade < 0.36) {
      ctx.fillStyle = 'rgba(72, 68, 48, 0.34)'; // dark steppe scrub patch
    } else if (shade < 0.72) {
      ctx.fillStyle = 'rgba(116, 86, 62, 0.28)'; // rusty soil
    } else {
      ctx.fillStyle = 'rgba(148, 122, 90, 0.2)'; // dusty patches
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Note: ground plane is 1800x1800m so distant roads & Space Center sit at realistic unreachable scale
  // Center (512, 512) = Antenna at (0, 0). Scale: 1024px = 1800m => 1m ≈ 0.569px
  const mToPx = (m: number) => 512 + m * (1024 / 1800);

  // 1. Main dirt road with ~115-deg bend clearly visible South-Southeast of the antenna
  ctx.strokeStyle = 'rgba(196, 174, 142, 0.75)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(mToPx(520), mToPx(18));
  ctx.lineTo(mToPx(48), mToPx(28));
  ctx.quadraticCurveTo(mToPx(30), mToPx(30), mToPx(12), mToPx(44));
  ctx.lineTo(mToPx(-55), mToPx(86));
  ctx.quadraticCurveTo(mToPx(-140), mToPx(135), mToPx(-420), mToPx(280));
  ctx.stroke();

  // 2. Eastern power-line (ЛЭП) dirt corridor running NNE <-> SSW (~160m East of antenna)
  ctx.strokeStyle = 'rgba(178, 156, 126, 0.58)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(mToPx(290), mToPx(-700));
  ctx.lineTo(mToPx(40), mToPx(700));
  ctx.stroke();

  ctx.strokeStyle = 'rgba(162, 142, 114, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(mToPx(306), mToPx(-700));
  ctx.lineTo(mToPx(56), mToPx(700));
  ctx.stroke();

  // 3. Distant Western A3 highway (~460m West, unreachable)
  ctx.strokeStyle = 'rgba(145, 142, 136, 0.72)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(mToPx(-440), mToPx(-850));
  ctx.lineTo(mToPx(-490), mToPx(850));
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createWindsock(): THREE.Group {
  const group = new THREE.Group();

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.04, 3.2, 8),
    new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.6, roughness: 0.4 })
  );
  pole.position.y = 1.6;
  pole.castShadow = true;
  group.add(pole);

  const sockPivot = new THREE.Group();
  sockPivot.position.y = 3.1;
  sockPivot.name = 'sockPivot';

  // Orange & white striped cone
  const sockGeo = new THREE.CylinderGeometry(0.12, 0.32, 1.5, 12, 1, true);
  sockGeo.rotateX(Math.PI / 2);
  sockGeo.translate(0, 0, 0.75);
  const sockMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    side: THREE.DoubleSide,
    roughness: 0.7,
  });
  const sock = new THREE.Mesh(sockGeo, sockMat);
  sockPivot.add(sock);
  group.add(sockPivot);

  return group;
}

function createLatticeAntenna(beaconLights: THREE.Mesh[]): THREE.Group {
  const tower = new THREE.Group();
  const rustyTex = createRustySteelTexture();
  const steelMat = new THREE.MeshStandardMaterial({
    map: rustyTex,
    color: 0xd2c8be,
    metalness: 0.22,
    roughness: 0.8,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    map: rustyTex,
    color: 0xc4a394,
    metalness: 0.16,
    roughness: 0.88,
  });

  // 4 tapered corner legs (built per tier for smooth concave flare)
  const legCorners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  const addBeam = (p1: THREE.Vector3, p2: THREE.Vector3, radius: number, mat: THREE.Material) => {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    if (len < 0.01) return;
    const geo = new THREE.CylinderGeometry(radius, radius, len, 6);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(p1).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    tower.add(mesh);
  };

  // Horizontal tiers + X-braces (stepped along curved taper)
  const tiers = 22;
  for (let i = 0; i < tiers; i++) {
    const y0 = (i / tiers) * ANTENNA_HEIGHT_M;
    const y1 = ((i + 1) / tiers) * ANTENNA_HEIGHT_M;
    const hw0 = getTowerHalfWidthAtY(y0);
    const hw1 = getTowerHalfWidthAtY(y1);

    for (let side = 0; side < 4; side++) {
      const [ax, az] = legCorners[side];
      const [bx, bz] = legCorners[(side + 1) % 4];

      const a0 = new THREE.Vector3(ax * hw0, y0, az * hw0);
      const b0 = new THREE.Vector3(bx * hw0, y0, bz * hw0);
      const a1 = new THREE.Vector3(ax * hw1, y1, az * hw1);
      const b1 = new THREE.Vector3(bx * hw1, y1, bz * hw1);

      // Corner leg segment (follows curved taper cleanly!)
      addBeam(a0, a1, 0.14 - (i / tiers) * 0.05, steelMat);
      // Horizontal ring at y1
      addBeam(a1, b1, 0.065, steelMat);
      // X-braces
      addBeam(a0, b1, 0.048, rustMat);
      addBeam(b0, a1, 0.048, rustMat);
    }
  }

  // Vertical climbing ladder up the center of the mast (0m -> 109m)
  const ladderZ = 0.25;
  const ladderHalfW = 0.24;
  addBeam(
    new THREE.Vector3(-ladderHalfW, 0, ladderZ),
    new THREE.Vector3(-ladderHalfW, ANTENNA_HEIGHT_M, ladderZ),
    0.025,
    steelMat
  );
  addBeam(
    new THREE.Vector3(ladderHalfW, 0, ladderZ),
    new THREE.Vector3(ladderHalfW, ANTENNA_HEIGHT_M, ladderZ),
    0.025,
    steelMat
  );

  // Instanced ladder rungs every 0.42m
  const rungCount = Math.floor(ANTENNA_HEIGHT_M / 0.42);
  const rungGeo = new THREE.CylinderGeometry(0.015, 0.015, ladderHalfW * 2, 6);
  rungGeo.rotateZ(Math.PI / 2);
  const rungs = new THREE.InstancedMesh(rungGeo, steelMat, rungCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < rungCount; i++) {
    dummy.position.set(0, 0.4 + i * 0.42, ladderZ);
    dummy.updateMatrix();
    rungs.setMatrixAt(i, dummy.matrix);
  }
  rungs.instanceMatrix.needsUpdate = true;
  tower.add(rungs);

  // Walkable T-shaped top platform at y = 109m with a ladder hatch opening at (0, z=0.25)
  const platW = PLATFORM_HALF_X_M * 2;
  const platD = PLATFORM_HALF_Z_M * 2;
  const deckTex = rustyTex.clone();
  deckTex.repeat.set(4, 2);
  const deckMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    color: 0xc4b6a8,
    metalness: 0.2,
    roughness: 0.84,
  });

  const hatchX = 0;
  const hatchZ = 0.25;
  const hatchHalfW = 0.36;
  const hatchHalfD = 0.34;

  const addDeckSlab = (xMin: number, xMax: number, zMin: number, zMax: number) => {
    const w = xMax - xMin;
    const d = zMax - zMin;
    if (w <= 0.01 || d <= 0.01) return;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), deckMat);
    slab.position.set((xMin + xMax) * 0.5, ANTENNA_HEIGHT_M - 0.09, (zMin + zMax) * 0.5);
    slab.receiveShadow = true;
    slab.castShadow = true;
    tower.add(slab);
  };

  // Left & right full-depth wings
  addDeckSlab(-platW * 0.5, hatchX - hatchHalfW, -platD * 0.5, platD * 0.5);
  addDeckSlab(hatchX + hatchHalfW, platW * 0.5, -platD * 0.5, platD * 0.5);
  // Strips in front of & behind the ladder hatch
  addDeckSlab(hatchX - hatchHalfW, hatchX + hatchHalfW, -platD * 0.5, hatchZ - hatchHalfD);
  addDeckSlab(hatchX - hatchHalfW, hatchX + hatchHalfW, hatchZ + hatchHalfD, platD * 0.5);

  // Hatch rim frame
  addBeam(
    new THREE.Vector3(hatchX - hatchHalfW, ANTENNA_HEIGHT_M + 0.02, hatchZ - hatchHalfD),
    new THREE.Vector3(hatchX + hatchHalfW, ANTENNA_HEIGHT_M + 0.02, hatchZ - hatchHalfD),
    0.02,
    steelMat
  );
  addBeam(
    new THREE.Vector3(hatchX - hatchHalfW, ANTENNA_HEIGHT_M + 0.02, hatchZ + hatchHalfD),
    new THREE.Vector3(hatchX + hatchHalfW, ANTENNA_HEIGHT_M + 0.02, hatchZ + hatchHalfD),
    0.02,
    steelMat
  );

  // Two ~19cm horizontal support pipes running lengthwise underneath & protruding ~18cm past ends
  for (const sz of [-1, 1]) {
    const pz = sz * (PLATFORM_HALF_Z_M + 0.06);
    addBeam(
      new THREE.Vector3(-(PLATFORM_HALF_X_M + 0.18), ANTENNA_HEIGHT_M - 0.22, pz),
      new THREE.Vector3(PLATFORM_HALF_X_M + 0.18, ANTENNA_HEIGHT_M - 0.22, pz),
      0.095,
      steelMat
    );
  }

  // Guardrails around T-platform (height 1.05m)
  const railH = 1.05;
  const rx = PLATFORM_HALF_X_M;
  const rz = PLATFORM_HALF_Z_M;
  const railCorners: [number, number][] = [
    [-rx, -rz],
    [rx, -rz],
    [rx, rz],
    [-rx, rz],
  ];

  // Intermediate posts along the 6m length
  for (const px of [-rx * 0.35, rx * 0.35]) {
    for (const pz of [-rz, rz]) {
      addBeam(
        new THREE.Vector3(px, ANTENNA_HEIGHT_M, pz),
        new THREE.Vector3(px, ANTENNA_HEIGHT_M + railH, pz),
        0.032,
        steelMat
      );
    }
  }

  for (let i = 0; i < 4; i++) {
    const [x1, z1] = railCorners[i];
    const [x2, z2] = railCorners[(i + 1) % 4];
    addBeam(
      new THREE.Vector3(x1, ANTENNA_HEIGHT_M, z1),
      new THREE.Vector3(x1, ANTENNA_HEIGHT_M + railH, z1),
      0.04,
      steelMat
    );
    addBeam(
      new THREE.Vector3(x1, ANTENNA_HEIGHT_M + railH, z1),
      new THREE.Vector3(x2, ANTENNA_HEIGHT_M + railH, z2),
      0.035,
      steelMat
    );
    addBeam(
      new THREE.Vector3(x1, ANTENNA_HEIGHT_M + railH * 0.5, z1),
      new THREE.Vector3(x2, ANTENNA_HEIGHT_M + railH * 0.5, z2),
      0.025,
      steelMat
    );
    addBeam(
      new THREE.Vector3(x1, ANTENNA_HEIGHT_M, z1),
      new THREE.Vector3(x2, ANTENNA_HEIGHT_M + railH, z2),
      0.02,
      rustMat
    );
  }

  // Four smaller red aviation obstruction lights at the 4 corners of the platform
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff1e1e,
    emissive: 0xff1100,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const beaconPositions: [number, number][] = [
    [-rx, -rz],
    [rx, -rz],
    [rx, rz],
    [-rx, rz],
  ];
  for (const [bx, bz] of beaconPositions) {
    addBeam(
      new THREE.Vector3(bx, ANTENNA_HEIGHT_M + railH, bz),
      new THREE.Vector3(bx, ANTENNA_HEIGHT_M + railH + 0.22, bz),
      0.02,
      steelMat
    );
    const bulb = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.065, 0.12, 10), beaconMat.clone());
    bulb.position.set(bx, ANTENNA_HEIGHT_M + railH + 0.28, bz);
    tower.add(bulb);
    beaconLights.push(bulb);
  }

  // Small ~3m weathered metal shack right against the SE side of the tower base (used to climb onto the ladder!)
  const shackMat = new THREE.MeshStandardMaterial({
    map: rustyTex,
    color: 0x695e54,
    metalness: 0.45,
    roughness: 0.78,
  });
  const shack = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.0, 2.5), shackMat);
  shack.position.set(5.2, 1.5, 6.2);
  shack.rotation.y = -0.35;
  shack.castShadow = true;
  shack.receiveShadow = true;
  tower.add(shack);

  // Antenna legs sit directly in the steppe earth (no concrete pad)
  return tower;
}

function createSunSprite(direction: THREE.Vector3): THREE.Sprite {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  // A few faint shafts from the lower half, opening toward the camera.
  const rayCount = 5;
  for (let i = 0; i < rayCount; i++) {
    const angle = Math.PI / 2 + (i - (rayCount - 1) / 2) * 0.34;
    const length = 118 + (i % 2) * 22;
    const width = 20 + (i % 2) * 8;
    g.save();
    g.translate(cx, cy);
    g.rotate(angle);
    const fade = g.createLinearGradient(36, 0, length, 0);
    fade.addColorStop(0, 'rgba(255, 244, 214, 0.28)');
    fade.addColorStop(0.35, 'rgba(255, 220, 160, 0.1)');
    fade.addColorStop(1, 'rgba(255, 206, 140, 0)');
    g.fillStyle = fade;
    g.beginPath();
    g.moveTo(22, -3);
    g.lineTo(length, -width);
    g.lineTo(length, width);
    g.closePath();
    g.fill();
    g.restore();
  }

  const halo = g.createRadialGradient(cx, cy, 0, cx, cy, 46);
  halo.addColorStop(0, 'rgba(255, 255, 248, 1)');
  halo.addColorStop(0.22, 'rgba(255, 246, 214, 0.95)');
  halo.addColorStop(0.55, 'rgba(255, 214, 150, 0.35)');
  halo.addColorStop(1, 'rgba(255, 190, 120, 0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(cx, cy, 46, 0, Math.PI * 2);
  g.fill();

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(canvas),
      transparent: true,
      depthWrite: false,
      fog: false,
    }),
  );
  sprite.position.copy(direction).multiplyScalar(900);
  sprite.scale.set(380, 380, 1);
  sprite.renderOrder = 2;
  return sprite;
}

export function buildSteppeEnvironment(scene: THREE.Scene): EnvironmentRefs {
  // Frosty late-November steppe sky & crisp cold haze
  scene.background = new THREE.Color(0xc9d3df);
  scene.fog = new THREE.FogExp2(0xd5c8b6, 0.00072);

  // Same sun as before, swung 40° left. Looking south, left is +X.
  const sunPosition = new THREE.Vector3(84, 32, 179);
  const sunDirection = sunPosition.clone().normalize();

  // Sky dome: zenith blue, warm horizon, sun disc and soft crepuscular shafts.
  const skyGeo = new THREE.SphereGeometry(1800, 64, 32);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x3a6ea5) },
      midColor: { value: new THREE.Color(0x8eb4d4) },
      horizonColor: { value: new THREE.Color(0xe7c4a4) },
      sunDirection: { value: sunDirection },
      sunColor: { value: new THREE.Color(0xfff3d2) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDirection;
      uniform vec3 sunColor;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float above = max(dir.y, 0.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.16, above));
        col = mix(col, topColor, smoothstep(0.14, 0.7, above));

        float sunAmt = max(dot(dir, sunDirection), 0.0);
        vec3 warmHorizon = vec3(0.99, 0.72, 0.46);
        col = mix(col, warmHorizon, pow(sunAmt, 1.6) * smoothstep(0.42, 0.0, above) * 0.9);

        col += sunColor * pow(sunAmt, 5.0) * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));
  scene.add(createSunSprite(sunDirection));

  // Frosty late-November sunlight, keyed to the same direction as the sky disc.
  const hemi = new THREE.HemisphereLight(0xc5dff6, 0x8d7560, 0.62);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d4, 2.55);
  sun.position.copy(sunPosition);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 550;
  const d = 140;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
  scene.add(sun);

  // Steppe ground (1800x1800m mapped 1:1 to real Baiserke satellite roads!)
  const groundTex = createSteppeGroundTexture();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1800, 1800),
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.95,
      metalness: 0.0,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Outer steppe skirt beyond 1800m so horizon stays seamless
  const outerGround = new THREE.Mesh(
    new THREE.RingGeometry(895, 1500, 32),
    new THREE.MeshStandardMaterial({ color: 0x664e3d, roughness: 0.95 })
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.05;
  scene.add(outerGround);

  // Zailiyskiy Alatau mountain ridge on the SOUTH (+Z) horizon, flat open steppe to the North (-Z)!
  const ridgePoints = 72;
  const ridgeGeo = new THREE.CylinderGeometry(980, 1020, 140, ridgePoints, 1, true);
  const posAttr = ridgeGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const y = posAttr.getY(i);
    if (y > 0) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const ang = Math.atan2(z, x);
      const southWeight = Math.max(0, z / 980); // 1 on South (+Z), 0 on North (-Z)
      const peak =
        (Math.sin(ang * 4) * 28 + Math.cos(ang * 9) * 18 + Math.sin(ang * 15) * 10 + 75) *
        Math.pow(southWeight, 0.75);
      posAttr.setY(i, Math.max(2, peak));
    } else {
      posAttr.setY(i, -5);
    }
  }
  ridgeGeo.computeVertexNormals();
  const ridgeColors = new Float32Array(posAttr.count * 3);
  const foothill = new THREE.Color(0x6a6156);
  const rock = new THREE.Color(0x7d8794);
  const snow = new THREE.Color(0xd7dee6);
  const painted = new THREE.Color();
  for (let i = 0; i < posAttr.count; i++) {
    const h = posAttr.getY(i);
    const rockMix = THREE.MathUtils.smoothstep(h, 8, 46);
    const snowMix = THREE.MathUtils.smoothstep(h, 62, 108);
    painted.copy(foothill).lerp(rock, rockMix).lerp(snow, snowMix);
    ridgeColors[i * 3] = painted.r;
    ridgeColors[i * 3 + 1] = painted.g;
    ridgeColors[i * 3 + 2] = painted.b;
  }
  ridgeGeo.setAttribute('color', new THREE.BufferAttribute(ridgeColors, 3));
  const ridge = new THREE.Mesh(
    ridgeGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.BackSide,
    })
  );
  scene.add(ridge);

  // Landing Zone (LZ) target ring just South of the curving dirt road
  const lzRing = new THREE.Mesh(
    new THREE.RingGeometry(4.5, 5.4, 32),
    new THREE.MeshBasicMaterial({ color: 0xe6b84c, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
  );
  lzRing.rotation.x = -Math.PI / 2;
  lzRing.position.set(-10, 0.04, 48);
  scene.add(lzRing);

  // 109m Antenna Tower
  const beaconLights: THREE.Mesh[] = [];
  const tower = createLatticeAntenna(beaconLights);
  scene.add(tower);

  // Windsock ONLY on the ground landing area
  const windsockGround = createWindsock();
  windsockGround.position.set(6, 0, 42);
  scene.add(windsockGround);

  // Black Nissan Tiida parked back on the outer/LZ side of the road (away from antenna)
  const car = createBlackNissanTiida();
  car.position.set(-16, 0, 52);
  car.rotation.y = 0.65;
  scene.add(car);

  // High-Voltage Power Lines (ЛЭП) along the Eastern NNE-SSW corridor (~135m East of antenna)
  buildPowerLines(scene);

  // Kokterek Center of Space Communication (~215m-410m North: perimeter fence + white circular complex)
  buildSpaceCenter(scene);

  // Scattered low-poly steppe scrub bushes & dry grass tufts (InstancedMesh)
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x5c5338, roughness: 0.95 });
  const bushGeo = new THREE.DodecahedronGeometry(0.75, 0);
  for (let i = 0; i < 70; i++) {
    const ang = i * 2.39996; // golden angle
    const dist = 16 + Math.sqrt(i) * 14;
    const bx = Math.cos(ang) * dist;
    const bz = Math.sin(ang) * dist;
    const bush = new THREE.Mesh(bushGeo, bushMat);
    const sc = 0.6 + (i % 5) * 0.28;
    bush.scale.set(sc * 1.3, sc * 0.65, sc * 1.1);
    bush.position.set(bx, sc * 0.25, bz);
    bush.rotation.y = ang;
    bush.receiveShadow = true;
    scene.add(bush);
  }

  // Knee-high dry late-November steppe grass across LZ & steppe (~0.48 - 0.65m tall, 1 draw call!)
  const grassCount = 2600;
  const bladeGeo = new THREE.ConeGeometry(0.06, 0.56, 3);
  bladeGeo.translate(0, 0.28, 0);
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x94835c,
    roughness: 0.95,
  });
  const grassInstanced = new THREE.InstancedMesh(bladeGeo, grassMat, grassCount);
  const gDummy = new THREE.Object3D();
  for (let i = 0; i < grassCount; i++) {
    // Concentrate around landing zone (z~55) and steppe around tower
    const ang = i * 2.39996;
    const dist = 4 + Math.sqrt(i / grassCount) * 125;
    const gx = Math.cos(ang) * dist + (i % 7 - 3) * 0.6;
    const gz = Math.sin(ang) * dist + 20 + ((i * 3) % 7 - 3) * 0.6;
    const hScale = 0.8 + ((i * 17) % 10) * 0.045;
    gDummy.position.set(gx, 0, gz);
    gDummy.rotation.set(((i % 5) - 2) * 0.08, ang, (((i * 3) % 5) - 2) * 0.08);
    gDummy.scale.set(1.2, hScale, 1.2);
    gDummy.updateMatrix();
    grassInstanced.setMatrixAt(i, gDummy.matrix);
  }
  grassInstanced.instanceMatrix.needsUpdate = true;
  grassInstanced.receiveShadow = true;
  scene.add(grassInstanced);

  // Real tree clusters mapped from Google Maps satellite screenshots:
  // - 2 lone trees just South-Southwest by the dirt road (-18, 38) & (-26, 56)
  // - Grove ~95m West (-95, 14)
  // - Scattered steppe trees along the Eastern ЛЭП corridor
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b3129, roughness: 0.95 });
  const treePositions: [number, number, number][] = [
    [-19, 39, 1.15],
    [-25, 56, 1.05],
    [-92, 10, 1.3],
    [-98, 18, 1.15],
    [-86, 20, 1.2],
    [-102, 12, 0.95],
    [88, 95, 1.2],
    [138, -75, 1.1],
  ];
  for (const [tx, tz, scale] of treePositions) {
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * scale, 0.22 * scale, 3.6 * scale, 7), trunkMat);
    trunk.position.y = 1.8 * scale;
    trunk.castShadow = true;
    tree.add(trunk);

    for (let b = 0; b < 4; b++) {
      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.04 * scale, 0.09 * scale, 2.1 * scale, 5), trunkMat);
      branch.position.set(Math.cos(b * 1.6) * 0.55 * scale, (3.1 + b * 0.25) * scale, Math.sin(b * 1.6) * 0.55 * scale);
      branch.rotation.z = (b % 2 === 0 ? 1 : -1) * 0.55;
      branch.rotation.x = Math.sin(b) * 0.4;
      branch.castShadow = true;
      tree.add(branch);
    }
    tree.position.set(tx, 0, tz);
    scene.add(tree);
  }

  return {
    windsockGround,
    beaconLights,
  };
}

function buildPowerLines(scene: THREE.Scene): void {
  const pylonMat = new THREE.MeshStandardMaterial({ color: 0x4b4c50, metalness: 0.6, roughness: 0.55 });
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1e2024 });

  // 11 slim pylons extending far into the horizon along (290, -700) -> (40, +700) (~160m East of antenna)
  const pylonCount = 11;
  const pylonCoords: [number, number][] = [];
  for (let i = 0; i < pylonCount; i++) {
    const t = i / (pylonCount - 1);
    pylonCoords.push([290 + (40 - 290) * t, -700 + (700 - -700) * t]);
  }

  const wireAttachOffsets: [number, number, number][] = [
    [-3.1, 15.5, 0],
    [3.1, 15.5, 0],
    [0, 19.5, 0],
  ];
  const worldWireAnchors: THREE.Vector3[][] = [];

  for (const [px, pz] of pylonCoords) {
    const pylon = new THREE.Group();
    pylon.position.set(px, 0, pz);
    pylon.rotation.y = -0.23; // aligned with NNE-SSW corridor

    // Slimmer tapered steel pylon (21m tall)
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.72, 21, 4), pylonMat);
    mast.position.y = 10.5;
    mast.castShadow = true;
    pylon.add(mast);

    // Slimmer upper & lower cross-arms
    const arm1 = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.22, 0.24), pylonMat);
    arm1.position.y = 15.5;
    pylon.add(arm1);

    const arm2 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 0.2), pylonMat);
    arm2.position.y = 19.5;
    pylon.add(arm2);

    scene.add(pylon);
    pylon.updateMatrixWorld(true);

    const anchors = wireAttachOffsets.map(([ox, oy, oz]) =>
      new THREE.Vector3(ox, oy, oz).applyMatrix4(pylon.matrixWorld)
    );
    worldWireAnchors.push(anchors);
  }

  // Sagging catenary power cables between consecutive pylons
  for (let i = 0; i < worldWireAnchors.length - 1; i++) {
    for (let w = 0; w < wireAttachOffsets.length; w++) {
      const a = worldWireAnchors[i][w];
      const b = worldWireAnchors[i + 1][w];
      const pts: THREE.Vector3[] = [];
      const segs = 10;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const p = new THREE.Vector3().lerpVectors(a, b, t);
        p.y -= Math.sin(t * Math.PI) * 3.0;
        pts.push(p);
      }
      const wireGeo = new THREE.BufferGeometry().setFromPoints(pts);
      scene.add(new THREE.Line(wireGeo, wireMat));
    }
  }
}

function buildSpaceCenter(scene: THREE.Scene): void {
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xa69d8e, roughness: 0.92 });
  const whiteBldgMat = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.72 });
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.45, metalness: 0.25 });

  // Huge, unreachable Kokterek Space Center perimeter wall (~380m-660m North, well west of power lines)
  const fencePts: [number, number][] = [
    [-310, -455],
    [10, -375],
    [185, -395],
    [230, -640],
    [-290, -690],
  ];

  for (let i = 0; i < fencePts.length; i++) {
    const [x1, z1] = fencePts[i];
    const [x2, z2] = fencePts[(i + 1) % fencePts.length];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 4.4, 1.2), wallMat);
    wall.position.set((x1 + x2) * 0.5, 2.2, (z1 + z2) * 0.5);
    wall.rotation.y = -Math.atan2(dz, dx);
    wall.castShadow = true;
    wall.receiveShadow = true;
    scene.add(wall);
  }

  // Main white circular Space Communication Center plaza/building (~600m North)
  const ringPlaza = new THREE.Mesh(
    new THREE.RingGeometry(36, 52, 32),
    whiteBldgMat
  );
  ringPlaza.rotation.x = -Math.PI / 2;
  ringPlaza.position.set(-40, 0.1, -595);
  scene.add(ringPlaza);

  const centerDome = new THREE.Mesh(
    new THREE.CylinderGeometry(20, 24, 14, 24),
    whiteBldgMat
  );
  centerDome.position.set(-40, 7, -595);
  centerDome.castShadow = true;
  scene.add(centerDome);

  // Large white satellite dishes inside the compound
  for (const [dx, dz] of [
    [-95, -565],
    [25, -575],
    [-35, -530],
  ]) {
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.0, 9, 8), wallMat);
    ped.position.set(dx, 4.5, dz);
    scene.add(ped);

    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(9.5, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.38),
      dishMat
    );
    dish.position.set(dx, 10.5, dz);
    dish.rotation.x = Math.PI * 0.72;
    scene.add(dish);
  }
}

function createBlackNissanTiida(): THREE.Group {
  const car = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x111216,
    metalness: 0.62,
    roughness: 0.32,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x09090c,
    roughness: 0.8,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x162230,
    metalness: 0.88,
    roughness: 0.1,
  });
  const sunroofMat = new THREE.MeshStandardMaterial({
    color: 0x080d14,
    metalness: 0.92,
    roughness: 0.08,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x161618, roughness: 0.88 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xc8ccd4, metalness: 0.82, roughness: 0.25 });

  // Nissan Tiida C11 5-door hatchback side silhouette (ExtrudeGeometry for smooth organic curves!)
  // Local 2D: X = forward (-2.1) to rear (+2.1), Y = height (0.22..1.52)
  const profile = new THREE.Shape();
  profile.moveTo(-2.08, 0.26);
  profile.lineTo(-2.12, 0.56); // front bumper
  profile.quadraticCurveTo(-2.05, 0.76, -1.85, 0.82); // rounded nose
  profile.lineTo(-1.18, 0.94); // short sloped hood
  profile.lineTo(-0.48, 1.48); // raked A-pillar windshield
  profile.quadraticCurveTo(0.25, 1.55, 1.25, 1.46); // tall rounded Tiida roof
  profile.quadraticCurveTo(1.88, 1.32, 2.04, 0.84); // curved hatchback rear
  profile.lineTo(2.08, 0.34); // rear bumper
  profile.lineTo(1.75, 0.26);
  profile.lineTo(-1.75, 0.26);
  profile.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: 1.56,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 3,
    curveSegments: 12,
  });
  // ExtrudeGeometry is in XY with depth along Z; rotate so X->Z (length) and depth->X (width)
  bodyGeo.rotateY(-Math.PI / 2);
  bodyGeo.translate(0.78, 0, 0);
  bodyGeo.computeVertexNormals();

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  car.add(bodyMesh);

  // Windshield glass
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.68, 0.04), glassMat);
  windshield.position.set(0, 1.21, -0.84);
  windshield.rotation.x = -0.88;
  car.add(windshield);

  // Rear hatch window
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.48, 0.04), glassMat);
  rearGlass.position.set(0, 1.18, 1.82);
  rearGlass.rotation.x = 0.54;
  car.add(rearGlass);

  // Side windows strip (front, rear, and C-pillar quarter window)
  const sideWin = new THREE.Mesh(new THREE.BoxGeometry(1.69, 0.34, 2.05), glassMat);
  sideWin.position.set(0, 1.19, 0.42);
  car.add(sideWin);

  // Closed sunroof on the roof
  const sunroofTrim = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.02, 0.62), trimMat);
  sunroofTrim.position.set(0, 1.545, 0.15);
  car.add(sunroofTrim);
  const sunroof = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.025, 0.54), sunroofMat);
  sunroof.position.set(0, 1.55, 0.15);
  car.add(sunroof);

  // Side mirrors
  for (const sx of [-0.9, 0.9]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.12), bodyMat);
    mirror.position.set(sx, 0.98, -0.78);
    car.add(mirror);
  }

  // Front grille with chrome bar & swept-back Tiida headlights
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.16, 0.06), trimMat);
  grille.position.set(0, 0.62, -2.14);
  car.add(grille);

  const chromeBar = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.03, 0.07), rimMat);
  chromeBar.position.set(0, 0.64, -2.145);
  car.add(chromeBar);

  const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfff3d6, emissive: 0xffe4a8, emissiveIntensity: 0.4 });
  const taillightMat = new THREE.MeshStandardMaterial({ color: 0xcc1818, emissive: 0x990000, emissiveIntensity: 0.35 });
  for (const sx of [-0.6, 0.6]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.24), headlightMat);
    hl.position.set(sx, 0.68, -1.98);
    hl.rotation.y = sx > 0 ? -0.32 : 0.32;
    hl.rotation.x = 0.22;
    car.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.12), taillightMat);
    tl.position.set(sx * 1.04, 0.88, 2.01);
    tl.rotation.x = -0.35;
    car.add(tl);
  }

  // 4 Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.22, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.23, 12);
  rimGeo.rotateZ(Math.PI / 2);

  for (const [wx, wz] of [
    [-0.81, -1.32],
    [0.81, -1.32],
    [-0.81, 1.32],
    [0.81, 1.32],
  ]) {
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.position.set(wx, 0.31, wz);
    tire.castShadow = true;
    car.add(tire);

    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.set(wx, 0.31, wz);
    car.add(rim);
  }

  return car;
}
