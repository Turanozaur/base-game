import * as THREE from 'three';
import { lerp, type PhysicsSnapshot } from '../physics';
import { createCanopyRipstopTexture } from './textures';

const NUM_CELLS = 7;
const CELL_WIDTH = 0.96; // 7 * 0.96 = ~6.7m span
const CHORD = 2.95;
const CELL_HEIGHT = 0.58;

/** Creates a smooth cambered ram-air parachute cell geometry with pillowed top & open nose */
function createAirfoilCellGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const halfC = CHORD * 0.5;
  const h = CELL_HEIGHT;

  shape.moveTo(-halfC * 0.92, -h * 0.42);
  shape.quadraticCurveTo(0, -h * 0.36, halfC, -h * 0.04);
  shape.lineTo(halfC, h * 0.04);
  shape.bezierCurveTo(halfC * 0.3, h * 0.62, -halfC * 0.45, h * 0.72, -halfC, h * 0.18);
  shape.quadraticCurveTo(-halfC * 1.04, -h * 0.12, -halfC * 0.92, -h * 0.42);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: CELL_WIDTH * 0.96,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
    curveSegments: 10,
  });

  geo.rotateY(-Math.PI / 2);
  geo.translate(CELL_WIDTH * 0.48, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

export class CanopyVisual {
  public readonly root = new THREE.Group();
  public readonly canopyGroup = new THREE.Group();
  private readonly cellMeshes: THREE.Mesh[] = [];

  // 4 risers + 16 straight A/C lines + 16 cascaded B/D lines = 36 black segments
  private readonly blackLineSegments: THREE.LineSegments;
  private readonly blackLinePositions = new Float32Array(36 * 2 * 3);

  // 2 straight main red brake lines + 6 cascaded red upper brake lines (4 per side) = 8 red segments
  private readonly redLineSegments: THREE.LineSegments;
  private readonly redLinePositions = new Float32Array(8 * 2 * 3);

  private readonly sliderMesh: THREE.Mesh;
  private readonly leftToggleMesh: THREE.Mesh;
  private readonly rightToggleMesh: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const blackTex = createCanopyRipstopTexture('#191b20', '#3d414d');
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

    const cellGeo = createAirfoilCellGeometry();

    // Build 7-cell Apex FLIK with arched span and 4 bottom-skin vents
    for (let i = 0; i < NUM_CELLS; i++) {
      const idxFromCenter = i - 3; // -3..+3
      const isCenter = i === 3;
      const mat = isCenter ? blueCenterFabric : blackFabric;

      const cell = new THREE.Mesh(cellGeo, mat);
      const archAngle = idxFromCenter * 0.115;
      const x = idxFromCenter * CELL_WIDTH * 0.96;
      const y = -Math.abs(idxFromCenter) * Math.abs(idxFromCenter) * 0.095;

      cell.position.set(x, y, 0);
      cell.rotation.z = -archAngle;
      cell.castShadow = true;
      this.canopyGroup.add(cell);
      this.cellMeshes.push(cell);

      // 4 bottom-skin vents on cells 1, 2, 4, 5 (symmetric around blue center cell)
      if (i === 1 || i === 2 || i === 4 || i === 5) {
        const vent = new THREE.Mesh(new THREE.PlaneGeometry(CELL_WIDTH * 0.55, CHORD * 0.22), ventMat);
        vent.rotation.x = Math.PI / 2;
        vent.position.set(0, -CELL_HEIGHT * 0.42, -0.2);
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

    // Slider mesh (visible in slider-up mode)
    this.sliderMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 0.03, 0.65),
      new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.8 })
    );
    this.root.add(this.sliderMesh);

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

  public update(snapshot: PhysicsSnapshot, showSlider: boolean): void {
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
      snapshot.canopyRollRad,
      'YXZ'
    );

    let spanScale = 1;
    let chordScale = 1;
    let heightScale = 1;

    if (snapshot.deployState === 'LINE_STRETCH') {
      spanScale = 0.16;
      chordScale = 0.25;
      heightScale = 0.25;
    } else if (snapshot.deployState === 'INFLATING') {
      const choke = showSlider ? 0.25 + 0.75 * snapshot.sliderProgress : 0.35 + 0.65 * snapshot.inflationProgress;
      spanScale = choke;
      chordScale = 0.4 + 0.6 * snapshot.inflationProgress;
      heightScale = 0.35 + 0.65 * snapshot.inflationProgress;
    } else if (snapshot.deployState === 'COLLAPSED') {
      const c = snapshot.collapseProgress;
      if (snapshot.position.y >= 0.8) {
        spanScale = lerp(1, 0.42, c);
        chordScale = lerp(1, 0.55, c);
        heightScale = lerp(1, 0.72, c);
        this.canopyGroup.rotation.x = snapshot.canopyPitchRad * (1 - c) + c * (Math.PI * 0.44);
        this.canopyGroup.rotation.z = snapshot.canopyRollRad * (1 - c) + c * 0.18;
      } else {
        spanScale = 1 - c * 0.28;
        chordScale = 1 - c * 0.18;
        heightScale = Math.max(0.08, 1 - c * 0.92);
        this.canopyGroup.rotation.x = snapshot.canopyPitchRad * (1 - c) + c * 0.15;
        this.canopyGroup.rotation.z = snapshot.canopyRollRad * (1 - c);
      }
    }

    this.canopyGroup.scale.set(spanScale, heightScale, chordScale);

    for (let i = 0; i < NUM_CELLS; i++) {
      const cell = this.cellMeshes[i];
      if (i < 3) {
        cell.rotation.x = snapshot.leftToggleDeflection * 0.22;
      } else if (i > 3) {
        cell.rotation.x = snapshot.rightToggleDeflection * 0.22;
      } else {
        cell.rotation.x = (snapshot.leftToggleDeflection + snapshot.rightToggleDeflection) * 0.08;
      }
    }

    // 4 Risers (Left Front, Left Rear, Right Front, Right Rear) from jumper shoulders
    const shoulderY = snapshot.deployState === 'COLLAPSED' ? 0.25 : 1.38;
    const riserTopY = shoulderY + (snapshot.deployState === 'COLLAPSED' ? 0.2 : 0.52);

    const toWorld = (lx: number, ly: number, lz: number) =>
      new THREE.Vector3(lx, ly, lz)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), snapshot.headingRad)
        .add(jumperPos);

    const lFrontBase = toWorld(-0.18, shoulderY, -0.05);
    const lRearBase = toWorld(-0.18, shoulderY, 0.06);
    const rFrontBase = toWorld(0.18, shoulderY, -0.05);
    const rRearBase = toWorld(0.18, shoulderY, 0.06);

    const lFrontTop = toWorld(-0.22, riserTopY, -0.09);
    const lRearTop = toWorld(-0.22, riserTopY, 0.09);
    const rFrontTop = toWorld(0.22, riserTopY, -0.09);
    const rRearTop = toWorld(0.22, riserTopY, 0.09);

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

    // 4 main lines per riser -> cascade ~1.5m below canopy -> split into 2 upper lines (A/B or C/D)
    const spanOffsets = [-3.0, -2.0, -1.0, -0.35, 0.35, 1.0, 2.0, 3.0];
    const getCanopyAttach = (spanIdx: number, chordZ: number) => {
      const lx = spanIdx * CELL_WIDTH * 0.96;
      const ly = -Math.abs(spanIdx) * Math.abs(spanIdx) * 0.095 - CELL_HEIGHT * 0.44;
      const pt = new THREE.Vector3(lx, ly, chordZ);
      this.canopyGroup.localToWorld(pt);
      return pt;
    };

    for (let i = 0; i < 8; i++) {
      const isLeft = i < 4;
      const idx = spanOffsets[i];
      const frontRiser = isLeft ? lFrontTop : rFrontTop;
      const rearRiser = isLeft ? lRearTop : rRearTop;

      // Front riser: straight A-line from riser to A-tab; B-line branches off ~1.5m below canopy
      const aPt = getCanopyAttach(idx, -CHORD * 0.36);
      const bPt = getCanopyAttach(idx, -CHORD * 0.12);
      const abCascade = frontRiser.clone().lerp(aPt, 0.7);
      addBlackLine(frontRiser, aPt);
      addBlackLine(abCascade, bPt);

      // Rear riser: straight C-line from riser to C-tab; D-line branches off ~1.5m below canopy
      const cPt = getCanopyAttach(idx, CHORD * 0.12);
      const dPt = getCanopyAttach(idx, CHORD * 0.36);
      const cdCascade = rearRiser.clone().lerp(cPt, 0.7);
      addBlackLine(rearRiser, cPt);
      addBlackLine(cdCascade, dPt);
    }

    this.blackLineSegments.geometry.attributes.position.needsUpdate = true;

    // Red steering / brake lines: straight main line to center tail tab, outer 2 branch off ~1.5m below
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

    const leftHand = lRearTop.clone().add(new THREE.Vector3(0, -snapshot.leftToggleDeflection * 0.38, 0.04));
    const rightHand = rRearTop.clone().add(new THREE.Vector3(0, -snapshot.rightToggleDeflection * 0.38, 0.04));

    const leftTailPts = [-3.0, -2.0, -1.0, -0.35].map((idx) => getCanopyAttach(idx, CHORD * 0.46));
    const leftBrakeCascade = leftHand.clone().lerp(leftTailPts[2], 0.65); // ~1.7-1.8m below canopy
    addRedLine(leftHand, leftTailPts[2]);
    addRedLine(leftBrakeCascade, leftTailPts[0]);
    addRedLine(leftBrakeCascade, leftTailPts[1]);
    addRedLine(leftBrakeCascade, leftTailPts[3]);

    const rightTailPts = [0.35, 1.0, 2.0, 3.0].map((idx) => getCanopyAttach(idx, CHORD * 0.46));
    const rightBrakeCascade = rightHand.clone().lerp(rightTailPts[1], 0.65);
    addRedLine(rightHand, rightTailPts[1]);
    addRedLine(rightBrakeCascade, rightTailPts[0]);
    addRedLine(rightBrakeCascade, rightTailPts[2]);
    addRedLine(rightBrakeCascade, rightTailPts[3]);

    this.redLineSegments.geometry.attributes.position.needsUpdate = true;

    this.leftToggleMesh.position.copy(leftHand);
    this.rightToggleMesh.position.copy(rightHand);
    const showToggles = snapshot.phase === 'CANOPY' || snapshot.deployState === 'INFLATING';
    this.leftToggleMesh.visible = showToggles;
    this.rightToggleMesh.visible = showToggles;

    this.sliderMesh.visible = showSlider && (snapshot.deployState === 'INFLATING' || snapshot.deployState === 'OPEN');
    if (this.sliderMesh.visible) {
      const midRiser = lFrontTop.clone().lerp(rRearTop, 0.5);
      const canopyCenter = canopyPos.clone().add(new THREE.Vector3(0, -0.45, 0));
      this.sliderMesh.position.lerpVectors(canopyCenter, midRiser, snapshot.sliderProgress * 0.88);
      this.sliderMesh.rotation.y = snapshot.canopyHeadingRad;
    }
  }
}
