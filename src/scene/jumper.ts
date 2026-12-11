import * as THREE from 'three';
import type { PhysicsSnapshot } from '../physics';
import { createClothingTexture, createRigTexture } from './textures';

export class JumperVisual {
  public readonly root = new THREE.Group();
  public readonly bodyPivot = new THREE.Group();

  private readonly leftArm = new THREE.Group();
  private readonly rightArm = new THREE.Group();
  private readonly leftElbow = new THREE.Group();
  private readonly rightElbow = new THREE.Group();
  private readonly leftLeg = new THREE.Group();
  private readonly rightLeg = new THREE.Group();

  private readonly handPcMesh: THREE.Mesh;
  private readonly bocHandleMesh: THREE.Mesh;
  private readonly stashBagMesh: THREE.Mesh;
  private readonly deployedPcGroup = new THREE.Group();
  private readonly bridleLine: THREE.Line;
  private readonly bridlePositions = new Float32Array(6);

  // Anchor in world space for the rig back / bridle attachment
  private readonly rigBackAnchor = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // 170cm tall jumper proportions with GTA SA-style baked clothing & rig textures
    const jacketTex = createClothingTexture('#1d1f24', '#0b0c0e', true);
    const pantsTex = createClothingTexture('#26282e', '#101114', false);
    const rigTex = createRigTexture();

    const blackCloth = new THREE.MeshStandardMaterial({ map: jacketTex, roughness: 0.85 });
    const darkPants = new THREE.MeshStandardMaterial({ map: pantsTex, roughness: 0.88 });
    const blackHelmetMat = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.35, metalness: 0.25 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a886, roughness: 0.7 });
    const sneakerMat = new THREE.MeshStandardMaterial({ color: 0xd9d6ce, roughness: 0.75 });
    const rigBlackMat = new THREE.MeshStandardMaterial({ map: rigTex, roughness: 0.72 });
    const padBlackMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.7 });
    const yellowStripeMat = new THREE.MeshStandardMaterial({ color: 0xf2c811, roughness: 0.5 });

    // Torso (hips at y=0.88, shoulders at y=1.38)
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.54, 0.22), blackCloth);
    torso.position.y = 1.13;
    torso.castShadow = true;
    this.bodyPivot.add(torso);

    // Black Rig / Container on back with full-length vertical yellow stripe
    const rig = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.48, 0.14), rigBlackMat);
    rig.position.set(0, 1.13, 0.16);
    rig.castShadow = true;
    this.bodyPivot.add(rig);

    const yellowStripe = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.485, 0.02), yellowStripeMat);
    yellowStripe.position.set(0, 1.13, 0.225);
    this.bodyPivot.add(yellowStripe);

    // Orange BOC Pilot Chute handle sticking out of the bottom-right corner of the rig
    const bocMat = new THREE.MeshStandardMaterial({ color: 0xff5e14, roughness: 0.55 });
    this.bocHandleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.095, 8), bocMat);
    this.bocHandleMesh.rotation.z = 0.55;
    this.bocHandleMesh.position.set(0.145, 0.91, 0.21);
    this.bodyPivot.add(this.bocHandleMesh);

    this.rigBackAnchor.position.set(0, 1.25, 0.24);
    this.bodyPivot.add(this.rigBackAnchor);

    // Dark jacket collar + Head + Black Helmet + GoPro mount
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.1, 10), blackCloth);
    collar.position.y = 1.43;
    this.bodyPivot.add(collar);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), blackCloth);
    head.position.y = 1.56;
    head.castShadow = true;
    this.bodyPivot.add(head);

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.132, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
      blackHelmetMat
    );
    helmet.position.y = 1.57;
    helmet.castShadow = true;
    this.bodyPivot.add(helmet);

    const gopro = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.035, 0.04), blackHelmetMat);
    gopro.position.set(0, 1.66, -0.11);
    this.bodyPivot.add(gopro);

    // Articulated arms (upper arm + elbow + forearm + human hands)
    const makeArm = (side: -1 | 1, shoulder: THREE.Group, elbow: THREE.Group) => {
      shoulder.position.set(side * 0.24, 1.36, 0);
      const upperSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.27, 8), blackCloth);
      upperSleeve.position.y = -0.135;
      upperSleeve.castShadow = true;
      shoulder.add(upperSleeve);

      elbow.position.set(0, -0.27, 0);
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.038, 0.25, 8), blackCloth);
      forearm.position.y = -0.125;
      forearm.castShadow = true;
      elbow.add(forearm);

      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.095, 0.075), skinMat);
      hand.position.y = -0.27;
      elbow.add(hand);

      shoulder.add(elbow);
      this.bodyPivot.add(shoulder);
    };
    makeArm(-1, this.leftArm, this.leftElbow);
    makeArm(1, this.rightArm, this.rightElbow);
    this.leftArm.rotation.order = 'ZYX';
    this.rightArm.rotation.order = 'ZYX';

    // Legs with knee pads & light sneakers
    const makeLeg = (side: -1 | 1, target: THREE.Group) => {
      target.position.set(side * 0.11, 0.87, 0);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.78, 8), darkPants);
      leg.position.y = -0.39;
      leg.castShadow = true;
      target.add(leg);

      const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.05), padBlackMat);
      kneePad.position.set(0, -0.38, -0.06);
      target.add(kneePad);

      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.22), sneakerMat);
      shoe.position.set(0, -0.82, -0.04);
      shoe.castShadow = true;
      target.add(shoe);
      this.bodyPivot.add(target);
    };
    makeLeg(-1, this.leftLeg);
    makeLeg(1, this.rightLeg);

    // Compact packed 46" Orange PC in hand (when hand-held or BOC hold)
    const pcMat = new THREE.MeshStandardMaterial({
      color: 0xff5e14,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });
    this.handPcMesh = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), pcMat);
    this.handPcMesh.scale.set(0.95, 0.72, 0.9);
    this.handPcMesh.position.set(0, -0.31, -0.02);
    this.handPcMesh.visible = false;
    this.rightElbow.add(this.handPcMesh);

    // BASE Stashbag (carried in right hand after packing canopy post-landing)
    this.stashBagMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.42, 10),
      new THREE.MeshStandardMaterial({ color: 0x16386b, roughness: 0.78 })
    );
    this.stashBagMesh.position.set(0.02, -0.36, -0.04);
    this.stashBagMesh.rotation.x = Math.PI * 0.45;
    this.stashBagMesh.castShadow = true;
    this.stashBagMesh.visible = false;
    this.rightElbow.add(this.stashBagMesh);

    this.root.add(this.bodyPivot);
    scene.add(this.root);

    // Deployed 46" Orange Pilot Chute (radius ~0.58m -> 46" diameter)
    const pcCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.58, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      pcMat
    );
    pcCap.castShadow = true;
    this.deployedPcGroup.add(pcCap);

    // Black center apex vent on PC (matches reference photo!)
    const pcApex = new THREE.Mesh(
      new THREE.CircleGeometry(0.12, 12),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide })
    );
    pcApex.rotation.x = -Math.PI / 2;
    pcApex.position.y = 0.57;
    this.deployedPcGroup.add(pcApex);

    this.deployedPcGroup.visible = false;
    scene.add(this.deployedPcGroup);

    // 2.7m Bridle line
    const bridleGeo = new THREE.BufferGeometry();
    bridleGeo.setAttribute('position', new THREE.BufferAttribute(this.bridlePositions, 3));
    this.bridleLine = new THREE.Line(
      bridleGeo,
      new THREE.LineBasicMaterial({ color: 0xe6d690 })
    );
    this.bridleLine.frustumCulled = false;
    this.bridleLine.visible = false;
    scene.add(this.bridleLine);
  }

  public update(
    snapshot: PhysicsSnapshot,
    canopyApexWorldPos: THREE.Vector3,
    timeSec: number,
    isBocMode: boolean
  ): void {
    this.root.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    this.root.rotation.set(0, snapshot.headingRad, 0);

    // Body pitch/roll
    this.bodyPivot.rotation.set(snapshot.pitchRad, 0, snapshot.rollRad);
    this.bodyPivot.position.set(0, 0, 0);

    // Limb poses by phase (GTA San Andreas style expressive movement)
    if (snapshot.phase === 'PLATFORM') {
      const speed = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
      const walkSwing = speed > 0.1 ? Math.sin(timeSec * 10) * 0.52 : 0;
      this.leftLeg.rotation.set(walkSwing, 0, 0);
      this.rightLeg.rotation.set(-walkSwing, 0, 0);
      this.leftArm.rotation.set(-walkSwing * 0.7, 0, -0.08);
      this.leftElbow.rotation.set(-0.25, 0, 0);
      if (snapshot.handOnPc) {
        this.rightArm.rotation.set(-0.35, 0, 0.18);
        this.rightElbow.rotation.set(-0.65, 0, 0);
      } else {
        this.rightArm.rotation.set(walkSwing * 0.7, 0, 0.08);
        this.rightElbow.rotation.set(-0.25, 0, 0);
      }
    } else if (snapshot.phase === 'FREEFALL') {
      const exitKick = snapshot.freefallTime < 0.35 ? Math.sin(snapshot.freefallTime * 18) * 0.35 : 0;
      const buffetA = Math.sin(timeSec * 19.0) * 0.07;
      const buffetB = Math.cos(timeSec * 23.0) * 0.07;

      this.leftLeg.rotation.set(0.32 + exitKick + buffetA, 0, -0.22);
      this.rightLeg.rotation.set(0.32 - exitKick + buffetB, 0, 0.22);

      // First seconds / boxman arch: arms OUT to the sides (Z) and FORWARD (X) with elbows bent!
      // Only sweep arms back when actively tracking steep head-low (pitchRad < -0.65)
      const trackSweep = Math.max(0, Math.min(1, (-snapshot.pitchRad - 0.55) / 0.6));
      const armForward = -1.08 + trackSweep * 1.35;
      const armOut = 0.88 - trackSweep * 0.45;

      this.leftArm.rotation.set(armForward + buffetB, 0, -armOut);
      this.leftElbow.rotation.set(-0.98 * (1 - trackSweep * 0.7), 0, 0);

      if (snapshot.deployState === 'HAND_REACH') {
        // Reaching back with bent elbow to grab the orange BOC handle at bottom-right of rig
        this.rightArm.rotation.set(0.78, 0, 0.22);
        this.rightElbow.rotation.set(-1.15, 0, 0);
      } else if (snapshot.handOnPc) {
        // Hand-held PC held forward and out to the side, elbow bent
        this.rightArm.rotation.set(-0.95 + buffetA, 0, 0.78);
        this.rightElbow.rotation.set(-0.9, 0, 0);
      } else {
        this.rightArm.rotation.set(armForward + buffetA, 0, armOut);
        this.rightElbow.rotation.set(-0.98 * (1 - trackSweep * 0.7), 0, 0);
      }
    } else if (snapshot.phase === 'DEPLOYING') {
      if (snapshot.deployState === 'PC_PITCH') {
        // Crisp throw motion out to the right
        this.rightArm.rotation.set(0.15, -0.4, 1.45);
        this.rightElbow.rotation.set(-0.2, 0, 0);
        this.leftArm.rotation.set(-0.6, 0.2, -0.85);
        this.leftElbow.rotation.set(-0.6, 0, 0);
      } else {
        this.leftArm.rotation.set(-2.35, 0, -0.15);
        this.rightArm.rotation.set(-2.35, 0, 0.15);
        this.leftElbow.rotation.set(-0.2, 0, 0);
        this.rightElbow.rotation.set(-0.2, 0, 0);
      }
      this.leftLeg.rotation.set(-0.2, 0, -0.08);
      this.rightLeg.rotation.set(-0.2, 0, 0.08);
    } else if (snapshot.phase === 'CANOPY') {
      // Arms raised to toggles; pulling down lowers upper arms along torso & bends elbows forward!
      const leftPull = snapshot.leftToggleDeflection;
      const rightPull = snapshot.rightToggleDeflection;
      this.leftArm.rotation.set(-2.45 + leftPull * 1.85, 0, -0.18);
      this.leftElbow.rotation.set(-0.15 - leftPull * 1.45, 0, 0);

      this.rightArm.rotation.set(-2.45 + rightPull * 1.85, 0, 0.18);
      this.rightElbow.rotation.set(-0.15 - rightPull * 1.45, 0, 0);

      this.leftLeg.rotation.set(-0.25, 0, -0.08);
      this.rightLeg.rotation.set(-0.25, 0, 0.08);
    } else {
      // LANDED (walkable on ground!) or CRASHED
      this.leftElbow.rotation.set(-0.2, 0, 0);
      this.rightElbow.rotation.set(-0.2, 0, 0);
      if (snapshot.landingOutcome === 'CRASH') {
        this.bodyPivot.rotation.set(Math.PI * 0.48, 0.3, 0.4);
        this.bodyPivot.position.y = 0.22;
      } else if (!snapshot.canopyPacked) {
        // Packing canopy on the ground (~3s)
        const packBob = Math.sin(timeSec * 6) * 0.12;
        this.bodyPivot.rotation.set(0.45, 0, 0);
        this.leftLeg.rotation.set(-0.35, 0, 0);
        this.rightLeg.rotation.set(-0.35, 0, 0);
        this.leftArm.rotation.set(-0.8 + packBob, 0, -0.15);
        this.rightArm.rotation.set(-0.8 - packBob, 0, 0.15);
      } else {
        const speed = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
        const walkSwing = speed > 0.1 ? Math.sin(timeSec * 10) * 0.52 : 0;
        this.leftLeg.rotation.set(walkSwing, 0, 0);
        this.rightLeg.rotation.set(-walkSwing, 0, 0);
        this.leftArm.rotation.set(-walkSwing * 0.7, 0, -0.08);
        this.rightArm.rotation.set(walkSwing * 0.35, 0, 0.12);
      }
    }

    // Orange BOC handle on bottom-right of rig (visible in BOC mode until grabbed/pitched)
    this.bocHandleMesh.visible = isBocMode && !snapshot.handOnPc && !snapshot.pcDeployed;

    // Hand-held PC visibility (or grabbed from BOC)
    this.handPcMesh.visible = snapshot.handOnPc && !snapshot.pcDeployed;

    // Stashbag visible in right hand once canopy is packed post-landing
    this.stashBagMesh.visible = snapshot.canopyPacked;

    // Deployed 46" PC & 2.7m bridle (hide once packed into stashbag)
    this.deployedPcGroup.visible = snapshot.pcDeployed && !snapshot.canopyPacked;
    this.bridleLine.visible = snapshot.pcDeployed && !snapshot.canopyPacked;

    if (snapshot.pcDeployed) {
      this.deployedPcGroup.position.set(snapshot.pcPosition.x, snapshot.pcPosition.y, snapshot.pcPosition.z);

      const startPos = new THREE.Vector3();
      if (snapshot.deployState === 'INFLATING' || snapshot.deployState === 'OPEN' || snapshot.deployState === 'COLLAPSED') {
        startPos.copy(canopyApexWorldPos);
      } else {
        this.rigBackAnchor.getWorldPosition(startPos);
      }

      this.bridlePositions[0] = startPos.x;
      this.bridlePositions[1] = startPos.y;
      this.bridlePositions[2] = startPos.z;
      this.bridlePositions[3] = snapshot.pcPosition.x;
      this.bridlePositions[4] = snapshot.pcPosition.y;
      this.bridlePositions[5] = snapshot.pcPosition.z;
      this.bridleLine.geometry.attributes.position.needsUpdate = true;

      if (snapshot.deployState === 'COLLAPSED') {
        this.deployedPcGroup.scale.set(1, 0.25, 1);
      } else {
        this.deployedPcGroup.scale.set(1, 1, 1);
      }
    }
  }
}
