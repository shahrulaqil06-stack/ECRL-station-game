import * as THREE from 'three';
import type { StationConfig } from '../config/routesConfig';
import type { EcrlTrainModel } from '../models/EcrlTrainModel';
import type { TrackSystem } from '../physics/TrackSystem';

export type DoorState = 'CLOSED' | 'OPENING' | 'OPEN' | 'CLOSING';
export type PassengerAnimState = 'IDLE' | 'WALKING' | 'BOARDING' | 'SITTING' | 'ALIGHTING';

export type StationSequencePhase =
  | 'EN_ROUTE'
  | 'ARRIVING_STOPPED'
  | 'DOORS_OPENING'
  | 'PASSENGERS_ALIGHTING'
  | 'PASSENGERS_BOARDING'
  | 'DOORS_CLOSING'
  | 'READY_TO_DEPART';

interface CharacterRig {
  root: THREE.Group;
  head: THREE.Object3D;
  torso: THREE.Object3D;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  state: PassengerAnimState;
  phaseOffset: number;
  walkSpeed: number;
}

interface PlatformActor {
  rig: CharacterRig;
  role: 'boarder' | 'alighter';
  stationId: string;
  doorTrackOffset: number; // Offset behind frontStopDistance where target coach door stops
  startLocalX: number; // Lateral platform position relative to track centerline (negative = left platform)
  startLocalZ: number;
  targetLocalX: number;
  targetLocalZ: number;
  progress: number; // 0..1
  delay: number;
  completed: boolean;
}

const OUTFIT_PALETTES = [
  { top: 0x1b6ca8, bottom: 0x1f2833, skin: 0xd9a17c, headCover: 0x16202a, hijab: false },
  { top: 0x26948b, bottom: 0x1d3b53, skin: 0xcf9672, headCover: 0xe8eef5, hijab: true },
  { top: 0x9c3d54, bottom: 0x2b2d42, skin: 0xdba784, headCover: 0xf2d5c4, hijab: true },
  { top: 0xe6eef6, bottom: 0x253242, skin: 0xc58c68, headCover: 0x1a1e24, hijab: false },
  { top: 0x3b6e4c, bottom: 0x232931, skin: 0xd49c78, headCover: 0x232020, hijab: false },
  { top: 0xd48c2a, bottom: 0x1f2835, skin: 0xc9906b, headCover: 0x203a60, hijab: true },
  { top: 0x3c4f76, bottom: 0x1c222b, skin: 0xdeb08e, headCover: 0x261f1b, hijab: false },
];

/**
 * Manages train door states (Closed / Opening / Open / Closing), safety interlocks,
 * seated 3D cabin passengers (Camera 3), and platform waiting/alighting/boarding 3D passengers.
 */
export class DoorAndPassengerSystem {
  public doorState: DoorState = 'CLOSED';
  /** Normalized door position: 0 = completely closed, 1 = completely open */
  public doorOpenRatio = 0;
  public sequencePhase: StationSequencePhase = 'EN_ROUTE';

  /** Total passengers currently onboard the 6-car EMU */
  public onboardPassengerCount = 42;
  /** Passengers boarded during current mission/session */
  public totalBoardedSession = 0;
  /** Passengers alighted during current mission/session */
  public totalAlightedSession = 0;

  private readonly scene: THREE.Scene;
  private readonly track: TrackSystem;
  private readonly train: EcrlTrainModel;

  private readonly platformGroup = new THREE.Group();
  private readonly seatedRigs: CharacterRig[] = [];
  private readonly platformWaitingByStation = new Map<string, CharacterRig[]>();
  private activeExchangeActors: PlatformActor[] = [];

  private activeStation: StationConfig | null = null;
  private phaseTimer = 0;
  private completedStations = new Set<string>();
  private elapsed = 0;

  // Callbacks for audio & HUD events
  public onDoorSound?: (opening: boolean) => void;
  public onSafetyPenalty?: (reason: string) => void;
  public onStationExchangeComplete?: (station: StationConfig, stopErrorMetres: number) => void;
  public onArrivalTriggered?: (station: StationConfig, stopErrorMetres: number) => void;

  private activeStopError = 0;

  constructor(scene: THREE.Scene, track: TrackSystem, train: EcrlTrainModel) {
    this.scene = scene;
    this.track = track;
    this.train = train;
    this.scene.add(this.platformGroup);

    this.populateSeatedCabinPassengers();
    this.populateAllStationWaitingPassengers();
  }

  public resetSession(startingStationId?: string): void {
    this.doorState = 'CLOSED';
    this.doorOpenRatio = 0;
    this.sequencePhase = 'EN_ROUTE';
    this.activeStation = null;
    this.phaseTimer = 0;
    this.totalBoardedSession = 0;
    this.totalAlightedSession = 0;
    this.onboardPassengerCount = 42;
    this.completedStations.clear();
    if (startingStationId) {
      // Starting station is departure point (already boarded)
      this.completedStations.add(startingStationId);
    }

    // Clear transient exchange actors & restore waiting platform passengers
    this.clearActiveExchangeActors();
    for (const [, rigs] of this.platformWaitingByStation) {
      for (const r of rigs) {
        r.root.visible = true;
        r.state = 'IDLE';
      }
    }
  }

  private clearActiveExchangeActors(): void {
    for (const actor of this.activeExchangeActors) {
      this.platformGroup.remove(actor.rig.root);
    }
    this.activeExchangeActors = [];
  }

  /**
   * Populates 10 lightweight 3D seated passengers inside Car 2 (visible in Camera 3 – Passenger View!).
   */
  private populateSeatedCabinPassengers(): void {
    const car2 = this.train.carGroups[1];
    if (!car2) return;

    // Pick 10 well-distributed seats across left 3-seat & right 2-seat rows in Car 2
    const chosenSeatIndices = [2, 4, 6, 9, 11, 13, 15, 18, 21, 24, 27, 33];
    chosenSeatIndices.forEach((seatIdx, idx) => {
      const anchor = this.train.interiorSeatAnchors[seatIdx];
      if (!anchor) return;
      const rig = this.createPassengerCharacter(idx);
      rig.state = 'SITTING';
      rig.root.position.set(anchor.x, anchor.y - 0.34, anchor.z - 0.04);
      // Passengers face forward (-Z in Car 2 local space)
      rig.root.rotation.y = Math.PI;
      this.applyRigAnimation(rig, 0);
      car2.add(rig.root);
      this.seatedRigs.push(rig);
    });
  }

  /**
   * Spawns 10–14 visible waiting 3D passengers on every configured station platform.
   */
  private populateAllStationWaitingPassengers(): void {
    for (const station of this.track.route.stations) {
      const count = Math.min(14, Math.max(8, station.waitingPassengers));
      const rigs: CharacterRig[] = [];
      const sideSign = station.platformSide === 'left' ? -1 : 1;

      for (let i = 0; i < count; i++) {
        const rig = this.createPassengerCharacter(i + station.trackDistance);
        rig.state = 'IDLE';

        // Distribute along Coach 1, Coach 2, and Coach 3 boarding zones behind yellow safety line
        const sAlongPlatform = station.trackDistance - 14 - (i / count) * 62;
        const pose = this.track.getPose(sAlongPlatform);
        const lateral = sideSign * (2.65 + (i % 3) * 0.85);

        rig.root.position
          .copy(pose.position)
          .addScaledVector(pose.right, lateral);
        rig.root.position.y = pose.position.y + 1.08;

        // Face toward the railway track!
        const trackLook = pose.position.clone();
        trackLook.y = rig.root.position.y;
        rig.root.lookAt(trackLook);

        this.platformGroup.add(rig.root);
        rigs.push(rig);
      }

      this.platformWaitingByStation.set(station.id, rigs);
    }
  }

  /**
   * Builds a lightweight, reusable articulated 3D passenger character (~260 triangles).
   */
  private createPassengerCharacter(seedIndex: number): CharacterRig {
    const palette = OUTFIT_PALETTES[Math.abs(Math.floor(seedIndex)) % OUTFIT_PALETTES.length];
    const root = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({ color: palette.skin, roughness: 0.72 });
    const topMat = new THREE.MeshStandardMaterial({ color: palette.top, roughness: 0.78 });
    const botMat = new THREE.MeshStandardMaterial({ color: palette.bottom, roughness: 0.82 });
    const coverMat = new THREE.MeshStandardMaterial({ color: palette.headCover, roughness: 0.7 });

    // Torso (local +Z faces character's forward direction so lookAt works naturally!)
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.21), topMat);
    torso.position.y = 1.1;
    torso.castShadow = true;
    root.add(torso);

    // Head
    const headGroup = new THREE.Group();
    headGroup.position.y = 1.5;
    const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 10), skinMat);
    headGroup.add(headSphere);

    if (palette.hijab) {
      const scarf = new THREE.Mesh(new THREE.SphereGeometry(0.126, 10, 10), coverMat);
      scarf.position.set(0, 0.01, -0.015);
      headGroup.add(scarf);
    } else {
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.122, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
        coverMat
      );
      hair.position.y = 0.015;
      headGroup.add(hair);
    }
    root.add(headGroup);

    // Arms pivoted at shoulders (y = 1.32)
    const armGeo = new THREE.BoxGeometry(0.1, 0.46, 0.1);
    armGeo.translate(0, -0.21, 0);

    const armL = new THREE.Group();
    armL.position.set(-0.24, 1.32, 0);
    armL.add(new THREE.Mesh(armGeo, topMat));
    root.add(armL);

    const armR = new THREE.Group();
    armR.position.set(0.24, 1.32, 0);
    armR.add(new THREE.Mesh(armGeo, topMat));
    root.add(armR);

    // Legs pivoted at hips (y = 0.84)
    const legGeo = new THREE.BoxGeometry(0.13, 0.82, 0.14);
    legGeo.translate(0, -0.41, 0);

    const legL = new THREE.Group();
    legL.position.set(-0.1, 0.84, 0);
    legL.add(new THREE.Mesh(legGeo, botMat));
    root.add(legL);

    const legR = new THREE.Group();
    legR.position.set(0.1, 0.84, 0);
    legR.add(new THREE.Mesh(legGeo, botMat));
    root.add(legR);

    return {
      root,
      head: headGroup,
      torso,
      armL,
      armR,
      legL,
      legR,
      state: 'IDLE',
      phaseOffset: (seedIndex * 1.73) % (Math.PI * 2),
      walkSpeed: 3.8,
    };
  }

  /**
   * Manual door button / `[D]` key handler with full railway safety interlocks.
   */
  public requestToggleDoors(
    speedMps: number,
    frontStopDistance: number
  ): { ok: boolean; message: string } {
    if (this.doorState === 'CLOSED' || this.doorState === 'CLOSING') {
      // Attempting to OPEN doors
      if (speedMps > 0.05) {
        this.onSafetyPenalty?.('Attempted to open train doors while moving');
        return {
          ok: false,
          message: 'SAFETY INTERLOCK: CANNOT OPEN DOORS WHILE TRAIN IS MOVING!',
        };
      }

      const nearest = this.track.getNearestStation(frontStopDistance);
      if (!nearest || Math.abs(nearest.signedError) > nearest.station.stoppingTolerance) {
        return {
          ok: false,
          message: 'DOOR INTERLOCK: TRAIN NOT POSITIONED AT A STATION PLATFORM.',
        };
      }

      this.beginStationExchange(nearest.station, nearest.signedError);
      return {
        ok: true,
        message: `OPENING DOORS AT ${nearest.station.name.toUpperCase()}...`,
      };
    } else {
      // Attempting to CLOSE doors manually
      if (
        this.sequencePhase === 'PASSENGERS_ALIGHTING' ||
        this.sequencePhase === 'PASSENGERS_BOARDING'
      ) {
        return {
          ok: false,
          message: 'PLEASE WAIT: PASSENGERS ARE CURRENTLY BOARDING & ALIGHTING.',
        };
      }
      this.startClosingDoors();
      return {
        ok: true,
        message: 'CLOSING DOORS...',
      };
    }
  }

  public areDoorsFullyClosed(): boolean {
    return this.doorState === 'CLOSED' && this.doorOpenRatio <= 0.001;
  }

  private beginStationExchange(station: StationConfig, signedStopError: number): void {
    if (this.doorState === 'OPEN' || this.doorState === 'OPENING') return;

    this.activeStation = station;
    this.activeStopError = signedStopError;
    this.doorState = 'OPENING';
    this.sequencePhase = 'DOORS_OPENING';
    this.phaseTimer = 0;
    this.onDoorSound?.(true);
    this.onArrivalTriggered?.(station, signedStopError);
  }

  private startClosingDoors(): void {
    if (this.doorState === 'CLOSED' || this.doorState === 'CLOSING') return;
    this.doorState = 'CLOSING';
    this.sequencePhase = 'DOORS_CLOSING';
    this.phaseTimer = 0;
    this.onDoorSound?.(false);
  }

  private spawnPassengerExchangeActors(station: StationConfig, frontStopDistance: number): void {
    this.clearActiveExchangeActors();
    const sideSign = station.platformSide === 'left' ? -1 : 1;

    // Hide static waiting passengers at this station so active animated boarders take over smoothly
    const staticWaiters = this.platformWaitingByStation.get(station.id) ?? [];
    for (const w of staticWaiters) {
      w.root.visible = false;
    }

    // Coach door offsets behind frontStopDistance (Car 1 rear door, Car 2 front & rear doors, Car 3 front door)
    const doorOffsets = [16.9, 28.5, 47.0, 52.2];

    // 1. Alighting passengers (4..6 visible characters stepping out of train doors onto platform!)
    const alightCount = Math.min(6, Math.max(3, Math.round(station.alightingPassengers * 0.6)));
    for (let i = 0; i < alightCount; i++) {
      const rig = this.createPassengerCharacter(i * 7 + 3);
      rig.state = 'ALIGHTING';
      const doorOff = doorOffsets[i % doorOffsets.length];
      const doorS = frontStopDistance - doorOff;

      this.platformGroup.add(rig.root);
      this.activeExchangeActors.push({
        rig,
        role: 'alighter',
        stationId: station.id,
        doorTrackOffset: doorS,
        startLocalX: sideSign * 1.32, // Just inside open train doorway
        startLocalZ: (i % 2 === 0 ? -0.22 : 0.22),
        targetLocalX: sideSign * (4.4 + (i % 3) * 0.8), // Walk across platform toward exit concourse
        targetLocalZ: -2.2 - i * 0.9,
        progress: 0,
        delay: i * 0.25,
        completed: false,
      });
    }

    // 2. Boarding passengers (8..10 visible characters walking from platform waiting area into open train doors!)
    const boardCount = Math.min(10, Math.max(6, station.waitingPassengers));
    for (let i = 0; i < boardCount; i++) {
      const rig = this.createPassengerCharacter(i * 11 + 19);
      rig.state = 'IDLE';
      const doorOff = doorOffsets[i % doorOffsets.length];
      const doorS = frontStopDistance - doorOff;

      this.platformGroup.add(rig.root);
      this.activeExchangeActors.push({
        rig,
        role: 'boarder',
        stationId: station.id,
        doorTrackOffset: doorS,
        startLocalX: sideSign * (2.8 + (i % 3) * 0.75),
        startLocalZ: 1.6 + (i % 4) * 0.85,
        targetLocalX: sideSign * 1.15, // Step right aboard through open plug doors!
        targetLocalZ: 0,
        progress: 0,
        delay: 0.2 + (i % 4) * 0.28,
        completed: false,
      });
    }

    // Position all exchange actors at their initial coordinates immediately
    this.updateExchangeActorPositions(0, 'PASSENGERS_ALIGHTING');
  }

  /**
   * Main per-frame update for Doors, Station Arrival Detection, and 3D Passenger Animations.
   */
  public update(dt: number, frontStopDistance: number, speedMps: number): void {
    this.elapsed += dt;
    this.phaseTimer += dt;

    // 1. Animate Seated Cabin Passengers (subtle natural breathing & looking out windows)
    for (const seated of this.seatedRigs) {
      this.applyRigAnimation(seated, this.elapsed);
    }

    // 2. Animate Idle Waiting Passengers at upcoming stations
    for (const [, waiters] of this.platformWaitingByStation) {
      for (const w of waiters) {
        if (w.root.visible) {
          this.applyRigAnimation(w, this.elapsed);
        }
      }
    }

    // 3. Automatic Station Stop Detection:
    // Notice we NEVER automatically brake or stop the train—the player must control braking to 0 km/h!
    // Once the player brings the train to a complete stop (`speedMps === 0`) inside an unvisited station zone,
    // initiate the 8-step station door & passenger boarding sequence after a 0.75s settle pause!
    if (this.sequencePhase === 'EN_ROUTE' && speedMps === 0 && this.doorState === 'CLOSED') {
      const nearest = this.track.getNearestStation(frontStopDistance);
      if (
        nearest &&
        Math.abs(nearest.signedError) <= nearest.station.stoppingTolerance &&
        !this.completedStations.has(nearest.station.id)
      ) {
        this.sequencePhase = 'ARRIVING_STOPPED';
        this.activeStation = nearest.station;
        this.activeStopError = nearest.signedError;
        this.phaseTimer = 0;
      }
    }

    if (this.sequencePhase === 'ARRIVING_STOPPED') {
      if (speedMps > 0.05) {
        // Train started moving before doors opened
        this.sequencePhase = 'EN_ROUTE';
      } else if (this.phaseTimer >= 0.65 && this.activeStation) {
        this.beginStationExchange(this.activeStation, this.activeStopError);
      }
    }

    // 4. Door Opening / Passenger Alighting / Boarding / Door Closing State Machine
    const doorTransitionDuration = 1.45;

    if (this.doorState === 'OPENING') {
      this.doorOpenRatio = Math.min(1, this.doorOpenRatio + dt / doorTransitionDuration);
      if (this.doorOpenRatio >= 1) {
        this.doorOpenRatio = 1;
        this.doorState = 'OPEN';
        this.sequencePhase = 'PASSENGERS_ALIGHTING';
        this.phaseTimer = 0;
        if (this.activeStation) {
          this.spawnPassengerExchangeActors(this.activeStation, frontStopDistance);
        }
      }
    } else if (this.doorState === 'OPEN') {
      if (this.sequencePhase === 'PASSENGERS_ALIGHTING') {
        const allAlighted = this.updateExchangeActorPositions(dt, 'PASSENGERS_ALIGHTING');
        if (allAlighted || this.phaseTimer > 3.2) {
          if (this.activeStation) {
            const exited = this.activeStation.alightingPassengers;
            this.onboardPassengerCount = Math.max(8, this.onboardPassengerCount - exited);
            this.totalAlightedSession += exited;
          }
          this.sequencePhase = 'PASSENGERS_BOARDING';
          this.phaseTimer = 0;
        }
      } else if (this.sequencePhase === 'PASSENGERS_BOARDING') {
        const allBoarded = this.updateExchangeActorPositions(dt, 'PASSENGERS_BOARDING');
        if (allBoarded || this.phaseTimer > 4.0) {
          if (this.activeStation) {
            const entered = this.activeStation.waitingPassengers;
            this.onboardPassengerCount += entered;
            this.totalBoardedSession += entered;
          }
          this.startClosingDoors();
        }
      }
    } else if (this.doorState === 'CLOSING') {
      // Keep alighted passengers walking casually on platform while doors slide shut
      this.updateExchangeActorPositions(dt, 'DOORS_CLOSING');
      this.doorOpenRatio = Math.max(0, this.doorOpenRatio - dt / doorTransitionDuration);
      if (this.doorOpenRatio <= 0) {
        this.doorOpenRatio = 0;
        this.doorState = 'CLOSED';
        this.sequencePhase = 'READY_TO_DEPART';
        this.phaseTimer = 0;

        if (this.activeStation) {
          this.completedStations.add(this.activeStation.id);
          const finishedSt = this.activeStation;
          const err = this.activeStopError;
          this.onStationExchangeComplete?.(finishedSt, err);
        }
      }
    } else if (this.sequencePhase === 'READY_TO_DEPART') {
      // Once train departs (> 3 km/h) or moves > 25m past station, return phase to EN_ROUTE
      if (
        speedMps > 0.8 ||
        (this.activeStation &&
          Math.abs(frontStopDistance - this.activeStation.trackDistance) >
            this.activeStation.stoppingTolerance + 12)
      ) {
        this.sequencePhase = 'EN_ROUTE';
        this.clearActiveExchangeActors();
      }
    }
  }

  private updateExchangeActorPositions(dt: number, currentPhase: StationSequencePhase): boolean {
    let relevantRemaining = 0;

    for (const actor of this.activeExchangeActors) {
      const isAlighter = actor.role === 'alighter';
      const shouldMove =
        (isAlighter &&
          (currentPhase === 'PASSENGERS_ALIGHTING' ||
            currentPhase === 'PASSENGERS_BOARDING' ||
            currentPhase === 'DOORS_CLOSING')) ||
        (!isAlighter && currentPhase === 'PASSENGERS_BOARDING');

      if (shouldMove && !actor.completed) {
        if (actor.delay > 0) {
          actor.delay -= dt;
          actor.rig.state = 'IDLE';
        } else {
          actor.progress = Math.min(1, actor.progress + dt * (isAlighter ? 0.55 : 0.48));
          actor.rig.state = isAlighter
            ? 'ALIGHTING'
            : actor.progress > 0.72
              ? 'BOARDING'
              : 'WALKING';

          if (actor.progress >= 1) {
            actor.completed = true;
            if (!isAlighter) {
              // Passenger stepped inside coach vestibule -> hide exterior actor cleanly
              actor.rig.root.visible = false;
            } else {
              actor.rig.state = 'IDLE';
            }
          }
        }
      }

      if (
        (isAlighter && currentPhase === 'PASSENGERS_ALIGHTING' && !actor.completed) ||
        (!isAlighter && currentPhase === 'PASSENGERS_BOARDING' && !actor.completed)
      ) {
        relevantRemaining++;
      }

      // Compute 3D world coordinates relative to track pose at `actor.doorTrackOffset`
      const pose = this.track.getPose(actor.doorTrackOffset);
      const t = actor.progress;
      const lx = actor.startLocalX + (actor.targetLocalX - actor.startLocalX) * t;
      const lz = actor.startLocalZ + (actor.targetLocalZ - actor.startLocalZ) * t;

      const worldPos = pose.position
        .clone()
        .addScaledVector(pose.right, lx)
        .addScaledVector(pose.tangent, -lz);
      worldPos.y = pose.position.y + 1.08;
      actor.rig.root.position.copy(worldPos);

      // Face direction of movement
      const targetWorld = pose.position
        .clone()
        .addScaledVector(pose.right, actor.targetLocalX)
        .addScaledVector(pose.tangent, -actor.targetLocalZ);
      targetWorld.y = worldPos.y;
      if (targetWorld.distanceToSquared(worldPos) > 0.001) {
        actor.rig.root.lookAt(targetWorld);
      }

      this.applyRigAnimation(actor.rig, this.elapsed);
    }

    return relevantRemaining === 0;
  }

  /**
   * Procedural limb animation clip evaluator for all 5 passenger states:
   * IDLE, WALKING, BOARDING, SITTING, ALIGHTING.
   */
  private applyRigAnimation(rig: CharacterRig, time: number): void {
    const t = time * rig.walkSpeed + rig.phaseOffset;

    switch (rig.state) {
      case 'IDLE': {
        rig.legL.rotation.x = 0;
        rig.legR.rotation.x = 0;
        rig.armL.rotation.x = Math.sin(time * 1.4 + rig.phaseOffset) * 0.05;
        rig.armR.rotation.x = -Math.sin(time * 1.4 + rig.phaseOffset) * 0.05;
        rig.head.rotation.y = Math.sin(time * 0.9 + rig.phaseOffset) * 0.22;
        rig.torso.position.y = 1.1 + Math.sin(time * 2.2 + rig.phaseOffset) * 0.008;
        break;
      }
      case 'WALKING':
      case 'ALIGHTING': {
        const swing = Math.sin(t * 2.1) * 0.52;
        rig.legL.rotation.x = swing;
        rig.legR.rotation.x = -swing;
        rig.armL.rotation.x = -swing * 0.72;
        rig.armR.rotation.x = swing * 0.72;
        rig.head.rotation.y = 0;
        rig.torso.position.y = 1.1 + Math.abs(Math.cos(t * 2.1)) * 0.025;
        break;
      }
      case 'BOARDING': {
        // Stepping aboard into coach vestibule with slight upward step motion
        const swing = Math.sin(t * 2.4) * 0.62;
        rig.legL.rotation.x = swing;
        rig.legR.rotation.x = -swing;
        rig.armL.rotation.x = -0.35;
        rig.armR.rotation.x = swing * 0.5;
        rig.torso.position.y = 1.13;
        break;
      }
      case 'SITTING': {
        // Seated comfortably in 3+2 ECRL batik passenger seats
        rig.legL.rotation.x = -Math.PI * 0.44;
        rig.legR.rotation.x = -Math.PI * 0.44;
        rig.armL.rotation.x = -0.38;
        rig.armR.rotation.x = -0.38;
        rig.head.rotation.y = Math.sin(time * 0.65 + rig.phaseOffset) * 0.28;
        rig.torso.position.y = 1.08;
        break;
      }
    }
  }
}
