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
  private readonly bridleRibbon: THREE.Mesh;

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

    // Black Rig / Container on back with full-length vertical yellow stripe + harness straps
    const rig = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.49, 0.15), rigBlackMat);
    rig.position.set(0, 1.13, 0.16);
    rig.castShadow = true;
    this.bodyPivot.add(rig);

    const yellowStripe = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.495, 0.02), yellowStripeMat);
    yellowStripe.position.set(0, 1.13, 0.23);
    this.bodyPivot.add(yellowStripe);

    const harnessMat = new THREE.MeshStandardMaterial({ color: 0x18191d, roughness: 0.78 });
    for (const sx of [-0.12, 0.12]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.56, 0.25), harnessMat);
      strap.position.set(sx, 1.14, 0.01);
      this.bodyPivot.add(strap);
    }
    const chestStrap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.24), harnessMat);
    chestStrap.position.set(0, 1.24, 0);
    this.bodyPivot.add(chestStrap);

    // Orange BOC Pilot Chute handle sticking out of the bottom-right corner of the rig
    const bocMat = new THREE.MeshStandardMaterial({ color: 0xff5e14, roughness: 0.55 });
    this.bocHandleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.095, 8), bocMat);
    this.bocHandleMesh.rotation.z = 0.55;
    this.bocHandleMesh.position.set(0.145, 0.91, 0.21);
    this.bodyPivot.add(this.bocHandleMesh);

    this.rigBackAnchor.position.set(0, 1.25, 0.24);
    this.bodyPivot.add(this.rigBackAnchor);

    // Dark jacket collar + Face + Open-face Black Helmet (no GoPro)
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.1, 10), blackCloth);
    collar.position.y = 1.43;
    this.bodyPivot.add(collar);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), skinMat);
    head.position.y = 1.56;
    head.castShadow = true;
    this.bodyPivot.add(head);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x16181c });
    for (const sx of [-0.04, 0.04]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 6), eyeMat);
      eye.position.set(sx, 1.57, -0.105);
      this.bodyPivot.add(eye);
    }
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.032, 0.025), skinMat);
    nose.position.set(0, 1.545, -0.115);
    this.bodyPivot.add(nose);

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.132, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      blackHelmetMat
    );
    helmet.position.set(0, 1.575, 0.008);
    helmet.rotation.x = 0.12;
    helmet.castShadow = true;
    this.bodyPivot.add(helmet);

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
    // XYZ order: Z abducts arm out to the sides first, then X swings it forward/up cleanly!
    this.leftArm.rotation.order = 'XYZ';
    this.rightArm.rotation.order = 'XYZ';

    // Legs with knee pads, leg straps & two-tone sneakers
    const soleMat = new THREE.MeshStandardMaterial({ color: 0xf2f0eb, roughness: 0.65 });
    const makeLeg = (side: -1 | 1, target: THREE.Group) => {
      target.position.set(side * 0.11, 0.87, 0);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 0.78, 8), darkPants);
      leg.position.y = -0.39;
      leg.castShadow = true;
      target.add(leg);

      // Harness leg strap around upper thigh
      const legStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.084, 0.05, 8), harnessMat);
      legStrap.position.y = -0.14;
      target.add(legStrap);

      const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.05), padBlackMat);
      kneePad.position.set(0, -0.38, -0.06);
      target.add(kneePad);

      // Two-tone sneaker (upper + white rubber sole + toe cap)
      const shoeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.065, 0.21), sneakerMat);
      shoeUpper.position.set(0, -0.805, -0.04);
      shoeUpper.castShadow = true;
      target.add(shoeUpper);

      const shoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.028, 0.225), soleMat);
      shoeSole.position.set(0, -0.848, -0.04);
      target.add(shoeSole);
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

    // BASE Stashbag worn on the back after packing canopy (black with vertical yellow stripe, larger than rig)
    this.stashBagMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.62, 0.24),
      rigBlackMat
    );
    this.stashBagMesh.position.set(0, 1.15, 0.21);
    this.stashBagMesh.castShadow = true;
    this.stashBagMesh.visible = false;
    this.bodyPivot.add(this.stashBagMesh);

    this.root.add(this.bodyPivot);
    scene.add(this.root);

    // Deployed 42" Orange Pilot Chute (1.07m diameter -> 0.53m radius, gentle mushroom dome)
    const brightPcMat = new THREE.MeshStandardMaterial({
      color: 0xff6d1f,
      roughness: 0.62,
      side: THREE.DoubleSide,
    });
    const pcCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.53, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.48),
      brightPcMat
    );
    pcCap.scale.set(1, 0.44, 1); // ~1.06m (42") wide, ~0.23m gentle dome height
    pcCap.castShadow = true;
    this.deployedPcGroup.add(pcCap);

    // Shallow mesh base connecting PC rim to bridle attachment
    const pcSkirt = new THREE.Mesh(
      new THREE.ConeGeometry(0.5, 0.26, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xd9dce2,
        wireframe: true,
        transparent: true,
        opacity: 0.5,
      })
    );
    pcSkirt.rotation.x = Math.PI;
    pcSkirt.position.y = -0.11;
    this.deployedPcGroup.add(pcSkirt);

    // Black center apex vent on PC
    const pcApex = new THREE.Mesh(
      new THREE.CircleGeometry(0.1, 10),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide })
    );
    pcApex.rotation.x = -Math.PI / 2;
    pcApex.position.y = 0.232;
    this.deployedPcGroup.add(pcApex);

    this.deployedPcGroup.visible = false;
    scene.add(this.deployedPcGroup);

    // 2.7m Flat nylon webbing bridle (~2cm wide, muted yellow)
    const bridleGeo = new THREE.BoxGeometry(0.02, 0.006, 1);
    this.bridleRibbon = new THREE.Mesh(
      bridleGeo,
      new THREE.MeshStandardMaterial({ color: 0xd4b234, roughness: 0.75 })
    );
    this.bridleRibbon.frustumCulled = false;
    this.bridleRibbon.visible = false;
    scene.add(this.bridleRibbon);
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

    // Limb poses by phase (+X rotation swings -Y limb FORWARD toward -Z!)
    if (snapshot.phase === 'PLATFORM') {
      const speed = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
      const walkSwing = speed > 0.1 ? Math.sin(timeSec * 10) * 0.52 : 0;
      this.leftLeg.rotation.set(walkSwing, 0, 0);
      this.rightLeg.rotation.set(-walkSwing, 0, 0);
      this.leftArm.rotation.set(-walkSwing * 0.7, 0, -0.08);
      this.leftElbow.rotation.set(0.25, 0, 0);
      if (snapshot.handOnPc) {
        this.rightArm.rotation.set(0.35, 0, 0.18);
        this.rightElbow.rotation.set(0.65, 0, 0);
      } else {
        this.rightArm.rotation.set(walkSwing * 0.7, 0, 0.08);
        this.rightElbow.rotation.set(0.25, 0, 0);
      }
    } else if (snapshot.phase === 'FREEFALL') {
      const exitKick = snapshot.freefallTime < 0.35 ? Math.sin(snapshot.freefallTime * 18) * 0.35 : 0;
      const buffetA = Math.sin(timeSec * 19.0) * 0.07;
      const buffetB = Math.cos(timeSec * 23.0) * 0.07;

      // Smoothly transition into horizontal belly-fly arch pose in freefall
      const bellyTilt = Math.min(1, snapshot.freefallTime / 0.55);
      this.bodyPivot.rotation.x = snapshot.pitchRad * 0.6 - bellyTilt * 0.75;

      // Knees bent slightly upward in belly-fly arch
      this.leftLeg.rotation.set(-0.42 + exitKick + buffetA, 0, -0.24);
      this.rightLeg.rotation.set(-0.42 - exitKick + buffetB, 0, 0.24);

      // First 2 seconds: ALWAYS belly-fly pose (arms forward & out, elbows bent).
      // From 2.0s to 3.5s+: smoothly sweep arms back into tracking if pitching forward (W).
      const timeTrackGate = Math.max(0, Math.min(1, (snapshot.freefallTime - 2.0) / 1.4));
      const pitchTrack = Math.max(0, Math.min(1, (-snapshot.pitchRad - 0.45) / 0.55));
      const trackSweep = timeTrackGate * pitchTrack;
      const armForward = 1.65 - trackSweep * 2.1;
      const armOut = 0.95 - trackSweep * 0.55;

      this.leftArm.rotation.set(armForward + buffetB, 0, -armOut);
      this.leftElbow.rotation.set(0.85 * (1 - trackSweep * 0.7), 0, 0);

      if (snapshot.deployState === 'HAND_REACH') {
        // Reaching BACK (-X) with bent elbow to grab the orange BOC handle at bottom-right of rig
        this.rightArm.rotation.set(-0.78, 0, 0.22);
        this.rightElbow.rotation.set(1.15, 0, 0);
      } else if (snapshot.handOnPc) {
        // Hand-held PC held forward (+X) and out to the side, elbow bent
        this.rightArm.rotation.set(1.5 + buffetA, 0, 0.85);
        this.rightElbow.rotation.set(0.85, 0, 0);
      } else {
        this.rightArm.rotation.set(armForward + buffetA, 0, armOut);
        this.rightElbow.rotation.set(0.85 * (1 - trackSweep * 0.7), 0, 0);
      }
    } else if (snapshot.phase === 'DEPLOYING') {
      if (snapshot.deployState === 'PC_PITCH') {
        // Crisp throw motion out to the right
        this.rightArm.rotation.set(0.15, -0.4, 1.45);
        this.rightElbow.rotation.set(0.2, 0, 0);
        this.leftArm.rotation.set(0.6, 0.2, -0.85);
        this.leftElbow.rotation.set(0.6, 0, 0);
      } else {
        this.leftArm.rotation.set(2.45, 0, -0.15);
        this.rightArm.rotation.set(2.45, 0, 0.15);
        this.leftElbow.rotation.set(0.2, 0, 0);
        this.rightElbow.rotation.set(0.2, 0, 0);
      }
      this.leftLeg.rotation.set(0.2, 0, -0.08);
      this.rightLeg.rotation.set(0.2, 0, 0.08);
    } else if (snapshot.phase === 'CANOPY') {
      // Arms raised forward-up (+2.45) to toggles; pulling down lowers upper arms along torso & bends elbows forward!
      const leftPull = snapshot.leftToggleDeflection;
      const rightPull = snapshot.rightToggleDeflection;
      this.leftArm.rotation.set(2.45 - leftPull * 1.85, 0, -0.18);
      this.leftElbow.rotation.set(0.15 + leftPull * 1.45, 0, 0);

      this.rightArm.rotation.set(2.45 - rightPull * 1.85, 0, 0.18);
      this.rightElbow.rotation.set(0.15 + rightPull * 1.45, 0, 0);

      this.leftLeg.rotation.set(0.25, 0, -0.08);
      this.rightLeg.rotation.set(0.25, 0, 0.08);
    } else {
      // LANDED (walkable on ground!) or CRASHED
      this.leftElbow.rotation.set(0.2, 0, 0);
      this.rightElbow.rotation.set(0.2, 0, 0);
      if (snapshot.landingOutcome === 'CRASH') {
        if (snapshot.position.y >= 0.8) {
          // Hung up limp on the antenna
          this.bodyPivot.rotation.set(0.22, 0.15, 0.18);
          this.bodyPivot.position.y = 0;
        } else {
          this.bodyPivot.rotation.set(Math.PI * 0.48, 0.3, 0.4);
          this.bodyPivot.position.y = 0.22;
        }
      } else if (!snapshot.canopyPacked) {
        // Packing canopy on the ground (~3s)
        const packBob = Math.sin(timeSec * 6) * 0.12;
        this.bodyPivot.rotation.set(0.45, 0, 0);
        this.leftLeg.rotation.set(-0.35, 0, 0);
        this.rightLeg.rotation.set(-0.35, 0, 0);
        this.leftArm.rotation.set(0.8 + packBob, 0, -0.15);
        this.rightArm.rotation.set(0.8 - packBob, 0, 0.15);
      } else {
        const speed = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
        const walkSwing = speed > 0.1 ? Math.sin(timeSec * 10) * 0.52 : 0;
        this.leftLeg.rotation.set(walkSwing, 0, 0);
        this.rightLeg.rotation.set(-walkSwing, 0, 0);
        this.leftArm.rotation.set(-walkSwing * 0.7, 0, -0.08);
        this.rightArm.rotation.set(walkSwing * 0.7, 0, 0.08);
      }
    }

    // Orange BOC handle on bottom-right of rig (visible in BOC mode until grabbed/pitched)
    this.bocHandleMesh.visible = isBocMode && !snapshot.handOnPc && !snapshot.pcDeployed;

    // Hand-held PC visibility (or grabbed from BOC)
    this.handPcMesh.visible = snapshot.handOnPc && !snapshot.pcDeployed;

    // Stashbag visible in right hand once canopy is packed post-landing
    this.stashBagMesh.visible = snapshot.canopyPacked;

    // Deployed 46" PC & 2.7m bridle ribbon (hide once packed into stashbag)
    this.deployedPcGroup.visible = snapshot.pcDeployed && !snapshot.canopyPacked;
    this.bridleRibbon.visible = snapshot.pcDeployed && !snapshot.canopyPacked;

    if (snapshot.pcDeployed && !snapshot.canopyPacked) {
      this.deployedPcGroup.position.set(snapshot.pcPosition.x, snapshot.pcPosition.y, snapshot.pcPosition.z);

      const startPos = new THREE.Vector3();
      if (snapshot.deployState === 'INFLATING' || snapshot.deployState === 'OPEN' || snapshot.deployState === 'COLLAPSED') {
        startPos.copy(canopyApexWorldPos);
      } else {
        this.rigBackAnchor.getWorldPosition(startPos);
      }

      const endPos = new THREE.Vector3(snapshot.pcPosition.x, snapshot.pcPosition.y, snapshot.pcPosition.z);
      const bridleVec = new THREE.Vector3().subVectors(endPos, startPos);
      const bridleDist = Math.max(0.05, bridleVec.length());

      this.bridleRibbon.position.copy(startPos).addScaledVector(bridleVec, 0.5);
      this.bridleRibbon.scale.set(1, 1, bridleDist);
      this.bridleRibbon.lookAt(endPos);

      // Orient PC along the bridle / airflow and collapse/crumple it slightly when trailing behind open canopy
      if (snapshot.deployState === 'COLLAPSED') {
        this.deployedPcGroup.scale.set(0.7, 0.25, 0.7);
        this.deployedPcGroup.rotation.set(0, 0, 0);
      } else if (snapshot.phase === 'CANOPY') {
        // Trailing behind canopy: slightly less pressurized (~10% smaller), not shrinking drastically
        this.deployedPcGroup.scale.set(0.9, 0.85, 0.9);
        this.deployedPcGroup.lookAt(startPos);
        this.deployedPcGroup.rotateX(-Math.PI / 2);
      } else {
        // Extracting in freefall: full 46" inflated dome pulling away from jumper
        this.deployedPcGroup.scale.set(1, 1, 1);
        this.deployedPcGroup.lookAt(startPos);
        this.deployedPcGroup.rotateX(-Math.PI / 2);
      }
    }
  }
}
