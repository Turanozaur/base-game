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

  // Cross-section in (z, y) plane: leading edge at x = -halfC, trailing edge at x = +halfC
  shape.moveTo(-halfC * 0.92, -h * 0.42);
  // Lower skin (slightly cambered)
  shape.quadraticCurveTo(0, -h * 0.36, halfC, -h * 0.04);
  // Trailing edge
  shape.lineTo(halfC, h * 0.04);
  // Upper cambered airfoil skin
  shape.bezierCurveTo(halfC * 0.3, h * 0.62, -halfC * 0.45, h * 0.72, -halfC, h * 0.18);
  // Open nose / leading-edge lip
  shape.quadraticCurveTo(-halfC * 1.04, -h * 0.12, -halfC * 0.92, -h * 0.42);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: CELL_WIDTH * 0.96,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
    curveSegments: 10,
  });

  // ExtrudeGeometry extrudes along +Z; rotate so chord is along Z (-halfC..+halfC) and span is along X
  geo.rotateY(-Math.PI / 2);
  geo.translate(CELL_WIDTH * 0.48, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

export class CanopyVisual {
  public readonly root = new THREE.Group();
  public readonly canopyGroup = new THREE.Group();
  private readonly cellMeshes: THREE.Mesh[] = [];
  private readonly lineSegments: THREE.LineSegments;
  private readonly linePositions: Float32Array;
  private readonly sliderMesh: THREE.Mesh;
  private readonly leftToggleMesh: THREE.Mesh;
  private readonly rightToggleMesh: THREE.Mesh;

  private readonly lineCount = 18;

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

    // Dynamic suspension lines
    this.linePositions = new Float32Array(this.lineCount * 2 * 3);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(this.linePositions, 3));
    this.lineSegments = new THREE.LineSegments(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0x92949c, transparent: true, opacity: 0.85 })
    );
    this.lineSegments.frustumCulled = false;
    this.root.add(this.lineSegments);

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
    } else if (snapshot.deployState === 'OPEN' && snapshot.stallWarning) {
      // Visual canopy buckle / fold inward during stall
      spanScale = 0.78;
      chordScale = 0.85;
      heightScale = 0.75;
    } else if (snapshot.deployState === 'COLLAPSED') {
      const c = snapshot.collapseProgress;
      if (snapshot.position.y >= 0.8) {
        // Hung up on the antenna: canopy drapes/hangs vertically bunched up on the mast
        spanScale = lerp(1, 0.42, c);
        chordScale = lerp(1, 0.55, c);
        heightScale = lerp(1, 0.72, c);
        this.canopyGroup.rotation.x = snapshot.canopyPitchRad * (1 - c) + c * (Math.PI * 0.44);
        this.canopyGroup.rotation.z = snapshot.canopyRollRad * (1 - c) + c * 0.18;
      } else {
        // On ground: deflates & collapses flat like fabric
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

    const riserY = snapshot.deployState === 'COLLAPSED' ? 0.25 : 1.55;
    const leftRiser = new THREE.Vector3(-0.22, riserY, 0)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), snapshot.headingRad)
      .add(jumperPos);
    const rightRiser = new THREE.Vector3(0.22, riserY, 0)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), snapshot.headingRad)
      .add(jumperPos);

    let lineIdx = 0;
    const setLine = (a: THREE.Vector3, b: THREE.Vector3) => {
      const base = lineIdx * 6;
      this.linePositions[base] = a.x;
      this.linePositions[base + 1] = a.y;
      this.linePositions[base + 2] = a.z;
      this.linePositions[base + 3] = b.x;
      this.linePositions[base + 4] = b.y;
      this.linePositions[base + 5] = b.z;
      lineIdx++;
    };

    const spanOffsets = [-3, -2, -1, -0.3, 0.3, 1, 2, 3];
    for (let i = 0; i < 8; i++) {
      const riser = i < 4 ? leftRiser : rightRiser;
      const idx = spanOffsets[i];
      const localX = idx * CELL_WIDTH * 0.96;
      const localY = -Math.abs(idx) * Math.abs(idx) * 0.095 - CELL_HEIGHT * 0.44;

      const frontAttach = new THREE.Vector3(localX, localY, -CHORD * 0.32);
      this.canopyGroup.localToWorld(frontAttach);
      setLine(riser, frontAttach);

      const rearAttach = new THREE.Vector3(localX, localY, CHORD * 0.32);
      this.canopyGroup.localToWorld(rearAttach);
      setLine(riser, rearAttach);
    }

    const leftTail = new THREE.Vector3(-2.6, -0.855 - CELL_HEIGHT * 0.35, CHORD * 0.44);
    this.canopyGroup.localToWorld(leftTail);
    const leftHand = leftRiser.clone().add(new THREE.Vector3(0, -snapshot.leftToggleDeflection * 0.35, 0));
    setLine(leftHand, leftTail);

    const rightTail = new THREE.Vector3(2.6, -0.855 - CELL_HEIGHT * 0.35, CHORD * 0.44);
    this.canopyGroup.localToWorld(rightTail);
    const rightHand = rightRiser.clone().add(new THREE.Vector3(0, -snapshot.rightToggleDeflection * 0.35, 0));
    setLine(rightHand, rightTail);

    this.lineSegments.geometry.attributes.position.needsUpdate = true;

    this.leftToggleMesh.position.copy(leftHand);
    this.rightToggleMesh.position.copy(rightHand);
    const showToggles = snapshot.phase === 'CANOPY' || snapshot.deployState === 'INFLATING';
    this.leftToggleMesh.visible = showToggles;
    this.rightToggleMesh.visible = showToggles;

    this.sliderMesh.visible = showSlider && (snapshot.deployState === 'INFLATING' || snapshot.deployState === 'OPEN');
    if (this.sliderMesh.visible) {
      const midRiser = leftRiser.clone().lerp(rightRiser, 0.5);
      const canopyCenter = canopyPos.clone().add(new THREE.Vector3(0, -0.45, 0));
      this.sliderMesh.position.lerpVectors(canopyCenter, midRiser, snapshot.sliderProgress * 0.88);
      this.sliderMesh.rotation.y = snapshot.canopyHeadingRad;
    }
  }
}
