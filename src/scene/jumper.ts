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
  private readonly leftKnee = new THREE.Group();
  private readonly rightKnee = new THREE.Group();

  private readonly handPcMesh: THREE.Mesh;
  private readonly bocHandleMesh: THREE.Mesh;
  private readonly stashBagMesh: THREE.Mesh;
  private readonly deployedPcGroup = new THREE.Group();
  private readonly bridleRibbon: THREE.Mesh;
  private readonly staticLineCord: THREE.Mesh;
  private readonly breakcordLoop: THREE.Mesh;

  // Anchor in world space for the rig back / bridle attachment
  private readonly rigBackAnchor = new THREE.Object3D();
  private prevTimeSec = 0;
  private lastAnimPhase = '';
  private poseBlendAlpha = 1;
  private readonly prevLimbEulers: [number, number, number][] = Array.from({ length: 8 }, () => [0, 0, 0]);

  constructor(scene: THREE.Scene) {
    // 170cm tall jumper proportions with GTA SA-style baked clothing & rig textures
    const jacketTex = createClothingTexture('#1d1f24', '#0b0c0e', true);
    const pantsTex = createClothingTexture('#26282e', '#101114', false);
    const rigTex = createRigTexture();

    const blackCloth = new THREE.MeshStandardMaterial({ map: jacketTex, roughness: 0.85 });
    const darkPants = new THREE.MeshStandardMaterial({ map: pantsTex, roughness: 0.88 });
    const jacketTrimMat = new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 0.9 });
    const blackHelmetMat = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.74, metalness: 0.04 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e1916, roughness: 0.94 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a886, roughness: 0.7 });
    // Light olive / marsh-green outdoor sneakers
    const sneakerMat = new THREE.MeshStandardMaterial({ color: 0x7c865d, roughness: 0.78 });
    const sneakerTrimMat = new THREE.MeshStandardMaterial({ color: 0x596242, roughness: 0.82 });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0xd9d6ca, roughness: 0.68 });
    const rigBlackMat = new THREE.MeshStandardMaterial({ map: rigTex, roughness: 0.72 });
    const padBlackMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.7 });
    const yellowStripeMat = new THREE.MeshStandardMaterial({ color: 0xf2c811, roughness: 0.5 });

    // Casual black softshell/hoodie jacket (separate from pants — distinct hem & folded hood!)
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.192, 0.15, 0.53, 16), blackCloth);
    torso.scale.set(1.14, 1.0, 0.69);
    torso.position.y = 1.14;
    torso.castShadow = true;
    this.bodyPivot.add(torso);

    // Jacket hem / waistband overlapping the top of the pants (clearly 2-piece outfit, not a jumpsuit)
    const jacketHem = new THREE.Mesh(new THREE.CylinderGeometry(0.158, 0.166, 0.085, 16), jacketTrimMat);
    jacketHem.scale.set(1.16, 1.0, 0.74);
    jacketHem.position.y = 0.885;
    jacketHem.castShadow = true;
    this.bodyPivot.add(jacketHem);

    // Folded hoodie hood resting behind collar above the rig
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.032, 8, 14, Math.PI * 1.25), jacketTrimMat);
    hood.rotation.x = Math.PI * 0.44;
    hood.rotation.z = -Math.PI * 0.12;
    hood.position.set(0, 1.405, 0.065);
    this.bodyPivot.add(hood);

    // Pelvis / upper cargo pants
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.152, 14, 10), darkPants);
    hips.scale.set(1.22, 0.76, 0.8);
    hips.position.y = 0.855;
    this.bodyPivot.add(hips);

    // Rounded shoulder caps so sleeves blend naturally into the jacket
    for (const sx of [-0.21, 0.21]) {
      const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 10), blackCloth);
      shoulderCap.position.set(sx, 1.34, 0);
      this.bodyPivot.add(shoulderCap);
    }

    // Contoured Black Rig / Container on back with yellow center stripe, bottom pack flap & harness straps
    const rig = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.45, 0.115), rigBlackMat);
    rig.position.set(0, 1.13, 0.155);
    rig.castShadow = true;
    this.bodyPivot.add(rig);

    const rigTopCap = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.28, 10), rigBlackMat);
    rigTopCap.rotation.z = Math.PI / 2;
    rigTopCap.position.set(0, 1.355, 0.155);
    this.bodyPivot.add(rigTopCap);

    const rigBottomFlap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.275, 10), rigBlackMat);
    rigBottomFlap.rotation.z = Math.PI / 2;
    rigBottomFlap.position.set(0, 0.905, 0.152);
    this.bodyPivot.add(rigBottomFlap);

    const yellowStripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 0.014), yellowStripeMat);
    yellowStripe.position.set(0, 1.13, 0.214);
    this.bodyPivot.add(yellowStripe);

    const harnessMat = new THREE.MeshStandardMaterial({ color: 0x18191d, roughness: 0.78 });
    for (const sx of [-0.115, 0.115]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.54, 0.22), harnessMat);
      strap.position.set(sx, 1.14, 0.01);
      this.bodyPivot.add(strap);
    }
    const chestStrap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.036, 0.21), harnessMat);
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

    // Neck + Jacket Collar + Human Head + Short Hair + Matte Black Skate/BASE Helmet
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.062, 0.1, 12), skinMat);
    neck.position.y = 1.44;
    this.bodyPivot.add(neck);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.088, 0.065, 14), jacketTrimMat);
    collar.position.y = 1.415;
    this.bodyPivot.add(collar);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.104, 18, 16), skinMat);
    head.scale.set(0.88, 1.16, 0.96);
    head.position.y = 1.56;
    head.castShadow = true;
    this.bodyPivot.add(head);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x16181c });
    for (const sx of [-0.033, 0.033]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.01, 6, 6), eyeMat);
      eye.position.set(sx, 1.575, -0.091);
      this.bodyPivot.add(eye);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.028, 6), skinMat);
    nose.rotation.x = -Math.PI * 0.35;
    nose.position.set(0, 1.55, -0.098);
    this.bodyPivot.add(nose);

    // Short cropped hair peeking out under the back rim of the helmet
    const backHair = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.078, 0.075, 12, 1, false, Math.PI * 0.65, Math.PI * 0.7),
      hairMat
    );
    backHair.position.set(0, 1.505, 0.018);
    this.bodyPivot.add(backHair);

    // Matte black skate/BASE helmet
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.118, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.61),
      blackHelmetMat
    );
    helmet.scale.set(0.95, 1.12, 1.07);
    helmet.position.set(0, 1.585, 0.01);
    helmet.rotation.x = 0.16;
    helmet.castShadow = true;
    this.bodyPivot.add(helmet);

    // Thin helmet chin strap
    const chinStrap = new THREE.Mesh(
      new THREE.TorusGeometry(0.092, 0.006, 6, 14, Math.PI),
      harnessMat
    );
    chinStrap.rotation.y = Math.PI / 2;
    chinStrap.rotation.z = -Math.PI * 0.62;
    chinStrap.position.set(0, 1.515, -0.015);
    this.bodyPivot.add(chinStrap);

    // Articulated rounded jacket sleeves + elbow joint spheres + wrist cuffs + sculpted hands
    const makeArm = (side: -1 | 1, shoulder: THREE.Group, elbow: THREE.Group) => {
      shoulder.position.set(side * 0.22, 1.34, 0);
      const upperSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.19, 6, 10), blackCloth);
      upperSleeve.position.y = -0.13;
      upperSleeve.castShadow = true;
      shoulder.add(upperSleeve);

      elbow.position.set(0, -0.26, 0);
      const elbowCap = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 8), blackCloth);
      elbow.add(elbowCap);

      const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.18, 6, 10), blackCloth);
      forearm.position.y = -0.12;
      forearm.castShadow = true;
      elbow.add(forearm);

      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.04, 0.032, 10), jacketTrimMat);
      cuff.position.y = -0.225;
      elbow.add(cuff);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), skinMat);
      hand.scale.set(0.84, 1.16, 0.62);
      hand.position.y = -0.268;
      elbow.add(hand);

      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.026, 4, 6), skinMat);
      thumb.position.set(-side * 0.026, -0.258, -0.02);
      thumb.rotation.z = side * 0.45;
      elbow.add(thumb);

      shoulder.add(elbow);
      this.bodyPivot.add(shoulder);
    };
    makeArm(-1, this.leftArm, this.leftElbow);
    makeArm(1, this.rightArm, this.rightElbow);
    // XYZ order: Z abducts arm out to the sides first, then X swings it forward/up cleanly!
    this.leftArm.rotation.order = 'XYZ';
    this.rightArm.rotation.order = 'XYZ';

    // Cargo pants (cargo thigh pockets, knee pads, ankle cuffs) + light-olive marsh sneakers
    const makeLeg = (side: -1 | 1, target: THREE.Group, knee: THREE.Group) => {
      target.position.set(side * 0.095, 0.86, 0);
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.086, 0.25, 6, 12), darkPants);
      thigh.position.y = -0.2;
      thigh.castShadow = true;
      target.add(thigh);

      // Cargo side pocket on outer thigh
      const cargoPocket = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.13, 0.105), jacketTrimMat);
      cargoPocket.position.set(side * 0.074, -0.22, 0);
      target.add(cargoPocket);

      // Harness leg strap around upper thigh
      const legStrap = new THREE.Mesh(new THREE.CylinderGeometry(0.091, 0.091, 0.045, 10), harnessMat);
      legStrap.position.y = -0.14;
      target.add(legStrap);

      knee.position.set(0, -0.39, 0);
      const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.074, 10, 8), darkPants);
      knee.add(kneeJoint);

      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.073, 0.26, 6, 12), darkPants);
      shin.position.y = -0.195;
      shin.castShadow = true;
      knee.add(shin);

      const ankleCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.064, 0.04, 10), jacketTrimMat);
      ankleCuff.position.y = -0.345;
      knee.add(ankleCuff);

      const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.064, 8, 8), padBlackMat);
      kneePad.scale.set(0.95, 1.15, 0.55);
      kneePad.position.set(0, 0.01, -0.068);
      knee.add(kneePad);

      // Light-olive / marsh-green outdoor sneaker (upper + ankle collar + tongue + rubber sole)
      const shoeUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.115, 6, 10), sneakerMat);
      shoeUpper.rotation.x = Math.PI / 2;
      shoeUpper.scale.set(1.06, 1.0, 0.76);
      shoeUpper.position.set(0, -0.415, -0.045);
      shoeUpper.castShadow = true;
      knee.add(shoeUpper);

      const shoeCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.055, 10), sneakerTrimMat);
      shoeCollar.position.set(0, -0.382, 0.005);
      knee.add(shoeCollar);

      const shoeTongue = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.04, 0.045), sneakerTrimMat);
      shoeTongue.rotation.x = -0.45;
      shoeTongue.position.set(0, -0.388, -0.055);
      knee.add(shoeTongue);

      const shoeSole = new THREE.Mesh(new THREE.CapsuleGeometry(0.051, 0.12, 4, 8), soleMat);
      shoeSole.rotation.x = Math.PI / 2;
      shoeSole.scale.set(1.12, 1.0, 0.32);
      shoeSole.position.set(0, -0.452, -0.045);
      knee.add(shoeSole);

      target.add(knee);
      this.bodyPivot.add(target);
    };
    makeLeg(-1, this.leftLeg, this.leftKnee);
    makeLeg(1, this.rightLeg, this.rightKnee);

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

    // BASE Stashbag worn on the back after packing canopy (solid matte dark charcoal, slightly distinct from jacket)
    const stashBagMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.8 });
    this.stashBagMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.62, 0.24),
      stashBagMat
    );
    this.stashBagMesh.position.set(0, 1.15, 0.21);
    this.stashBagMesh.castShadow = true;
    this.stashBagMesh.visible = false;
    this.bodyPivot.add(this.stashBagMesh);

    this.root.add(this.bodyPivot);
    scene.add(this.root);

    // Deployed 41" Orange Pilot Chute (1.04m diameter -> 0.515m radius, gentle mushroom dome)
    const brightPcMat = new THREE.MeshStandardMaterial({
      color: 0xff6d1f,
      roughness: 0.62,
      side: THREE.DoubleSide,
    });
    const pcCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.515, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.48),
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

    // Thin dark anchor rope from exit pin/rail + small breakcord loop tied to bridle (~1.05m from PC)
    this.staticLineCord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0045, 0.0045, 1, 6),
      new THREE.MeshStandardMaterial({ color: 0x3b4234, roughness: 0.9 })
    );
    this.staticLineCord.frustumCulled = false;
    this.staticLineCord.visible = false;
    scene.add(this.staticLineCord);

    this.breakcordLoop = new THREE.Mesh(
      new THREE.TorusGeometry(0.032, 0.0045, 6, 12),
      new THREE.MeshBasicMaterial({ color: 0xe24a2b })
    );
    this.breakcordLoop.frustumCulled = false;
    this.breakcordLoop.visible = false;
    scene.add(this.breakcordLoop);
  }

  public update(
    snapshot: PhysicsSnapshot,
    canopyApexWorldPos: THREE.Vector3,
    timeSec: number,
    isBocMode: boolean
  ): void {
    const dt = Math.max(0.001, Math.min(0.05, timeSec - this.prevTimeSec));
    this.prevTimeSec = timeSec;
    const limbs = [
      this.leftArm,
      this.rightArm,
      this.leftElbow,
      this.rightElbow,
      this.leftLeg,
      this.rightLeg,
      this.leftKnee,
      this.rightKnee,
    ];
    if (snapshot.phase !== this.lastAnimPhase) {
      if (this.lastAnimPhase !== '') {
        for (let i = 0; i < limbs.length; i++) {
          this.prevLimbEulers[i] = [limbs[i].rotation.x, limbs[i].rotation.y, limbs[i].rotation.z];
        }
        this.poseBlendAlpha = 0;
      }
      this.lastAnimPhase = snapshot.phase;
    }

    this.root.position.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    this.root.rotation.set(0, snapshot.headingRad, 0);

    // Body pitch/roll: keep 'ZXY' during FREEFALL and early DEPLOYING (before INFLATING) so throwing PC while banked never snaps Euler order!
    const useBellyOrder =
      snapshot.phase === 'FREEFALL' ||
      (snapshot.phase === 'DEPLOYING' && snapshot.deployState !== 'INFLATING');
    this.bodyPivot.rotation.order = useBellyOrder ? 'ZXY' : 'XYZ';
    this.bodyPivot.rotation.set(snapshot.pitchRad, 0, snapshot.rollRad);
    this.bodyPivot.position.set(0, 0, 0);

    // Limb poses by phase (+X rotation swings -Y limb FORWARD toward -Z!)
    if (snapshot.phase === 'PLATFORM') {
      if (snapshot.staticLineRiggingTimer > 0) {
        // 2.4s natural one-knee kneel: front foot planted flat, back knee on ground, tie anchor + breakcord
        const p = snapshot.staticLineRiggingProgress;
        const kneelIn = Math.min(1, p / 0.22);
        const standOut = p > 0.80 ? Math.max(0, 1 - (p - 0.80) / 0.20) : 1;
        const crouch = Math.sin(Math.min(kneelIn, standOut) * Math.PI * 0.5);

        this.bodyPivot.position.y = -0.41 * crouch;
        this.bodyPivot.position.z = 0.06 * crouch;
        this.bodyPivot.rotation.x = -0.22 * crouch;
        this.leftLeg.rotation.set(1.32 * crouch, 0, 0);
        this.leftKnee.rotation.set(-1.32 * crouch, 0, 0);
        this.rightLeg.rotation.set(-0.14 * crouch, 0, 0);
        this.rightKnee.rotation.set(-1.42 * crouch, 0, 0);

        const tieMotion = Math.sin(timeSec * 13) * 0.11 * crouch;
        if (p < 0.52) {
          // Tying thin anchor rope at the exit pin / rail
          this.leftArm.rotation.set(1.02 * crouch + tieMotion, 0, -0.15);
          this.rightArm.rotation.set(1.08 * crouch - tieMotion, 0, 0.15);
          this.leftElbow.rotation.set(0.55 * crouch, 0, 0);
          this.rightElbow.rotation.set(0.55 * crouch, 0, 0);
        } else {
          // Tying small breakcord loop onto the bridle (~1.05m from pilot chute)
          this.leftArm.rotation.set(0.75 * crouch + tieMotion, 0, -0.22);
          this.rightArm.rotation.set(0.78 * crouch - tieMotion, 0, 0.22);
          this.leftElbow.rotation.set(0.85 * crouch, 0, 0);
          this.rightElbow.rotation.set(0.85 * crouch, 0, 0);
        }
      } else {
        const speed = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
        const walkSwing = speed > 0.1 ? Math.sin(timeSec * 10) * 0.52 : 0;
        this.leftLeg.rotation.set(walkSwing, 0, 0);
        this.rightLeg.rotation.set(-walkSwing, 0, 0);
        this.leftKnee.rotation.set(0, 0, 0);
        this.rightKnee.rotation.set(0, 0, 0);
        this.leftArm.rotation.set(-walkSwing * 0.7, 0, -0.08);
        this.leftElbow.rotation.set(0.25, 0, 0);
        if (snapshot.handOnPc) {
          this.rightArm.rotation.set(0.35, 0, 0.18);
          this.rightElbow.rotation.set(0.65, 0, 0);
        } else {
          this.rightArm.rotation.set(walkSwing * 0.7, 0, 0.08);
          this.rightElbow.rotation.set(0.25, 0, 0);
        }
      }
    } else if (snapshot.phase === 'FREEFALL') {
      const exitKick = snapshot.freefallTime < 0.35 ? Math.sin(snapshot.freefallTime * 18) * 0.35 : 0;
      const buffetA = Math.sin(timeSec * 14.0) * 0.03;
      const buffetB = Math.cos(timeSec * 17.0) * 0.03;

      // Smoothly transition into horizontal belly-fly arch pose in freefall
      const bellyTilt = Math.min(1, snapshot.freefallTime / 0.55);
      this.bodyPivot.rotation.x = snapshot.pitchRad * 0.6 - bellyTilt * 0.75;

      // Knees bent slightly upward in belly-fly arch
      this.leftLeg.rotation.set(-0.42 + exitKick + buffetA, 0, -0.24);
      this.rightLeg.rotation.set(-0.42 - exitKick + buffetB, 0, 0.24);
      this.leftKnee.rotation.set(-0.5, 0, 0);
      this.rightKnee.rotation.set(-0.5, 0, 0);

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
        // Smoothly reach BACK (+Z) & slightly INWARD (-X) right onto the orange BOC handle at (0.145, 0.91, 0.21)
        const r = Math.min(1, snapshot.handReachProgress);
        const reach = r * (2 - r);
        this.rightArm.rotation.set(
          armForward + (-0.42 - armForward) * reach,
          0,
          armOut + (-0.18 - armOut) * reach
        );
        this.rightElbow.rotation.set(0.85 + (-0.45 - 0.85) * reach, 0, 0);
      } else if (snapshot.handOnPc) {
        // Hand-held PC held forward (+X) and out to the side, with tiny windup before pitch
        const w = snapshot.handReachProgress;
        this.rightArm.rotation.set(1.5 - w * 0.45 + buffetA, 0, 0.85 - w * 0.25);
        this.rightElbow.rotation.set(0.85 + w * 0.35, 0, 0);
      } else {
        this.rightArm.rotation.set(armForward + buffetA, 0, armOut);
        this.rightElbow.rotation.set(0.85 * (1 - trackSweep * 0.7), 0, 0);
      }
    } else if (snapshot.phase === 'DEPLOYING') {
      if (snapshot.deployState !== 'INFLATING') {
        // Maintain neutral belly-fly arch ("коробка") from PC throw through line stretch!
        this.bodyPivot.rotation.x = snapshot.pitchRad * 0.6 - 0.75;
        this.leftLeg.rotation.set(-0.42, 0, -0.24);
        this.rightLeg.rotation.set(-0.42, 0, 0.24);
        this.leftKnee.rotation.set(-0.5, 0, 0);
        this.rightKnee.rotation.set(-0.5, 0, 0);
        this.leftArm.rotation.set(1.65, 0, -0.95);
        this.leftElbow.rotation.set(0.85, 0, 0);

        if (snapshot.deployState === 'PC_PITCH') {
          // Crisp throw motion out to the right and slightly forward (~115 deg from rear body axis)
          this.rightArm.rotation.set(0.58, 0.22, 1.48);
          this.rightElbow.rotation.set(0.2, 0, 0);
        } else {
          // Neutral belly-fly arms spread out to sides during BRIDLE_STRETCH & LINE_STRETCH
          this.rightArm.rotation.set(1.65, 0, 0.95);
          this.rightElbow.rotation.set(0.85, 0, 0);
        }
      } else {
        // INFLATING: canopy pulls jumper upright, hands reach up to risers
        this.leftArm.rotation.set(2.45, 0, -0.15);
        this.rightArm.rotation.set(2.45, 0, 0.15);
        this.leftElbow.rotation.set(0.2, 0, 0);
        this.rightElbow.rotation.set(0.2, 0, 0);
        this.leftLeg.rotation.set(0.2, 0, -0.08);
        this.rightLeg.rotation.set(0.2, 0, 0.08);
        this.leftKnee.rotation.set(-0.22, 0, 0);
        this.rightKnee.rotation.set(-0.22, 0, 0);
      }
    } else if (snapshot.phase === 'CANOPY') {
      // Full toggle range: straight UP (pull=0) -> elbows bend past shoulders (pull=0.5) -> straight DOWN at hips (pull=1)
      // Plus subtle pull toward shoulders when pulling front risers!
      const leftPull = snapshot.leftToggleDeflection;
      const rightPull = snapshot.rightToggleDeflection;
      const frontPull = snapshot.frontRiserDeflection;

      this.leftArm.rotation.set(
        2.85 - leftPull * 2.7 - frontPull * 0.52,
        0,
        -0.16 - leftPull * 0.14
      );
      this.leftElbow.rotation.set(
        0.06 + leftPull * 0.82 + frontPull * 0.58,
        0,
        0
      );

      this.rightArm.rotation.set(
        2.85 - rightPull * 2.7 - frontPull * 0.52,
        0,
        0.16 + rightPull * 0.14
      );
      this.rightElbow.rotation.set(
        0.06 + rightPull * 0.82 + frontPull * 0.58,
        0,
        0
      );

      this.leftLeg.rotation.set(0.25, 0, -0.08);
      this.rightLeg.rotation.set(0.25, 0, 0.08);
      this.leftKnee.rotation.set(-0.22, 0, 0);
      this.rightKnee.rotation.set(-0.22, 0, 0);
    } else {
      // LANDED (walkable on ground!) or CRASHED
      this.leftElbow.rotation.set(0.2, 0, 0);
      this.rightElbow.rotation.set(0.2, 0, 0);
      if (snapshot.landingOutcome === 'CRASH') {
        if (snapshot.crashReason === 'TOWER' || snapshot.crashReason === 'POWERLINE') {
          // Hung up limp on the antenna / powerline
          this.bodyPivot.rotation.set(0.22, 0.15, 0.18);
          this.bodyPivot.position.y = 0;
        } else {
          // Momentum-driven ragdoll tumble & sprawl on ground impact
          const skidSpd = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
          const flail = Math.min(1, skidSpd / 6);
          const t = snapshot.postLandingTime;
          this.bodyPivot.rotation.set(
            Math.PI * 0.48 + Math.sin(t * 9) * 0.35 * flail,
            0.3 + snapshot.rollRad * 0.4,
            0.4 + Math.cos(t * 8) * 0.35 * flail
          );
          this.bodyPivot.position.y = 0.22 + Math.abs(Math.sin(t * 7)) * 0.12 * flail;
          this.leftArm.rotation.set(1.2 * flail + 0.4, 0, -0.9 - 0.5 * flail);
          this.rightArm.rotation.set(-0.6 * flail + 0.3, 0, 0.9 + 0.5 * flail);
          this.leftElbow.rotation.set(0.7, 0, 0);
          this.rightElbow.rotation.set(0.9, 0, 0);
          this.leftLeg.rotation.set(0.35 * flail, 0, -0.22);
          this.rightLeg.rotation.set(-0.45 * flail, 0, 0.28);
          this.leftKnee.rotation.set(-0.45, 0, 0);
          this.rightKnee.rotation.set(-0.65, 0, 0);
        }
      } else if (snapshot.landingOutcome === 'PLF' && snapshot.postLandingTime < 2.1) {
        // Hard landing (GTA-style fall onto ground, then get back up!)
        const t = snapshot.postLandingTime;
        if (t < 1.2) {
          const fallT = Math.min(1, t / 0.35);
          this.bodyPivot.rotation.set(fallT * Math.PI * 0.46, 0.2 * fallT, 0.28 * fallT);
          this.bodyPivot.position.y = 0.22 * fallT;
          this.leftArm.rotation.set(0.6 * fallT, 0, -0.5 * fallT);
          this.rightArm.rotation.set(0.6 * fallT, 0, 0.5 * fallT);
        } else {
          const standT = Math.min(1, (t - 1.2) / 0.85);
          const inv = 1 - standT;
          this.bodyPivot.rotation.set(inv * Math.PI * 0.46, 0.2 * inv, 0.28 * inv);
          this.bodyPivot.position.y = 0.22 * inv;
          this.leftArm.rotation.set(0.6 * inv, 0, -0.5 * inv);
          this.rightArm.rotation.set(0.6 * inv, 0, 0.5 * inv);
        }
      } else if (!snapshot.canopyPacked) {
        // Packing canopy on the ground (~3s)
        const packBob = Math.sin(timeSec * 6) * 0.12;
        this.bodyPivot.rotation.set(0.45, 0, 0);
        this.leftLeg.rotation.set(-0.35, 0, 0);
        this.rightLeg.rotation.set(-0.35, 0, 0);
        this.leftKnee.rotation.set(-0.6, 0, 0);
        this.rightKnee.rotation.set(-0.6, 0, 0);
        this.leftArm.rotation.set(0.8 + packBob, 0, -0.15);
        this.rightArm.rotation.set(0.8 - packBob, 0, 0.15);
      } else {
        const speed = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
        const walkSwing = speed > 0.1 ? Math.sin(timeSec * 10) * 0.52 : 0;
        this.leftLeg.rotation.set(walkSwing, 0, 0);
        this.rightLeg.rotation.set(-walkSwing, 0, 0);
        this.leftKnee.rotation.set(0, 0, 0);
        this.rightKnee.rotation.set(0, 0, 0);
        this.leftArm.rotation.set(-walkSwing * 0.7, 0, -0.08);
        this.rightArm.rotation.set(walkSwing * 0.7, 0, 0.08);
      }
    }

    // Smooth 0.18s limb blend across phase transitions (e.g. FREEFALL -> DEPLOYING -> CANOPY)
    if (this.poseBlendAlpha < 1) {
      this.poseBlendAlpha = Math.min(1, this.poseBlendAlpha + dt / 0.18);
      const b = this.poseBlendAlpha * (2 - this.poseBlendAlpha);
      for (let i = 0; i < limbs.length; i++) {
        const [px, py, pz] = this.prevLimbEulers[i];
        const r = limbs[i].rotation;
        r.set(px + (r.x - px) * b, py + (r.y - py) * b, pz + (r.z - pz) * b);
      }
    }

    // Orange BOC handle on bottom-right of rig (stays visible while reaching/holding it until PC is pitched!)
    this.bocHandleMesh.visible = isBocMode && !snapshot.pcDeployed;

    // Hand-held PC visibility (ONLY in hand-held mode, NOT outside rig during BOC pocket reach)
    this.handPcMesh.visible = !isBocMode && snapshot.handOnPc && !snapshot.pcDeployed;

    // Stashbag visible in right hand once canopy is packed post-landing
    this.stashBagMesh.visible = snapshot.canopyPacked;

    // Static-line anchor rope + small breakcord loop tied onto bridle (~1.05m from PC)
    const showStaticCord =
      (snapshot.staticLineAttached || (snapshot.staticLineRiggingTimer > 0 && snapshot.staticLineRiggingProgress > 0.45)) &&
      (snapshot.phase === 'PLATFORM' || snapshot.phase === 'FREEFALL' || snapshot.deployState === 'LINE_STRETCH');
    this.staticLineCord.visible = showStaticCord;
    this.breakcordLoop.visible = showStaticCord;
    if (showStaticCord) {
      const anchor = new THREE.Vector3(
        snapshot.staticLineAnchor.x,
        snapshot.staticLineAnchor.y,
        snapshot.staticLineAnchor.z
      );
      const knotPt = new THREE.Vector3();
      if (snapshot.pcDeployed) {
        // On bridle ~1.05m from the pilot chute toward the rig
        const pcPt = new THREE.Vector3(snapshot.pcPosition.x, snapshot.pcPosition.y, snapshot.pcPosition.z);
        const rigPt = new THREE.Vector3();
        this.rigBackAnchor.getWorldPosition(rigPt);
        const toRig = new THREE.Vector3().subVectors(rigPt, pcPt);
        const dist = toRig.length();
        if (dist > 0.1) {
          knotPt.copy(pcPt).addScaledVector(toRig.normalize(), Math.min(1.05, dist * 0.6));
        } else {
          knotPt.copy(rigPt);
        }
      } else {
        knotPt.set(0, -0.26, 0);
        this.rightElbow.localToWorld(knotPt);
      }
      const dir = new THREE.Vector3().subVectors(knotPt, anchor);
      const len = Math.max(0.05, dir.length());
      this.staticLineCord.position.copy(anchor).addScaledVector(dir, 0.5);
      this.staticLineCord.scale.set(1, len, 1);
      this.staticLineCord.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());

      this.breakcordLoop.position.copy(knotPt);
      this.breakcordLoop.quaternion.copy(this.staticLineCord.quaternion);
    }

    // Deployed 42" PC & 2.7m bridle ribbon (hide once packed into stashbag)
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
        // Trailing behind canopy: dynamically breathes, collapses & flutters based on airflow & turns
        const inf = snapshot.pcInflation;
        const breathe = Math.sin(timeSec * 12) * (1 - inf * 0.65) * 0.09;
        const rad = 0.54 + 0.42 * inf + breathe;
        const hgt = 0.46 + 0.48 * inf - breathe * 0.5;
        this.deployedPcGroup.scale.set(rad, hgt, rad);
        this.deployedPcGroup.lookAt(startPos);
        this.deployedPcGroup.rotateX(-Math.PI / 2);
      } else if (snapshot.deployState === 'PC_PITCH' || snapshot.deployState === 'BRIDLE_STRETCH') {
        // Compact folded bundle right after throw, unfolding into full mushroom dome as bridle stretches taut
        const bridleTaut = Math.max(0, Math.min(1, (bridleDist - 0.45) / 2.35));
        const unfold = snapshot.deployState === 'PC_PITCH' ? bridleTaut * 0.25 : 0.25 + 0.75 * bridleTaut;
        const radScale = 0.20 + 0.80 * unfold;
        const hScale = 0.55 + 0.45 * unfold;
        this.deployedPcGroup.scale.set(radScale, hScale, radScale);
        this.deployedPcGroup.lookAt(startPos);
        this.deployedPcGroup.rotateX(-Math.PI / 2);
      } else {
        // Line stretch / inflating: full 41" inflated dome pulling away from jumper
        this.deployedPcGroup.scale.set(1, 1, 1);
        this.deployedPcGroup.lookAt(startPos);
        this.deployedPcGroup.rotateX(-Math.PI / 2);
      }
    }
  }
}
