import * as THREE from 'three';
import type { TrackSystem } from '../physics/TrackSystem';
import type { BrakeNotch, PowerNotch } from '../physics/TrainPhysics';
import {
  createCoachSideTexture,
  createHeadCarSideTexture,
  createHeadrestTexture,
  createNoseConeTexture,
  createSeatBatikTexture,
  DriverCabDisplay,
} from './EcrlTextures';

export interface DoorAnimMesh {
  mesh: THREE.Group;
  closedZ: number;
  sideSign: number; // -1 left, +1 right
  slideDir: number; // -1 or +1 along local Z
}

/**
 * Builds the 6-Car ECRL High-Speed Electric Multiple Unit (EMU) matching the reference specification boards:
 * - Sculpted aerodynamic nose cone with Royal Blue hood, white ECRL hibiscus emblem & dual LED headlights
 * - White metallic coaches with sweeping Blue/Cyan Hibiscus Batik & Wau Bulan livery
 * - Red single-arm roof pantographs, HVAC pods, dark articulated gangways & rotating wheelset bogies
 * - Sliding passenger plug doors animated by DoorSystem
 * - Detailed 3D Driver's Cabin (Camera 1) with live TCMS display & animated Power/Brake levers
 * - Detailed 3D 3+2 Passenger Cabin (Camera 3) with Turquoise Batik upholstery, white ECRL headrests & windows
 */
export class EcrlTrainModel {
  public readonly root = new THREE.Group();
  public readonly carGroups: THREE.Group[] = [];
  public readonly cabDisplay = new DriverCabDisplay();

  /** Total number of cars in the consist */
  public readonly numCars = 6;
  /** Length of each car body (excluding nose cone extension on head/tail cars) */
  public readonly carBodyLength = 22.8;
  public readonly noseLength = 5.4;
  public readonly carSpacing = 23.7;

  private readonly wheels: THREE.Object3D[] = [];
  private readonly doors: DoorAnimMesh[] = [];
  private powerLeverPivot: THREE.Object3D | null = null;
  private brakeLeverPivot: THREE.Object3D | null = null;
  private cabinInfoCanvas: HTMLCanvasElement | null = null;
  private cabinInfoTexture: THREE.CanvasTexture | null = null;
  private lastCabinInfoSig = '';

  /** Interior Driver Cab group (shown exclusively in Camera 1 Driver View) */
  public driverCabGroup: THREE.Group | null = null;
  /** Anchor inside Car 1 Driver's Cab for Camera 1 */
  public readonly driverCameraAnchor = new THREE.Object3D();
  /** Anchor inside Car 2 Passenger Cabin for Camera 3 */
  public readonly passengerCameraAnchor = new THREE.Object3D();
  /** Seat slots inside Car 2 so PassengerSystem can place seated/boarding characters */
  public readonly interiorSeatAnchors: THREE.Vector3[] = [];

  constructor() {
    this.buildConsist();
  }

  private buildConsist(): void {
    const headLeftTex = createHeadCarSideTexture(true);
    const headRightTex = createHeadCarSideTexture(false);
    const noseTex = createNoseConeTexture();
    const batikSeatTex = createSeatBatikTexture();
    const headrestTex = createHeadrestTexture();

    const roofMat = new THREE.MeshStandardMaterial({
      color: 0xe3e9f0,
      roughness: 0.42,
      metalness: 0.22,
    });
    const underframeMat = new THREE.MeshStandardMaterial({
      color: 0x252c36,
      roughness: 0.72,
      metalness: 0.35,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x1e242d,
      roughness: 0.58,
      metalness: 0.48,
    });
    const pantographRedMat = new THREE.MeshStandardMaterial({
      color: 0xc9222b,
      roughness: 0.38,
      metalness: 0.45,
    });

    for (let i = 0; i < this.numCars; i++) {
      const car = new THREE.Group();
      car.name = `ecrl-car-${i + 1}`;

      const isLeadHead = i === 0;
      const isTailHead = i === this.numCars - 1;
      const isPassengerViewCoach = i === 1; // Car 2 hosts the full 3+2 Passenger Cabin interior!

      if (isLeadHead || isTailHead) {
        this.buildHeadCar(
          car,
          isLeadHead,
          headLeftTex,
          headRightTex,
          noseTex,
          roofMat,
          underframeMat,
          darkMetalMat,
          pantographRedMat
        );
      } else {
        const sideTex = createCoachSideTexture(i + 1, isPassengerViewCoach);
        this.buildIntermediateCoach(
          car,
          i,
          sideTex,
          isPassengerViewCoach,
          roofMat,
          underframeMat,
          darkMetalMat,
          pantographRedMat,
          batikSeatTex,
          headrestTex
        );
      }

      // Bogies (front and rear bogie per car)
      const bogieOffset = 7.8;
      const bogieFront = this.createBogie(darkMetalMat);
      bogieFront.position.set(0, 0.48, -bogieOffset);
      car.add(bogieFront);

      const bogieRear = this.createBogie(darkMetalMat);
      bogieRear.position.set(0, 0.48, bogieOffset);
      car.add(bogieRear);

      // Articulated accordion gangway coupler at rear of cars 0..4
      if (i < this.numCars - 1) {
        const gangway = new THREE.Mesh(
          new THREE.BoxGeometry(2.62, 3.12, 0.96),
          new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.85 })
        );
        gangway.position.set(0, 2.52, this.carBodyLength * 0.5 + 0.45);
        car.add(gangway);
      }

      this.carGroups.push(car);
      this.root.add(car);
    }
  }

  /**
   * Builds Lead Head Car (Car 1, facing -Z) or Rear Tail Car (Car 6, rotated 180 deg to face +Z).
   */
  private buildHeadCar(
    car: THREE.Group,
    isLead: boolean,
    leftTex: THREE.CanvasTexture,
    rightTex: THREE.CanvasTexture,
    noseTex: THREE.CanvasTexture,
    roofMat: THREE.Material,
    underframeMat: THREE.Material,
    darkMetalMat: THREE.Material,
    pantographRedMat: THREE.Material
  ): void {
    const hullGroup = new THREE.Group();
    if (!isLead) {
      // Tail car faces backward (+Z)
      hullGroup.rotation.y = Math.PI;
    }

    const halfL = this.carBodyLength * 0.5; // 11.4m
    const width = 3.08;
    const wallBottom = 0.95;
    const wallHeight = 2.85;

    // Left & Right curved/chamfered side panels with ECRL Batik Wave Livery
    // Left side (-X): front nose is at -Z, so UV +U (+1) should map to -Z!
    // In PlaneGeometry facing -X (rotation.y = -PI/2): local +X maps to -Z! So flipHorizontal=false puts nose on +U (-Z)!
    const leftMat = new THREE.MeshStandardMaterial({
      map: leftTex,
      roughness: 0.28,
      metalness: 0.12,
    });
    const rightMat = new THREE.MeshStandardMaterial({
      map: rightTex,
      roughness: 0.28,
      metalness: 0.12,
    });

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(this.carBodyLength, wallHeight), leftMat);
    leftWall.rotation.y = -Math.PI / 2;
    leftWall.position.set(-width * 0.5, wallBottom + wallHeight * 0.5, 0);
    leftWall.castShadow = true;
    hullGroup.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(this.carBodyLength, wallHeight), rightMat);
    rightWall.rotation.y = Math.PI / 2;
    rightWall.position.set(width * 0.5, wallBottom + wallHeight * 0.5, 0);
    rightWall.castShadow = true;
    hullGroup.add(rightWall);

    // Smooth arched roof
    const roofGeo = this.createRoofArchGeometry(width, this.carBodyLength);
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.set(0, wallBottom + wallHeight, 0);
    roofMesh.castShadow = true;
    hullGroup.add(roofMesh);

    // Underframe chassis belly
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.16, 0.58, this.carBodyLength - 0.2),
      underframeMat
    );
    chassis.position.set(0, 0.72, 0);
    hullGroup.add(chassis);

    // Rear bulkhead wall
    const rearWall = new THREE.Mesh(new THREE.BoxGeometry(width - 0.04, wallHeight, 0.12), roofMat);
    rearWall.position.set(0, wallBottom + wallHeight * 0.5, halfL - 0.06);
    hullGroup.add(rearWall);

    // Sculpted 3D Aerodynamic Bullet Nose Cone extending from z = -halfL to z = -(halfL + noseLength)
    const noseGeo = this.createAerodynamicNoseGeometry(width, wallBottom, wallHeight, this.noseLength);
    const noseMat = new THREE.MeshStandardMaterial({
      map: noseTex,
      roughness: 0.24,
      metalness: 0.15,
    });
    const noseMesh = new THREE.Mesh(noseGeo, noseMat);
    noseMesh.position.set(0, 0, -halfL);
    noseMesh.castShadow = true;
    hullGroup.add(noseMesh);

    // Lower aerodynamic nose cowcatcher / snowplough skirt
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.32, 0.44, 20, 1, false, Math.PI * 0.5, Math.PI),
      underframeMat
    );
    skirt.position.set(0, 0.64, -halfL - this.noseLength + 1.45);
    hullGroup.add(skirt);

    // Angled LED Headlight Clusters (glowing white-cyan on Lead car, red marker lights on Tail car)
    const lightColor = isLead ? 0xeaf8ff : 0xff2233;
    const lightEmissive = isLead ? 0xaeeaff : 0xff1e2d;
    const ledMat = new THREE.MeshStandardMaterial({
      color: lightColor,
      emissive: lightEmissive,
      emissiveIntensity: isLead ? 2.4 : 1.6,
      roughness: 0.15,
    });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x0b121c, roughness: 0.3 });

    for (const side of [-1, 1]) {
      const cluster = new THREE.Group();
      cluster.position.set(side * 0.92, 1.68, -halfL - 3.35);
      cluster.rotation.y = side * -0.34;
      cluster.rotation.x = 0.36;

      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.18), housingMat);
      cluster.add(bezel);

      const lens1 = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), ledMat);
      lens1.position.set(-0.1, 0, -0.07);
      cluster.add(lens1);

      const lens2 = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), ledMat);
      lens2.position.set(0.09, -0.015, -0.07);
      cluster.add(lens2);

      // DRL LED strip
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.028, 0.05), ledMat);
      strip.position.set(0, -0.065, -0.08);
      cluster.add(strip);

      hullGroup.add(cluster);
    }

    // Red Single-Arm High-Voltage Roof Pantograph near rear of Head Car (matching Ref Images 1, 3, 4!)
    const panto = this.createRedPantograph(pantographRedMat, darkMetalMat);
    panto.position.set(0, wallBottom + wallHeight + 0.3, halfL - 4.2);
    hullGroup.add(panto);

    // Roof HVAC unit
    const hvac = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.26, 4.2), roofMat);
    hvac.position.set(0, wallBottom + wallHeight + 0.34, -1.5);
    hullGroup.add(hvac);

    // Animated Passenger Sliding Door at rear end of head car
    this.addSlidingDoorsToCar(hullGroup, width, halfL - 2.3, isLead ? 1 : -1);

    // Build full 3D Driver's Cabin Interior inside Lead Head Car for Camera 1!
    if (isLead) {
      this.buildDriverCabinInterior(hullGroup, halfL);
    }

    car.add(hullGroup);
  }

  /**
   * Sculpted multi-section lofted BufferGeometry for the aerodynamic CRRC ECRL nose cone.
   */
  private createAerodynamicNoseGeometry(
    width: number,
    wallBottom: number,
    wallHeight: number,
    noseLength: number
  ): THREE.BufferGeometry {
    const rings = 20;
    const segs = 28;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const halfW = width * 0.5;
    const roofBaseY = wallBottom + wallHeight;
    const roofCrownY = roofBaseY + 0.42;
    const tipY = 1.24;

    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      const z = -t * noseLength;

      // Blend factor from exact coach collar (t=0) to bullet nose (t>=0.28)
      const collarBlend = Math.min(1, t / 0.28);
      const smoothCollar = collarBlend * collarBlend * (3 - 2 * collarBlend);

      const widthScale = Math.pow(Math.max(0.001, 1 - Math.pow(t, 1.85)), 0.54);
      const topY = tipY + (roofCrownY - tipY) * Math.pow(Math.max(0, 1 - t), 0.78);
      const botY = wallBottom + (tipY - 0.34 - wallBottom) * Math.pow(t, 1.5);
      const midY = (topY + botY) * 0.48;
      const rx = halfW * widthScale;
      const ryTop = Math.max(0.02, topY - midY);
      const ryBot = Math.max(0.02, midY - botY);

      for (let s = 0; s <= segs; s++) {
        const frac = s / segs;
        const angle = frac * Math.PI * 2;
        const sinA = -Math.sin(angle);
        const cosA = -Math.cos(angle);

        // 1. Streamlined bullet superellipse coordinates
        const squareness = 1 - 0.55 * t;
        const sx = Math.sign(sinA) * Math.pow(Math.abs(sinA), 1 - 0.28 * squareness);
        const sy = Math.sign(cosA) * Math.pow(Math.abs(cosA), 1 - 0.18 * squareness);
        const bulletX = sx * rx;
        const bulletY = sy >= 0 ? midY + sy * ryTop : midY + sy * ryBot;

        // 2. Exact coach body perimeter at t = 0 (bottom -> left wall -> arched roof -> right wall -> bottom)
        let collarX = 0;
        let collarY = wallBottom;
        if (frac < 0.15) {
          // Bottom left
          const k = frac / 0.15;
          collarX = -k * halfW;
          collarY = wallBottom;
        } else if (frac < 0.35) {
          // Left vertical wall
          const k = (frac - 0.15) / 0.2;
          collarX = -halfW;
          collarY = wallBottom + k * wallHeight;
        } else if (frac <= 0.65) {
          // Arched coach roof (matches createRoofArchGeometry quadratic arch!)
          const k = (frac - 0.35) / 0.3; // 0..1 across -halfW .. +halfW
          collarX = -halfW + k * width;
          const normX = collarX / halfW;
          collarY = roofBaseY + 0.21 * (1 - normX * normX);
        } else if (frac < 0.85) {
          // Right vertical wall
          const k = (frac - 0.65) / 0.2;
          collarX = halfW;
          collarY = roofBaseY - k * wallHeight;
        } else {
          // Bottom right
          const k = (frac - 0.85) / 0.15;
          collarX = halfW * (1 - k);
          collarY = wallBottom;
        }

        const x = collarX * (1 - smoothCollar) + bulletX * smoothCollar;
        const y = collarY * (1 - smoothCollar) + bulletY * smoothCollar;

        positions.push(x, y, z);

        const u = 0.5 + (x / (halfW * 2)) * 0.96;
        const v = Math.min(0.995, Math.max(0.005, t));
        uvs.push(u, v);
      }
    }

    const stride = segs + 1;
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * stride + s;
        const b = a + stride;
        const c = a + 1;
        const d = b + 1;
        // Outward-facing counter-clockwise winding!
        indices.push(a, c, b);
        indices.push(c, d, b);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private createRoofArchGeometry(width: number, length: number): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    const hw = width * 0.5;
    shape.moveTo(-hw, 0);
    shape.quadraticCurveTo(0, 0.42, hw, 0);
    shape.lineTo(-hw, 0);

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: length,
      bevelEnabled: false,
      curveSegments: 14,
    });
    extrude.translate(0, 0, -length * 0.5);
    return extrude;
  }

  /**
   * Builds intermediate passenger coaches (Cars 2..5).
   * Car 2 (`isPassengerViewCoach = true`) includes transparent real windows and the complete 3+2 Batik Cabin Interior!
   */
  private buildIntermediateCoach(
    car: THREE.Group,
    carIndex: number,
    sideTex: THREE.CanvasTexture,
    isPassengerViewCoach: boolean,
    roofMat: THREE.Material,
    underframeMat: THREE.Material,
    darkMetalMat: THREE.Material,
    pantographRedMat: THREE.Material,
    batikSeatTex: THREE.CanvasTexture,
    headrestTex: THREE.CanvasTexture
  ): void {
    const width = 3.08;
    const wallBottom = 0.95;
    const wallHeight = 2.85;
    const halfL = this.carBodyLength * 0.5;

    const wallMat = new THREE.MeshStandardMaterial({
      map: sideTex,
      transparent: isPassengerViewCoach,
      alphaTest: isPassengerViewCoach ? 0.35 : 0,
      side: isPassengerViewCoach ? THREE.DoubleSide : THREE.FrontSide,
      roughness: 0.28,
      metalness: 0.12,
    });

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(this.carBodyLength, wallHeight), wallMat);
    leftWall.rotation.y = -Math.PI / 2;
    leftWall.position.set(-width * 0.5, wallBottom + wallHeight * 0.5, 0);
    leftWall.castShadow = true;
    car.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(this.carBodyLength, wallHeight), wallMat);
    rightWall.rotation.y = Math.PI / 2;
    rightWall.position.set(width * 0.5, wallBottom + wallHeight * 0.5, 0);
    rightWall.castShadow = true;
    car.add(rightWall);

    // Subtle tinted glass panes for Passenger View coach (lightweight StandardMaterial for fast WebGL)
    if (isPassengerViewCoach) {
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x9ad6ff,
        transparent: true,
        opacity: 0.12,
        roughness: 0.15,
      });
      const leftGlass = new THREE.Mesh(new THREE.PlaneGeometry(this.carBodyLength - 3.5, 0.85), glassMat);
      leftGlass.rotation.y = Math.PI / 2;
      leftGlass.position.set(-width * 0.5 + 0.02, 2.52, 0);
      car.add(leftGlass);

      const rightGlass = new THREE.Mesh(new THREE.PlaneGeometry(this.carBodyLength - 3.5, 0.85), glassMat);
      rightGlass.rotation.y = -Math.PI / 2;
      rightGlass.position.set(width * 0.5 - 0.02, 2.52, 0);
      car.add(rightGlass);
    }

    const roofGeo = this.createRoofArchGeometry(width, this.carBodyLength);
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.set(0, wallBottom + wallHeight, 0);
    roofMesh.castShadow = true;
    car.add(roofMesh);

    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.16, 0.58, this.carBodyLength - 0.2),
      underframeMat
    );
    chassis.position.set(0, 0.72, 0);
    car.add(chassis);

    // End bulkheads
    for (const zSign of [-1, 1]) {
      const endWall = new THREE.Mesh(new THREE.BoxGeometry(width - 0.06, wallHeight, 0.1), roofMat);
      endWall.position.set(0, wallBottom + wallHeight * 0.5, zSign * (halfL - 0.05));
      car.add(endWall);
    }

    // HVAC roof pod
    const hvac = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.25, 4.5), roofMat);
    hvac.position.set(0, wallBottom + wallHeight + 0.33, 0);
    car.add(hvac);

    // Car 5 also carries a second roof pantograph (like modern 6-car EMU power distribution)
    if (carIndex === 4) {
      const panto = this.createRedPantograph(pantographRedMat, darkMetalMat);
      panto.position.set(0, wallBottom + wallHeight + 0.3, -4.5);
      panto.rotation.y = Math.PI;
      car.add(panto);
    }

    // Animated sliding passenger doors at front and rear vestibules of each coach
    this.addSlidingDoorsToCar(car, width, -halfL + 2.1, 1);
    this.addSlidingDoorsToCar(car, width, halfL - 2.1, 1);

    // Build Full 3+2 Passenger Cabin Interior inside Car 2!
    if (isPassengerViewCoach) {
      this.buildPassengerCabinInterior(car, batikSeatTex, headrestTex);
    }
  }

  /**
   * Adds flush plug passenger doors on both Left (-X) and Right (+X) sides of a car.
   */
  private addSlidingDoorsToCar(
    parent: THREE.Group,
    carWidth: number,
    zPos: number,
    orientationSign: number
  ): void {
    const doorMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5fa,
      roughness: 0.3,
      metalness: 0.15,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x134788, roughness: 0.35 });
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0x0d1826,
      roughness: 0.15,
      metalness: 0.5,
    });
    const recessMat = new THREE.MeshStandardMaterial({
      color: 0xd9e2ec,
      emissive: 0x334455,
      emissiveIntensity: 0.35,
    });

    for (const side of [-1, 1]) {
      // Dark/lit vestibule doorway backing visible when door slides open!
      const doorwayBack = new THREE.Mesh(new THREE.PlaneGeometry(1.26, 2.12), recessMat);
      doorwayBack.rotation.y = side * (Math.PI / 2);
      doorwayBack.position.set(side * (carWidth * 0.5 - 0.03), 2.12, zPos);
      parent.add(doorwayBack);

      // Two bi-parting plug door leaves per doorway
      for (const leafDir of [-1, 1]) {
        const doorLeaf = new THREE.Group();
        const leafZ = zPos + leafDir * 0.32;
        doorLeaf.position.set(side * (carWidth * 0.5 + 0.012), 2.12, leafZ);

        const panel = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.1, 0.62), doorMat);
        doorLeaf.add(panel);

        const blueBand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.72, 0.62), trimMat);
        blueBand.position.y = 0.34;
        doorLeaf.add(blueBand);

        const glass = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.54, 0.42), windowMat);
        glass.position.y = 0.35;
        doorLeaf.add(glass);

        parent.add(doorLeaf);
        this.doors.push({
          mesh: doorLeaf,
          closedZ: leafZ,
          sideSign: side * orientationSign,
          slideDir: leafDir,
        });
      }
    }
  }

  /**
   * Builds the authentic Red Single-Arm High-Voltage Roof Pantograph seen in Reference Images 1, 3, and 4.
   */
  private createRedPantograph(redMat: THREE.Material, darkMat: THREE.Material): THREE.Group {
    const group = new THREE.Group();

    // Base frame & white ceramic insulators
    const insulatorMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.3 });
    for (const sx of [-0.48, 0.48]) {
      for (const sz of [-0.55, 0.55]) {
        const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.22, 10), insulatorMat);
        ins.position.set(sx, 0.11, sz);
        group.add(ins);
      }
    }

    const baseFrame = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.08, 1.25), redMat);
    baseFrame.position.y = 0.24;
    group.add(baseFrame);

    // Lower arm rising backward-upward
    const lowerArm = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.55, 10), redMat);
    lowerArm.position.set(0, 0.68, 0.36);
    lowerArm.rotation.x = -0.88;
    group.add(lowerArm);

    // Upper knee & upper arm reaching forward-upward to contact wire height (~5.45m above rail)
    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 1.65, 10), redMat);
    upperArm.position.set(0, 1.32, 0.28);
    upperArm.rotation.x = 0.94;
    group.add(upperArm);

    // Carbon contact collector head bow
    const panHead = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.05, 0.18), darkMat);
    panHead.position.set(0, 1.78, -0.35);
    group.add(panHead);

    const hornL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.08), redMat);
    hornL.position.set(-0.88, 1.73, -0.35);
    hornL.rotation.z = 0.45;
    group.add(hornL);

    const hornR = hornL.clone();
    hornR.position.x = 0.88;
    hornR.rotation.z = -0.45;
    group.add(hornR);

    return group;
  }

  private createBogie(darkMat: THREE.Material): THREE.Group {
    const bogie = new THREE.Group();
    const steelWheelMat = new THREE.MeshStandardMaterial({
      color: 0x454f5e,
      roughness: 0.35,
      metalness: 0.78,
    });

    // Side frames
    for (const sx of [-0.95, 0.95]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 2.75), darkMat);
      beam.position.set(sx, 0.06, 0);
      bogie.add(beam);

      // Secondary air spring suspension bolster
      const spring = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.28, 12), darkMat);
      spring.position.set(sx * 0.88, 0.24, 0);
      bogie.add(spring);
    }

    // Two wheelset axles per bogie (2.5m wheelbase, 1.435m standard gauge)
    for (const az of [-1.08, 1.08]) {
      const axleGroup = new THREE.Group();
      axleGroup.position.set(0, -0.02, az);

      const axleRod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.075, 1.82, 10),
        steelWheelMat
      );
      axleRod.rotation.z = Math.PI / 2;
      axleGroup.add(axleRod);

      for (const wx of [-0.74, 0.74]) {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.44, 0.44, 0.13, 18),
          steelWheelMat
        );
        wheel.rotation.z = Math.PI / 2;
        wheel.position.x = wx;
        axleGroup.add(wheel);

        // Visual spoke/disc marker so wheel rotation is visibly crisp in Side View!
        const hubBolt = new THREE.Mesh(
          new THREE.BoxGeometry(0.15, 0.58, 0.09),
          darkMat
        );
        hubBolt.position.x = wx;
        axleGroup.add(hubBolt);
      }

      this.wheels.push(axleGroup);
      bogie.add(axleGroup);
    }

    return bogie;
  }

  /**
   * Builds the First-Person 3D Driver's Cabin inside Car 1 (Camera 1 – Driver View).
   * Positioned cleanly ahead of the outer nose shell around the windshield lookout so forward track visibility is crystal clear!
   */
  private buildDriverCabinInterior(hullGroup: THREE.Group, halfL: number): void {
    const cab = new THREE.Group();
    // Place cab cockpit right at the forward nose cone throat (z = -halfL - 2.05)
    //Wait: if the outer nose cone mesh covers z = -halfL .. -(halfL + 5.4) with FrontSide rendering,
    // a camera INSIDE the nose cone looking forward (-Z) looks through the BACKFACES of noseMesh!
    // Because noseMat has `side: THREE.FrontSide` (default), backfaces are automatically invisible from inside,
    // giving an unobstructed view out while we build our high-detail 3D interior windshield frame, pillars, wipers & dashboard!
    cab.position.set(0, 2.22, -halfL - 1.55);

    const deskMat = new THREE.MeshStandardMaterial({
      color: 0x161f2c,
      roughness: 0.55,
      metalness: 0.25,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x243244,
      roughness: 0.45,
      metalness: 0.3,
    });
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x0e1520,
      roughness: 0.65,
    });

    // Cabin floor & rear bulkhead behind driver
    const floor = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.08, 2.5), pillarMat);
    floor.position.set(0, -0.58, 0.1);
    cab.add(floor);

    // Curved ergonomic Driver Desk Console framed cleanly above bottom HUD bar
    const mainDesk = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.44, 0.88), deskMat);
    mainDesk.position.set(0, -0.22, -0.84);
    mainDesk.rotation.x = 0.14;
    cab.add(mainDesk);

    const upperHood = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.1, 0.5), trimMat);
    upperHood.position.set(0, 0.03, -0.86);
    cab.add(upperHood);

    // 3D Live TCMS Screen (Center in front of driver)
    const screenMat = new THREE.MeshBasicMaterial({ map: this.cabDisplay.texture });
    const tcmsScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.27), screenMat);
    tcmsScreen.position.set(0, 0.09, -0.64);
    tcmsScreen.rotation.x = -0.24;
    cab.add(tcmsScreen);

    // Secondary Auxiliary Radio / CCTV Screen (Right of main TCMS)
    const auxScreenMat = new THREE.MeshStandardMaterial({
      color: 0x091a2e,
      emissive: 0x185c96,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    const auxScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.22), auxScreenMat);
    auxScreen.position.set(0.52, 0.07, -0.65);
    auxScreen.rotation.x = -0.24;
    auxScreen.rotation.y = -0.18;
    cab.add(auxScreen);

    // Left Quadrant: Animated 3D Master Power Lever (P0..P5)
    const leftPod = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.34), trimMat);
    leftPod.position.set(-0.5, -0.01, -0.66);
    cab.add(leftPod);

    const pPivot = new THREE.Group();
    pPivot.position.set(-0.5, 0.02, -0.66);
    const pShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.18, 10),
      new THREE.MeshStandardMaterial({ color: 0xcfd8e3, metalness: 0.8, roughness: 0.2 })
    );
    pShaft.position.y = 0.09;
    pPivot.add(pShaft);
    const pGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.12, 12),
      new THREE.MeshStandardMaterial({
        color: 0x18a370,
        emissive: 0x093d28,
        roughness: 0.35,
      })
    );
    pGrip.rotation.z = Math.PI / 2;
    pGrip.position.y = 0.18;
    pPivot.add(pGrip);
    cab.add(pPivot);
    this.powerLeverPivot = pPivot;

    // Right Quadrant: Animated 3D Service Brake Lever (B0..B5) + Red Emergency Plunger
    const rightPod = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.34), trimMat);
    rightPod.position.set(0.3, -0.01, -0.66);
    cab.add(rightPod);

    const bPivot = new THREE.Group();
    bPivot.position.set(0.3, 0.02, -0.66);
    const bShaft = pShaft.clone();
    bPivot.add(bShaft);
    const bGrip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.028, 0.12, 12),
      new THREE.MeshStandardMaterial({
        color: 0xe38b19,
        emissive: 0x4a2904,
        roughness: 0.35,
      })
    );
    bGrip.rotation.z = Math.PI / 2;
    bGrip.position.y = 0.18;
    bPivot.add(bGrip);
    cab.add(bPivot);
    this.brakeLeverPivot = bPivot;

    // Red Emergency Brake Mushroom Button
    const ebButton = new THREE.Mesh(
      new THREE.CylinderGeometry(0.044, 0.036, 0.048, 16),
      new THREE.MeshStandardMaterial({
        color: 0xd92030,
        emissive: 0x550810,
        roughness: 0.3,
      })
    );
    ebButton.position.set(-0.29, 0.03, -0.63);
    cab.add(ebButton);

    // Panoramic Forward Windshield A-Pillars, Wipers & Top Sun Visor Header
    for (const side of [-1, 1]) {
      const aPillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.28, 0.14), pillarMat);
      aPillar.position.set(side * 1.12, 0.44, -0.96);
      aPillar.rotation.x = 0.48;
      aPillar.rotation.z = side * 0.14;
      cab.add(aPillar);

      const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.58, 0.02), pillarMat);
      wiper.position.set(side * 0.36, 0.34, -1.04);
      wiper.rotation.x = 0.44;
      wiper.rotation.z = -0.15;
      cab.add(wiper);
    }

    const topHeader = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.16, 0.52), pillarMat);
    topHeader.position.set(0, 0.96, -0.68);
    topHeader.rotation.x = 0.2;
    cab.add(topHeader);

    // Driver Eye Camera Anchor (shows 3D dashboard + levers + panoramic forward track!)
    this.driverCameraAnchor.position.set(0, 0.42, 0.16);
    cab.add(this.driverCameraAnchor);

    this.driverCabGroup = cab;
    hullGroup.add(cab);
  }

  /**
   * Builds the authentic 3+2 ECRL Economy Cabin Interior inside Car 2 (Camera 3 – Passenger View),
   * matching Reference Images 2 & 4 (Turquoise/Blue Batik seats, white ECRL headrests, overhead LED ceiling, LCD sign).
   */
  private buildPassengerCabinInterior(
    car: THREE.Group,
    batikSeatTex: THREE.CanvasTexture,
    headrestTex: THREE.CanvasTexture
  ): void {
    const interior = new THREE.Group();

    const floorMat = new THREE.MeshStandardMaterial({ color: 0x3b424d, roughness: 0.8 });
    const aisleMat = new THREE.MeshStandardMaterial({ color: 0x263140, roughness: 0.75 });
    const wallPanelMat = new THREE.MeshStandardMaterial({
      color: 0xe9eef5,
      emissive: 0x222c38,
      emissiveIntensity: 0.35,
      roughness: 0.5,
    });
    const lugRackMat = new THREE.MeshStandardMaterial({
      color: 0xcbd4e0,
      roughness: 0.35,
      metalness: 0.25,
    });
    const ledStripMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff });

    // Cabin Floor & Central Aisle Carpet
    const floor = new THREE.Mesh(new THREE.BoxGeometry(2.94, 0.06, 19.4), floorMat);
    floor.position.set(0, 1.12, 0);
    interior.add(floor);

    const aisle = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 19.2), aisleMat);
    aisle.rotation.x = -Math.PI / 2;
    aisle.position.set(0.14, 1.155, 0);
    interior.add(aisle);

    // Lower interior dado wall panels below window sill (y: 1.12 .. 2.02)
    for (const side of [-1, 1]) {
      const lowerDado = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.9, 19.2), wallPanelMat);
      lowerDado.position.set(side * 1.48, 1.57, 0);
      interior.add(lowerDado);

      // Overhead luggage rack above windows (y ~ 3.22)
      const rack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.07, 18.6), lugRackMat);
      rack.position.set(side * 1.22, 3.22, 0);
      rack.rotation.z = side * -0.12;
      interior.add(rack);

      // Continuous recessed ceiling LED cove light strip
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 18.4), ledStripMat);
      led.position.set(side * 0.68, 3.64, 0);
      interior.add(led);
    }

    // Bright curved interior ceiling panel
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 19.2), wallPanelMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 3.68, 0);
    interior.add(ceiling);

    // Safety detail from Ref Image 4: Red Fire Extinguisher mounted on pillar
    const extTank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.34, 10),
      new THREE.MeshStandardMaterial({ color: 0xcc1d28, roughness: 0.35 })
    );
    extTank.position.set(1.42, 2.38, -3.15);
    interior.add(extTank);

    // Overhead LCD Passenger Information Display suspended at front vestibule bulkhead (z = -8.6)
    this.cabinInfoCanvas = document.createElement('canvas');
    this.cabinInfoCanvas.width = 512;
    this.cabinInfoCanvas.height = 128;
    this.cabinInfoTexture = new THREE.CanvasTexture(this.cabinInfoCanvas);
    this.cabinInfoTexture.colorSpace = THREE.SRGBColorSpace;
    this.updatePassengerLcd('Wakaf Bharu', 0);

    const lcdFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.28, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x161d26 })
    );
    lcdFrame.position.set(0.14, 3.38, -7.8);
    interior.add(lcdFrame);

    const lcdScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.84, 0.21),
      new THREE.MeshBasicMaterial({ map: this.cabinInfoTexture })
    );
    lcdScreen.position.set(0.14, 3.38, -7.76);
    interior.add(lcdScreen);

    // 3+2 Economy Class Batik Seating Rows (10 rows along z = -6.8 .. +6.8, pitch 1.48m)
    // Left side (-X): 3-seat cluster (-1.22, -0.78, -0.34)
    // Right side (+X): 2-seat cluster (+0.68, +1.15)
    const seatMat = new THREE.MeshStandardMaterial({
      map: batikSeatTex,
      roughness: 0.68,
    });
    const headrestMat = new THREE.MeshStandardMaterial({
      map: headrestTex,
      roughness: 0.55,
    });
    const charcoalMat = new THREE.MeshStandardMaterial({
      color: 0x272d36,
      roughness: 0.5,
      metalness: 0.25,
    });
    const legMat = new THREE.MeshStandardMaterial({
      color: 0x9aa6b5,
      roughness: 0.35,
      metalness: 0.65,
    });

    const seatXPositions = [-1.22, -0.78, -0.34, 0.68, 1.15];

    for (let row = 0; row < 10; row++) {
      const rz = -6.6 + row * 1.46;

      // Under-seat metallic pedestal supports
      const pedL = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.32, 0.16), legMat);
      pedL.position.set(-0.78, 1.31, rz + 0.05);
      interior.add(pedL);

      const pedR = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.32, 0.16), legMat);
      pedR.position.set(0.92, 1.31, rz + 0.05);
      interior.add(pedR);

      for (let col = 0; col < seatXPositions.length; col++) {
        const sx = seatXPositions[col];
        const seatGroup = new THREE.Group();
        seatGroup.position.set(sx, 1.48, rz);

        // Seat cushion
        const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.11, 0.44), seatMat);
        cushion.position.set(0, 0.04, -0.03);
        seatGroup.add(cushion);

        // Reclined ergonomic seatback (facing forward -Z)
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.68, 0.1), seatMat);
        back.position.set(0, 0.42, 0.16);
        back.rotation.x = 0.12;
        seatGroup.add(back);

        // White Cotton ECRL Headrest Cover on front (-Z) face of seatback
        const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.21, 0.115), headrestMat);
        headrest.position.set(0, 0.65, 0.185);
        headrest.rotation.x = 0.12;
        seatGroup.add(headrest);

        // Charcoal armrests
        const armL = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.34), charcoalMat);
        armL.position.set(-0.21, 0.21, 0.01);
        seatGroup.add(armL);

        if (col === 2 || col === 4) {
          const armR = armL.clone();
          armR.position.x = 0.21;
          seatGroup.add(armR);
        }

        interior.add(seatGroup);

        // Record local Car-2 seat coordinate for seated/boarding passengers
        this.interiorSeatAnchors.push(new THREE.Vector3(sx, 1.48, rz - 0.02));
      }
    }

    // Passenger Camera Anchor (centered cleanly along aisle looking across 3+2 batik seats & panoramic windows!)
    this.passengerCameraAnchor.position.set(0.14, 2.38, 3.35);
    interior.add(this.passengerCameraAnchor);

    car.add(interior);
  }

  public updatePassengerLcd(nextStation: string, speedKmh: number): void {
    if (!this.cabinInfoCanvas || !this.cabinInfoTexture) return;
    const rounded = Math.round(speedKmh);
    const sig = `${nextStation}|${rounded}`;
    if (sig === this.lastCabinInfoSig) return;
    this.lastCabinInfoSig = sig;

    const ctx = this.cabinInfoCanvas.getContext('2d')!;
    ctx.fillStyle = '#091628';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#29bae8';
    ctx.fillRect(0, 0, 512, 8);

    ctx.fillStyle = '#89d4ff';
    ctx.font = '700 22px sans-serif';
    ctx.fillText('NEXT STATION / STESEN SETERUSNYA', 20, 42);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px sans-serif';
    ctx.fillText(nextStation.toUpperCase(), 20, 92);

    ctx.fillStyle = '#3ef2a8';
    ctx.font = '800 34px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${rounded} km/h`, 492, 90);
    ctx.textAlign = 'left';

    this.cabinInfoTexture.needsUpdate = true;
  }

  /**
   * Synchronizes all 6 articulated EMU cars along the continuous `TrackSystem`,
   * rotates wheelsets, updates 3D cab levers & MFD screens, and animates sliding doors.
   *
   * `frontStopDistance` is the track coordinate `s` of the front cab stopping reference point.
   */
  public update(
    track: TrackSystem,
    frontStopDistance: number,
    speedKmh: number,
    limitKmh: number,
    power: PowerNotch,
    brake: BrakeNotch,
    eb: boolean,
    doorOpenRatio: number,
    doorStateLabel: string,
    nextStationName: string,
    distToStationMetres: number
  ): void {
    // Car 0 center sits halfL behind the nose cone stopping reference
    const car0CenterS = frontStopDistance - (this.carBodyLength * 0.5 + 3.2);
    const wheelAngle = -(frontStopDistance / 0.44);

    for (let i = 0; i < this.numCars; i++) {
      const carS = car0CenterS - i * this.carSpacing;
      const pose = track.getPose(carS);
      const car = this.carGroups[i];
      car.position.copy(pose.position);
      track.getOrientationQuaternion(pose, car.quaternion);
    }

    // Rotate bogie wheelsets proportionally to track distance travelled
    for (const wheel of this.wheels) {
      wheel.rotation.x = wheelAngle;
    }

    // Animate 3D plug doors (0 = closed, 1 = fully open)
    const plugPop = Math.min(1, doorOpenRatio * 4.5) * 0.048;
    const slideOffset = Math.max(0, (doorOpenRatio - 0.15) / 0.85) * 0.58;
    for (const d of this.doors) {
      const baseAbsX = 1.552;
      const signX = Math.sign(d.mesh.position.x) || 1;
      d.mesh.position.x = signX * (baseAbsX + plugPop);
      d.mesh.position.z = d.closedZ + d.slideDir * slideOffset;
    }

    // Animate 3D Driver Cab Levers
    if (this.powerLeverPivot) {
      const targetRot = -(power / 5) * 0.65;
      this.powerLeverPivot.rotation.x += (targetRot - this.powerLeverPivot.rotation.x) * 0.25;
    }
    if (this.brakeLeverPivot) {
      const bVal = eb ? 6.2 : brake;
      const targetRot = -(bVal / 6) * 0.72;
      this.brakeLeverPivot.rotation.x += (targetRot - this.brakeLeverPivot.rotation.x) * 0.25;
    }

    // Update live 3D MFD screen & Passenger Cabin overhead LCD
    this.cabDisplay.update(
      speedKmh,
      limitKmh,
      power,
      brake,
      eb,
      doorStateLabel,
      nextStationName,
      distToStationMetres
    );
    this.updatePassengerLcd(nextStationName, speedKmh);
  }
}
