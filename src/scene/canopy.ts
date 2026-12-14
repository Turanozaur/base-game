import * as THREE from 'three';
import { clamp, lerp, type PhysicsSnapshot } from '../physics';
import { createCanopyRipstopTexture } from './textures';

const NUM_CELLS = 7;
// Visually scaled to 6.8m span while preserving 2.1:1 aspect ratio
const CELL_WIDTH = 1.035; // slightly wider than arc step so adjacent ribs overlap seamlessly with ZERO gaps
const ARC_STEP = 0.972; // 7 * 0.972 ≈ 6.80m span
const ARCH_RADIUS = 8.1;
const CHORD = 3.10;
const CELL_HEIGHT = 0.67; // proportional thickness (~21.6% of chord)

/** Lower-skin height in a cell's local space, including the pillow bulge. */
function sampleLowerSkinY(chordZ: number, localX: number): number {
  const halfC = CHORD * 0.5;
  const h = CELL_HEIGHT;
  const x0 = -halfC * 0.96;
  const y0 = -h * 0.45;
  const x1 = -halfC * 0.1;
  const y1 = -h * 0.36;
  const x2 = halfC;
  const y2 = -0.006;
  const a = x0 - 2 * x1 + x2;
  const b = 2 * (x1 - x0);
  const c = x0 - chordZ;
  let t = 1;
  const disc = b * b - 4 * a * c;
  if (Math.abs(a) > 1e-6 && disc >= 0) {
    const s = Math.sqrt(disc);
    const t1 = (-b + s) / (2 * a);
    const t2 = (-b - s) / (2 * a);
    if (t1 >= 0 && t1 <= 1) t = t1;
    else if (t2 >= 0 && t2 <= 1) t = t2;
    else t = clamp(t1, 0, 1);
  } else if (Math.abs(b) > 1e-6) {
    t = clamp(-c / b, 0, 1);
  }
  const omt = 1 - t;
  const y = omt * omt * y0 + 2 * omt * t * y1 + t * t * y2;
  const spanNorm = clamp((localX / (CELL_WIDTH * 0.5) + 1) * 0.5, 0, 1);
  const pillow = Math.sin(spanNorm * Math.PI);
  const lobeFactor = 0.72 + pillow * 0.46;
  const noseFactor = chordZ < -halfC * 0.5 ? 0.92 + pillow * 0.12 : 1;
  return y * lobeFactor * noseFactor;
}

const SLIDER_WIDTH = 0.66;
const SLIDER_DEPTH = 0.38;
const GROMMET_X = 0.27;
const GROMMET_Z = 0.135;

/**
 * Generates a procedural perforated mesh texture for a BASE-jumping mesh slider.
 */
function createSliderMeshTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(22, 24, 30, 0.85)';
  const step = 8;
  const bar = 3;
  for (let x = 0; x < size; x += step) {
    ctx.fillRect(x, 0, bar, size);
  }
  for (let y = 0; y < size; y += step) {
    ctx.fillRect(0, y, size, bar);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2.5);
  return tex;
}

/**
 * Builds a single pressurized ram-air cell with pillowed upper/lower lobes,
 * thick rounded leading edge, and razor-thin stitched trailing edge.
 */
function createPillowedCellGeometry(): THREE.BufferGeometry {
  const halfC = CHORD * 0.5;
  const h = CELL_HEIGHT;

  // Airfoil cross-section in XY (X = chord -halfC..+halfC, Y = height)
  const shape = new THREE.Shape();
  shape.moveTo(-halfC * 0.96, -h * 0.45);
  // Lower skin tapering smoothly to razor-thin trailing edge
  shape.quadraticCurveTo(-halfC * 0.1, -h * 0.36, halfC, -0.006);
  // Stitched trailing edge (converges to near zero!)
  shape.lineTo(halfC, 0.006);
  // High-camber upper skin from thin tail to thick rounded nose
  shape.bezierCurveTo(halfC * 0.15, h * 0.58, -halfC * 0.55, h * 0.72, -halfC, h * 0.34);
  // Thick open nose mouth
  shape.quadraticCurveTo(-halfC * 1.04, -h * 0.06, -halfC * 0.96, -h * 0.45);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: CELL_WIDTH,
    steps: 6,
    bevelEnabled: false,
    curveSegments: 12,
  });

  // Rotate so chord runs along Z (-halfC..+halfC) and span runs along X (-CELL_WIDTH/2..+CELL_WIDTH/2)
  geo.rotateY(-Math.PI / 2);
  geo.translate(CELL_WIDTH * 0.5, 0, 0);

  // Sculpt pressurized pillowing: pinch ribs (|x| near CELL_WIDTH/2), bulge cell center (x near 0)
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const spanNorm = clamp((x / (CELL_WIDTH * 0.5) + 1) * 0.5, 0, 1); // 0..1 across cell width
    const pillow = Math.sin(spanNorm * Math.PI); // 0 at ribs, 1 at center
    // Pinch ribs to 0.72 height, bulge center to 1.18 height
    const lobeFactor = 0.72 + pillow * 0.46;
    // Slight chordwise nose puff near leading edge
    const noseFactor = z < -halfC * 0.5 ? 0.92 + pillow * 0.12 : 1.0;

    pos.setY(i, y * lobeFactor * noseFactor);
  }

  geo.computeVertexNormals();
  return geo;
}

function createTailPocketGeometry(): THREE.BufferGeometry {
  const halfC = CHORD * 0.5;
  const h = CELL_HEIGHT;
  const upperCurve = new THREE.CubicBezierCurve(
    new THREE.Vector2(halfC, 0.006),
    new THREE.Vector2(halfC * 0.15, h * 0.58),
    new THREE.Vector2(-halfC * 0.55, h * 0.72),
    new THREE.Vector2(-halfC, h * 0.34)
  );
  const samples = upperCurve.getPoints(48);

  const sampleUpperY = (z: number): number => {
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      if ((z <= a.x && z >= b.x) || (z >= a.x && z <= b.x)) {
        const span = Math.abs(b.x - a.x);
        const t = span > 1e-5 ? Math.abs(z - a.x) / span : 0;
        return lerp(a.y, b.y, t);
      }
    }
    return 0.01;
  };

  // Flat black patch sewn onto the upper skin of the center cell (~3.5cm ahead of trailing edge)
  const tpW = 0.40;
  const tpD = 0.24;
  const centerZ = halfC - 0.035 - tpD * 0.5;
  const geo = new THREE.PlaneGeometry(tpW, tpD, 4, 6);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, centerZ);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const spanNorm = clamp((x / (CELL_WIDTH * 0.5) + 1) * 0.5, 0, 1);
    const pillow = Math.sin(spanNorm * Math.PI);
    const lobeFactor = 0.72 + pillow * 0.46;
    pos.setY(i, sampleUpperY(z) * lobeFactor + 0.007);
  }
  geo.computeVertexNormals();
  return geo;
}

export class CanopyVisual {
  public readonly root = new THREE.Group();
  public readonly canopyGroup = new THREE.Group();
  private readonly cellMeshes: THREE.Mesh[] = [];
  private readonly cellBasePositions: Float32Array[] = [];

  // 4 risers + up to 48 slider/canopy line segments = max 52 black segments
  private readonly blackLineSegments: THREE.LineSegments;
  private readonly blackLinePositions = new Float32Array(52 * 2 * 3);

  // Up to 12 red brake line segments (with slider grommet routing)
  private readonly redLineSegments: THREE.LineSegments;
  private readonly redLinePositions = new Float32Array(12 * 2 * 3);

  private readonly sliderGroup: THREE.Group;
  private readonly tailPocketMesh: THREE.Mesh;
  private readonly tailPocketBasePositions: Float32Array;
  private readonly leftToggleMesh: THREE.Mesh;
  private readonly rightToggleMesh: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const blackTex = createCanopyRipstopTexture('#181a1f', '#3d414d');
    const blueTex = createCanopyRipstopTexture('#1d6fd6', '#72b4ff');

    const blackFabric = new THREE.MeshStandardMaterial({
      map: blackTex,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const blueCenterFabric = new THREE.MeshStandardMaterial({
      map: blueTex,
      roughness: 0.7,
      side: THREE.DoubleSide,
    });
    const ventMat = new THREE.MeshBasicMaterial({
      color: 0x050507,
      side: THREE.DoubleSide,
    });
    const mouthMat = new THREE.MeshBasicMaterial({
      color: 0x08090c,
      side: THREE.DoubleSide,
    });

    const baseCellGeo = createPillowedCellGeometry();

    // Build 7-cell Apex FLIK along a true circular arc so ribs touch seamlessly with ZERO gaps
    for (let i = 0; i < NUM_CELLS; i++) {
      const idxFromCenter = i - 3; // -3..+3
      const isCenter = i === 3;
      const mat = isCenter ? blueCenterFabric : blackFabric;

      const cellGeo = baseCellGeo.clone();
      const posAttr = cellGeo.attributes.position as THREE.BufferAttribute;
      this.cellBasePositions.push(new Float32Array(posAttr.array as Float32Array));

      const cell = new THREE.Mesh(cellGeo, mat);
      const archAngle = idxFromCenter * (ARC_STEP / ARCH_RADIUS);
      const x = Math.sin(archAngle) * ARCH_RADIUS;
      const y = (Math.cos(archAngle) - 1) * ARCH_RADIUS;

      cell.position.set(x, y, 0);
      cell.rotation.z = -archAngle;
      cell.castShadow = true;
      this.canopyGroup.add(cell);
      this.cellMeshes.push(cell);

      // Thick open leading-edge cell mouth intake
      const mouth = new THREE.Mesh(new THREE.PlaneGeometry(CELL_WIDTH * 0.74, CELL_HEIGHT * 0.56), mouthMat);
      mouth.position.set(0, -CELL_HEIGHT * 0.04, -CHORD * 0.488);
      cell.add(mouth);

      // 4 bottom-skin vents on cells 1, 2, 4, 5 (symmetric around blue center cell)
      if (i === 1 || i === 2 || i === 4 || i === 5) {
        const vent = new THREE.Mesh(new THREE.PlaneGeometry(CELL_WIDTH * 0.52, CHORD * 0.22), ventMat);
        vent.rotation.x = Math.PI / 2;
        vent.position.set(0, -CELL_HEIGHT * 0.34, -0.2);
        cell.add(vent);
      }
    }

    this.root.add(this.canopyGroup);

    // Black risers + cascaded suspension lines
    const blackGeo = new THREE.BufferGeometry();
    blackGeo.setAttribute('position', new THREE.BufferAttribute(this.blackLinePositions, 3));
    this.blackLineSegments = new THREE.LineSegments(
      blackGeo,
      new THREE.LineBasicMaterial({ color: 0x111216 })
    );
    this.blackLineSegments.frustumCulled = false;
    this.root.add(this.blackLineSegments);

    // Red steering / brake lines to trailing edge
    const redGeo = new THREE.BufferGeometry();
    redGeo.setAttribute('position', new THREE.BufferAttribute(this.redLinePositions, 3));
    this.redLineSegments = new THREE.LineSegments(
      redGeo,
      new THREE.LineBasicMaterial({ color: 0xd62828 })
    );
    this.redLineSegments.frustumCulled = false;
    this.root.add(this.redLineSegments);

    // BASE mesh slider with perimeter tape and 4 corner metal grommets (visible in slider-up mode)
    this.sliderGroup = new THREE.Group();
    const meshCenter = new THREE.Mesh(
      new THREE.PlaneGeometry(SLIDER_WIDTH - 0.06, SLIDER_DEPTH - 0.06),
      new THREE.MeshStandardMaterial({
        map: createSliderMeshTexture(),
        transparent: true,
        alphaTest: 0.15,
        roughness: 0.85,
        side: THREE.DoubleSide,
      })
    );
    meshCenter.rotation.x = -Math.PI / 2;
    this.sliderGroup.add(meshCenter);

    const tapeMat = new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.82 });
    const tapeW = 0.048;
    const tapeH = 0.01;
    const frontTape = new THREE.Mesh(new THREE.BoxGeometry(SLIDER_WIDTH, tapeH, tapeW), tapeMat);
    frontTape.position.z = -SLIDER_DEPTH * 0.5 + tapeW * 0.5;
    const rearTape = new THREE.Mesh(new THREE.BoxGeometry(SLIDER_WIDTH, tapeH, tapeW), tapeMat);
    rearTape.position.z = SLIDER_DEPTH * 0.5 - tapeW * 0.5;
    const leftTape = new THREE.Mesh(new THREE.BoxGeometry(tapeW, tapeH, SLIDER_DEPTH), tapeMat);
    leftTape.position.x = -SLIDER_WIDTH * 0.5 + tapeW * 0.5;
    const rightTape = new THREE.Mesh(new THREE.BoxGeometry(tapeW, tapeH, SLIDER_DEPTH), tapeMat);
    rightTape.position.x = SLIDER_WIDTH * 0.5 - tapeW * 0.5;
    this.sliderGroup.add(frontTape, rearTape, leftTape, rightTape);

    const grommetGeo = new THREE.TorusGeometry(0.022, 0.006, 8, 16);
    grommetGeo.rotateX(Math.PI / 2);
    const grommetMat = new THREE.MeshStandardMaterial({
      color: 0xc8cdd6,
      metalness: 0.85,
      roughness: 0.25,
    });
    for (const gx of [-GROMMET_X, GROMMET_X]) {
      for (const gz of [-GROMMET_Z, GROMMET_Z]) {
        const grommet = new THREE.Mesh(grommetGeo, grommetMat);
        grommet.position.set(gx, 0, gz);
        this.sliderGroup.add(grommet);
      }
    }
    this.root.add(this.sliderGroup);

    // Flat black tail-pocket patch sewn directly onto the upper skin of the center cell (~3.5cm from trailing edge)
    const tpGeo = createTailPocketGeometry();
    this.tailPocketBasePositions = new Float32Array((tpGeo.attributes.position as THREE.BufferAttribute).array as Float32Array);
    this.tailPocketMesh = new THREE.Mesh(
      tpGeo,
      new THREE.MeshStandardMaterial({
        color: 0x12141a,
        roughness: 0.88,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    this.cellMeshes[3].add(this.tailPocketMesh);

    // Yellow toggles
    const toggleMat = new THREE.MeshStandardMaterial({ color: 0xf2c811, roughness: 0.5 });
    this.leftToggleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.14, 6), toggleMat);
    this.rightToggleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.14, 6), toggleMat);
    this.root.add(this.leftToggleMesh);
    this.root.add(this.rightToggleMesh);

    this.root.visible = false;
    scene.add(this.root);
  }

  public getApexWorldPosition(): THREE.Vector3 {
    const apex = new THREE.Vector3(0, 0.4, 0);
    this.canopyGroup.localToWorld(apex);
    return apex;
  }

  public update(snapshot: PhysicsSnapshot, showSlider: boolean, timeSec = 0): void {
    const active =
      !snapshot.canopyPacked &&
      (snapshot.deployState === 'LINE_STRETCH' ||
        snapshot.deployState === 'INFLATING' ||
        snapshot.deployState === 'OPEN' ||
        snapshot.deployState === 'COLLAPSED');

    this.root.visible = active;
    if (!active) return;

    const jumperPos = new THREE.Vector3(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    const canopyPos = new THREE.Vector3(
      snapshot.canopyPosition.x,
      snapshot.canopyPosition.y,
      snapshot.canopyPosition.z
    );

    this.canopyGroup.position.copy(canopyPos);
    this.canopyGroup.rotation.set(
      snapshot.canopyPitchRad,
      snapshot.canopyHeadingRad,
      snapshot.rollRad,
      'YXZ'
    );

    let spanScale = 1;
    let chordScale = 1;
    let heightScale = 1;

    if (snapshot.deployState === 'LINE_STRETCH') {
      // Tight rolled nylon pack bundle at line stretch (cells not spread out yet)
      spanScale = 0.08;
      chordScale = 0.14;
      heightScale = 0.65;
    } else if (snapshot.deployState === 'INFLATING') {
      const choke = showSlider ? 0.22 + 0.78 * snapshot.sliderProgress : 0.3 + 0.7 * snapshot.inflationProgress;
      spanScale = choke;
      chordScale = 0.32 + 0.68 * snapshot.inflationProgress;
      heightScale = 1.25 - 0.25 * snapshot.inflationProgress;
    } else if (snapshot.deployState === 'OPEN' && snapshot.isStalled) {
      // Whole-canopy shudder + wingtip breathing/tuck during an actual deep stall
      spanScale = 0.88 + Math.sin(timeSec * 15) * 0.025;
      chordScale = 0.94 + Math.cos(timeSec * 17) * 0.02;
      heightScale = 0.92 + Math.sin(timeSec * 21) * 0.03;
      this.canopyGroup.rotation.x += Math.sin(timeSec * 19) * 0.035;
      this.canopyGroup.rotation.z += Math.cos(timeSec * 23) * 0.045;
    } else if (snapshot.deployState === 'COLLAPSED') {
      const c = snapshot.collapseProgress;
      const hungOnObstacle = snapshot.crashReason === 'TOWER' || snapshot.crashReason === 'POWERLINE';
      if (hungOnObstacle) {
        spanScale = lerp(1, 0.42, c);
        chordScale = lerp(1, 0.55, c);
        heightScale = lerp(1, 0.72, c);
        this.canopyGroup.rotation.x = snapshot.canopyPitchRad * (1 - c) + c * (Math.PI * 0.44);
        this.canopyGroup.rotation.z = snapshot.canopyRollRad * (1 - c) + c * 0.18;
      } else {
        spanScale = 1 - c * 0.22;
        chordScale = 1 - c * 0.14;
        heightScale = Math.max(0.08, 1 - c * 0.92);
        this.canopyGroup.rotation.x = snapshot.canopyPitchRad * (1 - c) + c * 0.15;
        this.canopyGroup.rotation.z = snapshot.canopyRollRad * (1 - c);
      }
    }

    // Hide slack lines once canopy has collapsed flat onto the ground so they never poke through the fabric
    const hungForLines = snapshot.crashReason === 'TOWER' || snapshot.crashReason === 'POWERLINE';
    const showLines =
      snapshot.deployState !== 'COLLAPSED' || hungForLines || snapshot.collapseProgress < 0.7;
    this.blackLineSegments.visible = showLines;
    this.redLineSegments.visible = showLines;

    this.canopyGroup.scale.set(spanScale, heightScale, chordScale);

    const isLineStretch = snapshot.deployState === 'LINE_STRETCH';
    this.tailPocketMesh.visible = snapshot.deployState !== 'COLLAPSED';

    // Center-out sequential cell inflation + realistic trailing-edge-only toggle deflection!
    for (let i = 0; i < NUM_CELLS; i++) {
      const cell = this.cellMeshes[i];
      const idxFromCenter = i - 3;
      const dist = Math.abs(idxFromCenter);

      if (snapshot.deployState === 'LINE_STRETCH') {
        cell.scale.set(1, 0.45, 0.75);
      } else if (snapshot.deployState === 'INFLATING') {
        // Keep cell.scale.x = 1 so cells NEVER separate with air gaps; inflate height & chord center-out!
        const startT = dist * 0.16;
        const cellT = clamp((snapshot.inflationProgress - startT) / (1 - startT * 0.75), 0.1, 1);
        cell.scale.set(1, 0.35 + cellT * 0.65, 0.45 + cellT * 0.55);
      } else if (snapshot.deployState === 'OPEN' && snapshot.isStalled) {
        cell.scale.set(1, 0.96 + Math.sin(timeSec * 18 + i * 1.7) * 0.06, 1);
      } else {
        cell.scale.set(1, 1, 1);
      }

      // Deflect ONLY the rear ~24% trailing edge (z > 0.78) on a tight fabric curl radius!
      const toggleDefl =
        i < 3
          ? snapshot.leftToggleDeflection
          : i > 3
            ? snapshot.rightToggleDeflection
            : (snapshot.leftToggleDeflection + snapshot.rightToggleDeflection) * 0.5;

      const posAttr = cell.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const baseArr = this.cellBasePositions[i];
      // Trailing-edge flutter ONLY when deeply stalled (>3s brakes)
      const stallFlutter = snapshot.isStalled ? 0.085 : 0;
      const noseTuck = dist <= 2 ? snapshot.frontRiserDeflection * (1 - dist * 0.25) : 0;

      for (let v = 0; v < posAttr.count; v++) {
        const idx = v * 3;
        const bz = baseArr[idx + 2];
        const by = baseArr[idx + 1];
        if (bz > 0.78) {
          const r = bz - 0.78;
          const u = r / (CHORD * 0.5 - 0.78);
          const flutter =
            snapshot.deployState === 'OPEN'
              ? Math.sin(timeSec * (snapshot.isStalled ? 24 : 15) + i * 1.4 + bz * 3) * stallFlutter * u
              : 0;
          if (toggleDefl > 0.005) {
            const theta = Math.pow(u, 1.45) * toggleDefl * 1.05;
            arr[idx + 1] = by - r * Math.sin(theta) * 0.82 + flutter;
            arr[idx + 2] = 0.78 + r * Math.cos(theta);
          } else {
            arr[idx + 1] = by + flutter;
            arr[idx + 2] = bz;
          }
        } else if (bz < -0.95 && noseTuck > 0.01) {
          const tuckU = (-0.95 - bz) / (CHORD * 0.5 - 0.95);
          arr[idx + 1] = by - tuckU * tuckU * noseTuck * 0.22;
          arr[idx + 2] = bz;
        } else {
          arr[idx + 1] = by;
          arr[idx + 2] = bz;
        }
      }
      posAttr.needsUpdate = true;

      // Deform the sewn-on tail-pocket patch identically with the center cell's arc-preserving curl
      if (i === 3) {
        const tpAttr = this.tailPocketMesh.geometry.attributes.position as THREE.BufferAttribute;
        const tpArr = tpAttr.array as Float32Array;
        for (let v = 0; v < tpAttr.count; v++) {
          const idx = v * 3;
          const bz = this.tailPocketBasePositions[idx + 2];
          const by = this.tailPocketBasePositions[idx + 1];
          if (bz > 0.78 && toggleDefl > 0.005) {
            const r = bz - 0.78;
            const u = r / (CHORD * 0.5 - 0.78);
            const theta = Math.pow(u, 1.45) * toggleDefl * 1.05;
            tpArr[idx + 1] = by - r * Math.sin(theta) * 0.82;
            tpArr[idx + 2] = 0.78 + r * Math.cos(theta);
          } else {
            tpArr[idx + 1] = by;
            tpArr[idx + 2] = bz;
          }
        }
        tpAttr.needsUpdate = true;
      }
    }

    // 4 Risers (Left Front, Left Rear, Right Front, Right Rear) from jumper shoulders
    const shoulderY = snapshot.deployState === 'COLLAPSED' ? 0.14 : 1.38;
    const riserTopY = shoulderY + (snapshot.deployState === 'COLLAPSED' ? 0.08 : 0.52);

    const toWorld = (lx: number, ly: number, lz: number) => {
      const v = new THREE.Vector3(lx, ly, lz);
      if (isLineStretch) {
        // Match jumper's horizontal belly-fly bodyPivot ('ZXY') + root heading ('Y') so risers attach to shoulders!
        v.applyEuler(new THREE.Euler(snapshot.pitchRad * 0.6 - 0.75, 0, snapshot.rollRad, 'ZXY'));
        v.applyAxisAngle(new THREE.Vector3(0, 1, 0), snapshot.headingRad);
      } else {
        v.applyEuler(
          new THREE.Euler(snapshot.canopyPitchRad, snapshot.canopyHeadingRad, snapshot.rollRad, 'YXZ')
        );
      }
      return v.add(jumperPos);
    };

    const twistYaw = clamp(snapshot.lineTwistAngleRad * 0.25, -Math.PI * 0.75, Math.PI * 0.75);
    const cosTw = Math.cos(twistYaw);
    const sinTw = Math.sin(twistYaw);
    const baseOffset = (lx: number, lz: number) => ({
      x: lx * cosTw - lz * sinTw,
      z: lx * sinTw + lz * cosTw,
    });
    const lfB = baseOffset(-0.18, -0.05);
    const lrB = baseOffset(-0.18, 0.06);
    const rfB = baseOffset(0.18, -0.05);
    const rrB = baseOffset(0.18, 0.06);

    const lFrontBase = toWorld(lfB.x, shoulderY, lfB.z);
    const lRearBase = toWorld(lrB.x, shoulderY, lrB.z);
    const rFrontBase = toWorld(rfB.x, shoulderY, rfB.z);
    const rRearBase = toWorld(rrB.x, shoulderY, rrB.z);

    const twistPinch = clamp(Math.abs(snapshot.lineTwistAngleRad) / (Math.PI * 2), 0, 1) * 0.85;
    const midRiserCenter = toWorld(0, riserTopY, 0);
    const lFrontTop = toWorld(-0.22, riserTopY, -0.09).lerp(midRiserCenter, twistPinch);
    const lRearTop = toWorld(-0.22, riserTopY, 0.09).lerp(midRiserCenter, twistPinch);
    const rFrontTop = toWorld(0.22, riserTopY, -0.09).lerp(midRiserCenter, twistPinch);
    const rRearTop = toWorld(0.22, riserTopY, 0.09).lerp(midRiserCenter, twistPinch);

    const midRiser = lFrontTop.clone().lerp(rRearTop, 0.5);
    const sliderActive = showSlider && (snapshot.deployState === 'INFLATING' || snapshot.deployState === 'OPEN');
    this.sliderGroup.visible = sliderActive;
    let gFL = lFrontTop;
    let gFR = rFrontTop;
    let gRL = lRearTop;
    let gRR = rRearTop;
    const sliderT = snapshot.sliderProgress * 0.94;
    const sliderHeightFrac = 1 - sliderT;
    if (sliderActive) {
      const canopyCenter = canopyPos.clone().add(new THREE.Vector3(0, -0.45, 0));
      this.sliderGroup.position.lerpVectors(canopyCenter, midRiser, sliderT);
      this.sliderGroup.rotation.set(snapshot.canopyPitchRad, snapshot.canopyHeadingRad, snapshot.rollRad, 'YXZ');
      this.sliderGroup.updateMatrixWorld(true);
      gFL = new THREE.Vector3(-GROMMET_X, 0, -GROMMET_Z).applyMatrix4(this.sliderGroup.matrixWorld);
      gFR = new THREE.Vector3(GROMMET_X, 0, -GROMMET_Z).applyMatrix4(this.sliderGroup.matrixWorld);
      gRL = new THREE.Vector3(-GROMMET_X, 0, GROMMET_Z).applyMatrix4(this.sliderGroup.matrixWorld);
      gRR = new THREE.Vector3(GROMMET_X, 0, GROMMET_Z).applyMatrix4(this.sliderGroup.matrixWorld);
    }

    let bIdx = 0;
    const addBlackLine = (a: THREE.Vector3, b: THREE.Vector3) => {
      const base = bIdx * 6;
      this.blackLinePositions[base] = a.x;
      this.blackLinePositions[base + 1] = a.y;
      this.blackLinePositions[base + 2] = a.z;
      this.blackLinePositions[base + 3] = b.x;
      this.blackLinePositions[base + 4] = b.y;
      this.blackLinePositions[base + 5] = b.z;
      bIdx++;
    };

    // 4 Risers
    addBlackLine(lFrontBase, lFrontTop);
    addBlackLine(lRearBase, lRearTop);
    addBlackLine(rFrontBase, rFrontTop);
    addBlackLine(rRearBase, rRearTop);

    // 4 main lines per riser -> straight A/C lines + straight B/D cascades ~1.5m below canopy
    const spanOffsets = [-3.0, -2.0, -1.0, -0.35, 0.35, 1.0, 2.0, 3.0];
    const getCanopyAttach = (spanIdx: number, chordZ: number, tailDefl = 0) => {
      // Sit on the pillowed lower skin of the arc-rotated cell. The old fixed
      // drop was left over from the flat arch and hung below the thin trailing edge.
      const cellIdx = clamp(Math.round(spanIdx), -3, 3);
      const cell = this.cellMeshes[cellIdx + 3];
      const localX = (spanIdx - cellIdx) * ARC_STEP;
      let y = sampleLowerSkinY(chordZ, localX);
      let z = chordZ;
      if (tailDefl > 0.005 && z > 0.78) {
        const r = z - 0.78;
        const u = r / (CHORD * 0.5 - 0.78);
        const theta = Math.pow(u, 1.45) * tailDefl * 1.05;
        y -= r * Math.sin(theta) * 0.82;
        z = 0.78 + r * Math.cos(theta);
      }
      const pt = new THREE.Vector3(localX, y, z);
      cell.localToWorld(pt);
      return pt;
    };

    const bundleTop = getCanopyAttach(0, CHORD * 0.44);
    for (let i = 0; i < 8; i++) {
      const isLeft = i < 4;
      const idx = spanOffsets[i];
      const frontRiser = isLeft ? lFrontTop : rFrontTop;
      const rearRiser = isLeft ? lRearTop : rRearTop;

      if (isLineStretch) {
        // Rubber-banded line bundle unspooling straight into the tail-pocket before snapping open
        const tinyOff = idx * 0.005;
        const targetPt = bundleTop.clone().add(new THREE.Vector3(tinyOff, 0, 0));
        addBlackLine(frontRiser, targetPt);
        addBlackLine(rearRiser, targetPt);
      } else if (sliderActive) {
        const gFront = isLeft ? gFL : gFR;
        const gRear = isLeft ? gRL : gRR;
        const aPt = getCanopyAttach(idx, -CHORD * 0.36);
        const bPt = getCanopyAttach(idx, -CHORD * 0.12);
        addBlackLine(frontRiser, gFront);
        addBlackLine(gFront, aPt);
        if (sliderHeightFrac < 0.7) {
          const abCascade = gFront.clone().lerp(aPt, (0.7 - sliderHeightFrac) / (1 - sliderHeightFrac));
          addBlackLine(abCascade, bPt);
        } else {
          addBlackLine(gFront, bPt);
        }

        const cPt = getCanopyAttach(idx, CHORD * 0.12);
        const dPt = getCanopyAttach(idx, CHORD * 0.36);
        addBlackLine(rearRiser, gRear);
        addBlackLine(gRear, cPt);
        if (sliderHeightFrac < 0.7) {
          const cdCascade = gRear.clone().lerp(cPt, (0.7 - sliderHeightFrac) / (1 - sliderHeightFrac));
          addBlackLine(cdCascade, dPt);
        } else {
          addBlackLine(gRear, dPt);
        }
      } else {
        const aPt = getCanopyAttach(idx, -CHORD * 0.36);
        const bPt = getCanopyAttach(idx, -CHORD * 0.12);
        const abCascade = frontRiser.clone().lerp(aPt, 0.7);
        addBlackLine(frontRiser, aPt);
        addBlackLine(abCascade, bPt);

        const cPt = getCanopyAttach(idx, CHORD * 0.12);
        const dPt = getCanopyAttach(idx, CHORD * 0.36);
        const cdCascade = rearRiser.clone().lerp(cPt, 0.7);
        addBlackLine(rearRiser, cPt);
        addBlackLine(cdCascade, dPt);
      }
    }

    this.blackLineSegments.geometry.setDrawRange(0, bIdx * 2);
    this.blackLineSegments.geometry.attributes.position.needsUpdate = true;

    // Red steering / brake lines: 1 straight main line per toggle -> 4 upper branches ~1.7-1.8m below canopy
    let rIdx = 0;
    const addRedLine = (a: THREE.Vector3, b: THREE.Vector3) => {
      const base = rIdx * 6;
      this.redLinePositions[base] = a.x;
      this.redLinePositions[base + 1] = a.y;
      this.redLinePositions[base + 2] = a.z;
      this.redLinePositions[base + 3] = b.x;
      this.redLinePositions[base + 4] = b.y;
      this.redLinePositions[base + 5] = b.z;
      rIdx++;
    };

    const leftHand = toWorld(
      -0.22 - snapshot.leftToggleDeflection * 0.07,
      riserTopY - 0.06 - snapshot.leftToggleDeflection * 0.88,
      0.05 - snapshot.leftToggleDeflection * 0.22
    );
    const rightHand = toWorld(
      0.22 + snapshot.rightToggleDeflection * 0.07,
      riserTopY - 0.06 - snapshot.rightToggleDeflection * 0.88,
      0.05 - snapshot.rightToggleDeflection * 0.22
    );

    if (isLineStretch) {
      addRedLine(leftHand, bundleTop);
      addRedLine(rightHand, bundleTop);
    } else {
      const leftTailPts = [-3.0, -2.0, -1.0, -0.35].map((idx) =>
        getCanopyAttach(idx, CHORD * 0.5 - 0.012, snapshot.leftToggleDeflection)
      );
      const leftTailCenter = new THREE.Vector3()
        .add(leftTailPts[0])
        .add(leftTailPts[1])
        .add(leftTailPts[2])
        .add(leftTailPts[3])
        .multiplyScalar(0.25);
      if (sliderActive) {
        addRedLine(leftHand, gRL);
        if (sliderHeightFrac < 0.65) {
          const leftBrakeCascade = gRL.clone().lerp(leftTailCenter, (0.65 - sliderHeightFrac) / (1 - sliderHeightFrac));
          addRedLine(gRL, leftBrakeCascade);
          for (const tp of leftTailPts) addRedLine(leftBrakeCascade, tp);
        } else {
          for (const tp of leftTailPts) addRedLine(gRL, tp);
        }
      } else {
        const leftBrakeCascade = leftHand.clone().lerp(leftTailCenter, 0.65); // ~1.7-1.8m below canopy, centered!
        addRedLine(leftHand, leftBrakeCascade);
        for (const tp of leftTailPts) addRedLine(leftBrakeCascade, tp);
      }

      const rightTailPts = [0.35, 1.0, 2.0, 3.0].map((idx) =>
        getCanopyAttach(idx, CHORD * 0.5 - 0.012, snapshot.rightToggleDeflection)
      );
      const rightTailCenter = new THREE.Vector3()
        .add(rightTailPts[0])
        .add(rightTailPts[1])
        .add(rightTailPts[2])
        .add(rightTailPts[3])
        .multiplyScalar(0.25);
      if (sliderActive) {
        addRedLine(rightHand, gRR);
        if (sliderHeightFrac < 0.65) {
          const rightBrakeCascade = gRR.clone().lerp(rightTailCenter, (0.65 - sliderHeightFrac) / (1 - sliderHeightFrac));
          addRedLine(gRR, rightBrakeCascade);
          for (const tp of rightTailPts) addRedLine(rightBrakeCascade, tp);
        } else {
          for (const tp of rightTailPts) addRedLine(gRR, tp);
        }
      } else {
        const rightBrakeCascade = rightHand.clone().lerp(rightTailCenter, 0.65);
        addRedLine(rightHand, rightBrakeCascade);
        for (const tp of rightTailPts) addRedLine(rightBrakeCascade, tp);
      }
    }

    this.redLineSegments.geometry.setDrawRange(0, rIdx * 2);
    this.redLineSegments.geometry.attributes.position.needsUpdate = true;

    this.leftToggleMesh.position.copy(leftHand);
    this.rightToggleMesh.position.copy(rightHand);
    const showToggles = snapshot.phase === 'CANOPY' || snapshot.deployState === 'INFLATING';
    this.leftToggleMesh.visible = showToggles;
    this.rightToggleMesh.visible = showToggles;
  }
}
