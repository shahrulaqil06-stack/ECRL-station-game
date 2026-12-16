import * as THREE from 'three';
import type { StationConfig, TrackZoneConfig } from '../config/routesConfig';
import { drawEcrlHibiscusEmblem } from '../models/EcrlTextures';
import type { TrackSystem } from '../physics/TrackSystem';

interface SceneryChunk {
  index: number;
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
}

export type WeatherMode = 'sunny' | 'mist' | 'rain';
export type GraphicsQuality = 'low' | 'medium' | 'high';

/**
 * Streams continuous 3D railway infrastructure (rails, concrete sleepers, ballast, concrete viaducts
 * with silver railings, catenary portals, tropical rainforest, oil palms, hills) and builds fixed landmarks
 * (ECRL Stations with stopping markers, River Truss Bridges, Concrete Tunnels, Kampung Villages, Road Crossings).
 */
export class EnvironmentBuilder {
  public readonly root = new THREE.Group();
  private readonly chunkContainer = new THREE.Group();
  private readonly landmarkContainer = new THREE.Group();

  private readonly track: TrackSystem;
  private readonly chunkSize = 400;
  private readonly activeChunks = new Map<number, SceneryChunk>();

  // Shared materials for maximum GPU performance
  private readonly railSteelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa5b4,
    roughness: 0.28,
    metalness: 0.85,
  });
  private readonly sleeperMat = new THREE.MeshStandardMaterial({
    color: 0x7a8088,
    roughness: 0.85,
  });
  private readonly ballastMat: THREE.MeshStandardMaterial;
  private readonly concreteMat = new THREE.MeshStandardMaterial({
    color: 0xb9c0c8,
    roughness: 0.78,
  });
  private readonly darkConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x5c646e,
    roughness: 0.88,
  });
  private readonly railingSilverMat = new THREE.MeshStandardMaterial({
    color: 0xd5dde6,
    roughness: 0.35,
    metalness: 0.72,
  });
  private readonly catenaryMastMat = new THREE.MeshStandardMaterial({
    color: 0x8d97a4,
    roughness: 0.45,
    metalness: 0.55,
  });
  private readonly wireMat = new THREE.LineBasicMaterial({ color: 0x262d36 });
  private readonly groundGrassMat = new THREE.MeshStandardMaterial({
    color: 0x35682d,
    roughness: 0.95,
  });
  private readonly hillFoliageMat = new THREE.MeshStandardMaterial({
    color: 0x245328,
    roughness: 0.92,
  });
  private readonly trunkMat = new THREE.MeshStandardMaterial({
    color: 0x57412d,
    roughness: 0.9,
  });
  private readonly canopyMat = new THREE.MeshStandardMaterial({
    color: 0x2a6a2e,
    roughness: 0.85,
  });
  private readonly palmFrondMat = new THREE.MeshStandardMaterial({
    color: 0x3b7d2b,
    roughness: 0.8,
  });

  // Shared prototype geometries for InstancedMeshes
  private readonly sleeperGeo = new THREE.BoxGeometry(2.55, 0.16, 0.26);
  private readonly pierGeo = new THREE.CylinderGeometry(0.88, 1.05, 1, 12);
  private readonly mastPostGeo = new THREE.BoxGeometry(0.22, 6.4, 0.22);
  private readonly mastBeamGeo = new THREE.BoxGeometry(7.2, 0.22, 0.22);
  private readonly trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3.8, 7);
  private readonly canopyGeo = new THREE.DodecahedronGeometry(2.35, 1);
  private readonly palmCrownGeo = new THREE.ConeGeometry(2.6, 1.9, 7);

  // Lighting & Weather
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private rainPoints: THREE.Points | null = null;
  private weather: WeatherMode = 'sunny';
  private quality: GraphicsQuality = 'high';
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene, track: TrackSystem, quality: GraphicsQuality = 'high') {
    this.scene = scene;
    this.track = track;
    this.quality = quality;
    this.ballastMat = new THREE.MeshStandardMaterial({
      map: this.createBallastTexture(),
      roughness: 0.92,
    });

    this.root.add(this.chunkContainer);
    this.root.add(this.landmarkContainer);
    this.scene.add(this.root);

    // Tropical Malaysian Sky & Sunlight
    this.hemiLight = new THREE.HemisphereLight(0xcbe8ff, 0x3a5f32, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff6e5, 1.85);
    this.sunLight.position.set(85, 140, 60);
    this.sunLight.castShadow = quality !== 'low';
    this.sunLight.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 95;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.setWeather('sunny');
    this.buildAllFixedLandmarks();
    this.update(300);
  }

  private createBallastTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#676c73';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 700; i++) {
      const x = Math.random() * 128;
      const y = Math.random() * 128;
      const shade = 75 + Math.floor(Math.random() * 65);
      ctx.fillStyle = `rgb(${shade},${shade - 2},${shade - 5})`;
      ctx.fillRect(x, y, 2.5, 2.5);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 30);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public setGraphicsQuality(q: GraphicsQuality): void {
    this.quality = q;
    this.sunLight.castShadow = q !== 'low';
    // Rebuild active chunks with new foliage density
    for (const key of Array.from(this.activeChunks.keys())) {
      this.removeChunk(key);
    }
  }

  public setWeather(mode: WeatherMode): void {
    this.weather = mode;
    if (mode === 'sunny') {
      this.scene.background = new THREE.Color(0x7cc2f5);
      this.scene.fog = new THREE.FogExp2(0xa9d7f6, 0.00048);
      this.hemiLight.intensity = 1.08;
      this.sunLight.intensity = 1.9;
      this.sunLight.color.setHex(0xfff5e0);
    } else if (mode === 'mist') {
      this.scene.background = new THREE.Color(0xc5d8e6);
      this.scene.fog = new THREE.FogExp2(0xc9dbe8, 0.00145);
      this.hemiLight.intensity = 1.15;
      this.sunLight.intensity = 1.05;
      this.sunLight.color.setHex(0xe8f2fa);
    } else {
      // Monsoon rain
      this.scene.background = new THREE.Color(0x5b6f82);
      this.scene.fog = new THREE.FogExp2(0x667b8f, 0.00125);
      this.hemiLight.intensity = 0.85;
      this.sunLight.intensity = 0.72;
      this.sunLight.color.setHex(0xc8daea);
    }

    if (mode === 'rain' && !this.rainPoints) {
      this.createRainSystem();
    }
    if (this.rainPoints) {
      this.rainPoints.visible = mode === 'rain';
    }
  }

  private createRainSystem(): void {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 140;
      positions[i * 3 + 1] = Math.random() * 45;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 160;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xcce6ff,
      size: 0.22,
      transparent: true,
      opacity: 0.55,
    });
    this.rainPoints = new THREE.Points(geo, mat);
    this.root.add(this.rainPoints);
  }

  /**
   * Builds all configured ECRL stations, river truss bridges, mountain tunnels, and village landmarks.
   */
  private buildAllFixedLandmarks(): void {
    for (const station of this.track.route.stations) {
      this.buildStation(station);
    }
    for (const zone of this.track.route.zones) {
      if (zone.type === 'bridge') {
        this.buildRiverBridge(zone);
      } else if (zone.type === 'tunnel') {
        this.buildTunnel(zone);
      }
      if (zone.hasVillage) {
        this.buildMalayKampungVillage(zone);
      }
      if (zone.hasRoadCrossing) {
        this.buildLevelRoadCrossing((zone.startDistance + zone.endDistance) * 0.5);
      }
    }
  }

  /**
   * Builds a contemporary elevated/at-grade Malaysian ECRL Station aligned strictly to `TrackSystem.getPose(s)`.
   */
  private buildStation(station: StationConfig): void {
    const stGroup = new THREE.Group();
    stGroup.name = `station-${station.id}`;

    // Front cab stops at `station.trackDistance`, and the 6-car train (~145m) trails behind it (`trackDistance - 150 .. trackDistance + 15`)
    const startS = station.trackDistance - station.platformLength + 18;
    const endS = station.trackDistance + 18;
    const segments = 16;
    const segLen = (endS - startS) / segments;
    const sideSign = station.platformSide === 'left' ? -1 : 1;
    const platWidth = 6.4;
    const platLateralCenter = sideSign * (1.68 + platWidth * 0.5); // Edge sits cleanly at 1.68m from track centerline!

    const platTopMat = new THREE.MeshStandardMaterial({ color: 0xd3dae3, roughness: 0.72 });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xf4c414 });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xf2f6fb,
      roughness: 0.35,
      metalness: 0.2,
      side: THREE.DoubleSide,
    });
    const canopyTrimMat = new THREE.MeshStandardMaterial({
      color: 0x124584,
      roughness: 0.35,
    });
    const columnMat = new THREE.MeshStandardMaterial({
      color: 0x303b4a,
      roughness: 0.45,
      metalness: 0.5,
    });

    const signTex = this.createStationSignTexture(station.name, station.code);
    const signMat = new THREE.MeshBasicMaterial({ map: signTex });

    for (let i = 0; i < segments; i++) {
      const sMid = startS + (i + 0.5) * segLen;
      const pose = this.track.getPose(sMid);
      const quat = this.track.getOrientationQuaternion(pose);

      const segGroup = new THREE.Group();
      segGroup.position.copy(pose.position);
      segGroup.quaternion.copy(quat);

      // Concrete Platform Deck (top surface at +1.08m above rail level -> flush with coach floor!)
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(platWidth, 1.15, segLen + 0.18),
        platTopMat
      );
      slab.position.set(platLateralCenter, 0.5, 0);
      slab.receiveShadow = true;
      segGroup.add(slab);

      // Platform foundation columns down to ground/viaduct
      if (i % 2 === 0) {
        const subCol = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 9.2, 10), this.concreteMat);
        subCol.position.set(platLateralCenter, -4.6, 0);
        segGroup.add(subCol);
      }

      // High-contrast Yellow Tactile Safety Strip along platform edge
      const tactile = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.02, segLen + 0.18),
        yellowLineMat
      );
      tactile.position.set(sideSign * 1.98, 1.085, 0);
      segGroup.add(tactile);

      // Sleek Malaysian Wave-Curved Station Canopy Roof
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(platWidth + 2.4, 0.16, segLen + 0.22),
        canopyMat
      );
      roof.position.set(platLateralCenter + sideSign * -0.4, 5.15, 0);
      roof.rotation.z = sideSign * -0.08;
      roof.castShadow = true;
      segGroup.add(roof);

      // ECRL Royal Blue fascia stripe along canopy edge
      const fascia = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.34, segLen + 0.22),
        canopyTrimMat
      );
      fascia.position.set(sideSign * 1.25, 5.05, 0);
      segGroup.add(fascia);

      // Structural architectural Y-columns, benches & station nameboards every 2 segments
      if (i % 2 === 1) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 4.1, 10), columnMat);
        pillar.position.set(platLateralCenter + sideSign * 0.7, 3.1, 0);
        segGroup.add(pillar);

        // Suspended Illuminated Station Nameboard
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 3.1), signMat);
        board.position.set(platLateralCenter - sideSign * 1.15, 4.05, 0);
        segGroup.add(board);

        // Passenger waiting bench
        const bench = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.42, 2.2), canopyTrimMat);
        bench.position.set(platLateralCenter + sideSign * 0.7, 1.28, 1.8);
        segGroup.add(bench);
      }

      // Rear glass architectural windbreak wall (lightweight StandardMaterial)
      const glassBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 2.35, segLen + 0.1),
        this.railingSilverMat
      );
      glassBack.position.set(platLateralCenter + sideSign * (platWidth * 0.5 - 0.15), 2.25, 0);
      segGroup.add(glassBack);

      stGroup.add(segGroup);
    }

    // High-Visibility Driver Stopping Target Marker ("6-CAR STOP / BERHENTI") right at `station.trackDistance`!
    const stopPose = this.track.getPose(station.trackDistance);
    const stopQuat = this.track.getOrientationQuaternion(stopPose);
    const stopGroup = new THREE.Group();
    stopGroup.position.copy(stopPose.position);
    stopGroup.quaternion.copy(stopQuat);

    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.7, 8), columnMat);
    post.position.set(sideSign * 2.25, 2.1, 0);
    stopGroup.add(post);

    const markerTex = this.createStopMarkerTexture(station.name);
    const markerSign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.25, 0.85),
      new THREE.MeshBasicMaterial({ map: markerTex, side: THREE.DoubleSide })
    );
    markerSign.position.set(sideSign * 2.25, 3.15, 0);
    stopGroup.add(markerSign);

    // Glowing Cyan Alignment Line across platform edge at exact 0.0m stopping point
    const alignBeam = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.05, 0.22),
      new THREE.MeshBasicMaterial({ color: 0x26e6ff })
    );
    alignBeam.position.set(sideSign * 2.9, 1.1, 0);
    stopGroup.add(alignBeam);

    // Trackside Distance Countdown Boards before station (500m, 200m, 100m)
    for (const distBefore of [500, 200, 100]) {
      const bPose = this.track.getPose(station.trackDistance - distBefore);
      const bQuat = this.track.getOrientationQuaternion(bPose);
      const bGroup = new THREE.Group();
      bGroup.position.copy(bPose.position);
      bGroup.quaternion.copy(bQuat);

      const bPost = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), columnMat);
      bPost.position.set(-2.65, 1.1, 0);
      bGroup.add(bPost);

      const bBoard = new THREE.Mesh(
        new THREE.PlaneGeometry(1.05, 0.56),
        new THREE.MeshBasicMaterial({
          map: this.createCountdownBoardTexture(`${distBefore}m`),
          side: THREE.DoubleSide,
        })
      );
      bBoard.position.set(-2.65, 2.15, 0);
      bGroup.add(bBoard);
      stGroup.add(bGroup);
    }

    stGroup.add(stopGroup);
    this.landmarkContainer.add(stGroup);
  }

  private createStationSignTexture(name: string, code: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = '#0c274e';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#29bae8';
    ctx.fillRect(0, 114, 512, 14);

    drawEcrlHibiscusEmblem(ctx, 48, 60, 26, '#ffffff', '#29bae8');

    ctx.fillStyle = '#7bd6ff';
    ctx.font = '700 18px sans-serif';
    ctx.fillText(`STESEN ECRL • ${code}`, 92, 42);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px sans-serif';
    ctx.fillText(name.toUpperCase(), 92, 88);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createStopMarkerTexture(stationName: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 192;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = '#0a1f3d';
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = '#27e1ff';
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, 244, 180);

    ctx.fillStyle = '#ffcf26';
    ctx.font = '900 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('STOP', 128, 66);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px sans-serif';
    ctx.fillText('6-CAR EMU', 128, 108);

    ctx.fillStyle = '#4be3ff';
    ctx.font = '700 19px sans-serif';
    ctx.fillText(stationName.toUpperCase(), 128, 152);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createCountdownBoardTexture(label: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f7c616';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#141a22';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = '#11161d';
    ctx.font = '900 58px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, 128, 84);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildRiverBridge(zone: TrackZoneConfig): void {
    const group = new THREE.Group();
    const midS = (zone.startDistance + zone.endDistance) * 0.5;
    const len = zone.endDistance - zone.startDistance;
    const midPose = this.track.getPose(midS);
    const midQuat = this.track.getOrientationQuaternion(midPose);

    // Wide tropical river water plane below bridge
    const waterGroup = new THREE.Group();
    waterGroup.position.set(midPose.position.x, 0.35, midPose.position.z);
    waterGroup.quaternion.copy(midQuat);
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(520, len + 80),
      new THREE.MeshStandardMaterial({
        color: 0x1c6e7d,
        roughness: 0.18,
        metalness: 0.35,
      })
    );
    water.rotation.x = -Math.PI / 2;
    waterGroup.add(water);
    group.add(waterGroup);

    // Steel Overhead Truss Bridge Spans along the curve
    const trussMat = new THREE.MeshStandardMaterial({
      color: 0x2c4d75,
      roughness: 0.45,
      metalness: 0.65,
    });
    const bays = Math.floor(len / 30);
    const bayLen = len / bays;

    for (let i = 0; i < bays; i++) {
      const s = zone.startDistance + (i + 0.5) * bayLen;
      const pose = this.track.getPose(s);
      const quat = this.track.getOrientationQuaternion(pose);

      const bay = new THREE.Group();
      bay.position.copy(pose.position);
      bay.quaternion.copy(quat);

      // Left & right steel truss chords & diagonals
      for (const side of [-1, 1]) {
        const x = side * 3.95;
        const topChord = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.42, bayLen + 0.3), trussMat);
        topChord.position.set(x, 6.6, 0);
        bay.add(topChord);

        const botChord = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, bayLen + 0.3), trussMat);
        botChord.position.set(x, -0.35, 0);
        bay.add(botChord);

        const vertPost = new THREE.Mesh(new THREE.BoxGeometry(0.32, 7.0, 0.34), trussMat);
        vertPost.position.set(x, 3.15, -bayLen * 0.5);
        bay.add(vertPost);

        const diag = new THREE.Mesh(new THREE.BoxGeometry(0.24, 9.6, 0.26), trussMat);
        diag.position.set(x, 3.15, 0);
        diag.rotation.x = i % 2 === 0 ? 0.78 : -0.78;
        bay.add(diag);
      }

      // Top cross portal bracing (above catenary height 6.6m)
      const topCross = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.34, 0.38), trussMat);
      topCross.position.set(0, 6.65, -bayLen * 0.5);
      bay.add(topCross);

      // Deep river pier every 3 bays
      if (i % 3 === 0) {
        const riverPier = new THREE.Mesh(
          new THREE.BoxGeometry(6.8, 12, 2.4),
          this.concreteMat
        );
        riverPier.position.set(0, -6.5, -bayLen * 0.5);
        bay.add(riverPier);
      }

      group.add(bay);
    }

    this.landmarkContainer.add(group);
  }

  private buildTunnel(zone: TrackZoneConfig): void {
    const group = new THREE.Group();
    const len = zone.endDistance - zone.startDistance;
    const rings = Math.ceil(len / 20);
    const ringLen = len / rings;

    // Arched concrete horseshoe tunnel bore profile
    const outerArch = new THREE.Shape();
    outerArch.moveTo(-6.5, -0.8);
    outerArch.lineTo(-6.5, 5.2);
    outerArch.absarc(0, 5.2, 6.5, Math.PI, 0, true);
    outerArch.lineTo(6.5, -0.8);

    const innerHole = new THREE.Path();
    innerHole.moveTo(-4.7, -0.8);
    innerHole.lineTo(-4.7, 4.4);
    innerHole.absarc(0, 4.4, 4.7, Math.PI, 0, true);
    innerHole.lineTo(4.7, -0.8);
    outerArch.holes.push(innerHole);

    const boreGeo = new THREE.ExtrudeGeometry(outerArch, {
      depth: ringLen + 0.45,
      bevelEnabled: false,
      curveSegments: 16,
    });
    boreGeo.translate(0, 0, -(ringLen + 0.45) * 0.5);

    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });

    for (let i = 0; i < rings; i++) {
      const s = zone.startDistance + (i + 0.5) * ringLen;
      const pose = this.track.getPose(s);
      const quat = this.track.getOrientationQuaternion(pose);

      const seg = new THREE.Group();
      seg.position.copy(pose.position);
      seg.quaternion.copy(quat);

      const archMesh = new THREE.Mesh(boreGeo, this.darkConcreteMat);
      seg.add(archMesh);

      // Tunnel safety wall lamps
      for (const side of [-1, 1]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 1.2), lampMat);
        lamp.position.set(side * 4.55, 3.3, 0);
        seg.add(lamp);
      }

      // Lush tropical mountain mass over the tunnel exterior
      if (i % 2 === 0) {
        const hill = new THREE.Mesh(
          new THREE.ConeGeometry(46 + (i % 3) * 12, 38 + (i % 4) * 8, 9),
          this.hillFoliageMat
        );
        hill.position.set((i % 2 === 0 ? -1 : 1) * 6, 22, 0);
        seg.add(hill);
      }

      group.add(seg);
    }

    // Tunnel Portal Headwalls at Entry & Exit
    for (const portalS of [zone.startDistance, zone.endDistance]) {
      const pose = this.track.getPose(portalS);
      const quat = this.track.getOrientationQuaternion(pose);
      const portal = new THREE.Group();
      portal.position.copy(pose.position);
      portal.quaternion.copy(quat);

      const headBeam = new THREE.Mesh(new THREE.BoxGeometry(15.5, 2.6, 1.8), this.concreteMat);
      headBeam.position.set(0, 9.8, 0);
      portal.add(headBeam);

      for (const side of [-1, 1]) {
        const wingWall = new THREE.Mesh(new THREE.BoxGeometry(3.5, 11.5, 1.8), this.concreteMat);
        wingWall.position.set(side * 6.4, 4.8, 0);
        portal.add(wingWall);
      }
      group.add(portal);
    }

    this.landmarkContainer.add(group);
  }

  private buildMalayKampungVillage(zone: TrackZoneConfig): void {
    const group = new THREE.Group();
    const wallColors = [0xd8b384, 0xc79c6d, 0xe2d5c1, 0x9ec4a8];
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x8c3b2b, roughness: 0.78 });
    const stiltMat = new THREE.MeshStandardMaterial({ color: 0x4d3826, roughness: 0.9 });

    const count = 14;
    const span = zone.endDistance - zone.startDistance - 240;
    for (let i = 0; i < count; i++) {
      const s = zone.startDistance + 120 + (i / count) * span;
      const pose = this.track.getPose(s);
      const side = i % 2 === 0 ? -1 : 1;
      const offset = 24 + (i % 4) * 11;

      const house = new THREE.Group();
      const basePos = pose.position.clone().addScaledVector(pose.right, side * offset);
      basePos.y = 0; // Valley ground datum
      house.position.copy(basePos);
      house.rotation.y = (i * 1.3) % Math.PI;

      // Traditional timber stilts
      for (const sx of [-2.1, 2.1]) {
        for (const sz of [-1.6, 1.6]) {
          const stilt = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.5, 0.22), stiltMat);
          stilt.position.set(sx, 0.75, sz);
          house.add(stilt);
        }
      }

      // Timber house body
      const bodyMat = new THREE.MeshStandardMaterial({
        color: wallColors[i % wallColors.length],
        roughness: 0.82,
      });
      const body = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.5, 4.1), bodyMat);
      body.position.y = 2.75;
      body.castShadow = true;
      house.add(body);

      // Pitched kampung roof
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2.1, 4), roofMat);
      roof.position.y = 5.0;
      roof.rotation.y = Math.PI / 4;
      house.add(roof);

      group.add(house);
    }

    this.landmarkContainer.add(group);
  }

  private buildLevelRoadCrossing(s: number): void {
    const pose = this.track.getPose(s);
    const quat = this.track.getOrientationQuaternion(pose);
    const group = new THREE.Group();
    group.position.copy(pose.position);
    group.quaternion.copy(quat);

    // Asphalt rural road crossing perpendicular across embankment
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.88 });
    const road = new THREE.Mesh(new THREE.BoxGeometry(110, 0.14, 7.2), roadMat);
    road.position.set(0, -0.04, 0);
    group.add(road);

    // Red-and-white safety boom barriers lowered cleanly across road
    const boomRedMat = new THREE.MeshStandardMaterial({ color: 0xd6242f });
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf2 });
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 2.5, 8), postMat);
      post.position.set(side * 5.2, 1.1, side * 3.8);
      group.add(post);

      const boom = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 6.2), boomRedMat);
      boom.position.set(side * 5.2, 1.05, 0);
      group.add(boom);

      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff2e3b })
      );
      lamp.position.set(side * 5.2, 2.25, side * 3.8);
      group.add(lamp);
    }

    this.landmarkContainer.add(group);
  }

  /**
   * Streams continuous 400m railway & Malaysian landscape chunks around `trainDistance`.
   */
  public update(trainDistance: number): void {
    // Keep directional sunlight shadow frustum centered on train
    const trainPose = this.track.getPose(trainDistance);
    this.sunLight.position.set(
      trainPose.position.x + 75,
      trainPose.position.y + 125,
      trainPose.position.z + 55
    );
    this.sunLight.target.position.copy(trainPose.position);

    // Update rain particle volume around train
    if (this.rainPoints && this.weather === 'rain') {
      this.rainPoints.position.set(
        trainPose.position.x,
        trainPose.position.y - 4,
        trainPose.position.z
      );
      const posAttr = this.rainPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) - 0.95;
        if (y < 0) y = 42;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }

    const currentChunk = Math.floor(trainDistance / this.chunkSize);
    const minChunk = currentChunk - 2;
    const maxChunk = currentChunk + 4;

    for (const idx of Array.from(this.activeChunks.keys())) {
      if (idx < minChunk || idx > maxChunk) {
        this.removeChunk(idx);
      }
    }

    for (let idx = minChunk; idx <= maxChunk; idx++) {
      if (!this.activeChunks.has(idx)) {
        this.buildChunk(idx);
      }
    }
  }

  private removeChunk(idx: number): void {
    const chunk = this.activeChunks.get(idx);
    if (!chunk) return;
    this.chunkContainer.remove(chunk.group);
    for (const d of chunk.disposables) {
      d.dispose();
    }
    this.activeChunks.delete(idx);
  }

  private buildChunk(chunkIndex: number): void {
    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];

    const sStart = chunkIndex * this.chunkSize;
    const sEnd = sStart + this.chunkSize;
    const steps = 40; // 10m ribbon steps for rails, ballast & viaduct deck

    // 1. Continuous Twin Steel Rails, Crushed Ballast Bed & Elevated Concrete Viaduct Box Girder
    const railOffsets = [-0.7175, 0.7175]; // Standard gauge 1,435 mm!
    for (const rOff of railOffsets) {
      const railGeo = this.buildTrackRibbonGeometry(sStart, sEnd, steps, rOff - 0.045, rOff + 0.045, 0.02, -0.14);
      disposables.push(railGeo);
      const railMesh = new THREE.Mesh(railGeo, this.railSteelMat);
      group.add(railMesh);
    }

    // Ballast prism bed
    const ballastGeo = this.buildTrackRibbonGeometry(sStart, sEnd, steps, -2.15, 2.15, -0.16, -0.62);
    disposables.push(ballastGeo);
    const ballastMesh = new THREE.Mesh(ballastGeo, this.ballastMat);
    ballastMesh.receiveShadow = true;
    group.add(ballastMesh);

    // Concrete Viaduct Box-Girder Deck & Silver Safety Railings (matching ECRL Photo Reference 3!)
    const viaductDeckGeo = this.buildTrackRibbonGeometry(sStart, sEnd, steps, -3.55, 3.55, -0.58, -2.05);
    disposables.push(viaductDeckGeo);
    const viaductMesh = new THREE.Mesh(viaductDeckGeo, this.concreteMat);
    viaductMesh.receiveShadow = true;
    group.add(viaductMesh);

    // Twin Silver Safety Railings along outer viaduct walkways (suspended inside stations so platform connects cleanly)
    for (const side of [-1, 1]) {
      const rx = side * 3.45;
      const railTopGeo = this.buildTrackRibbonGeometry(
        sStart,
        sEnd,
        steps,
        rx - 0.04,
        rx + 0.04,
        0.55,
        0.47,
        side === -1 // skip left railing inside left-platform station zones!
      );
      disposables.push(railTopGeo);
      group.add(new THREE.Mesh(railTopGeo, this.railingSilverMat));
    }

    // 2. Instanced Concrete Sleepers every 0.8m (500 sleepers per 400m chunk = 1 single GPU draw call!)
    const sleeperStep = 0.8;
    const sleeperCount = Math.floor(this.chunkSize / sleeperStep);
    const sleeperInst = new THREE.InstancedMesh(this.sleeperGeo, this.sleeperMat, sleeperCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < sleeperCount; i++) {
      const s = sStart + i * sleeperStep;
      const pose = this.track.getPose(s);
      dummy.position.copy(pose.position);
      dummy.position.y -= 0.13;
      this.track.getOrientationQuaternion(pose, dummy.quaternion);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sleeperInst.setMatrixAt(i, dummy.matrix);
    }
    group.add(sleeperInst);

    // 3. Viaduct Concrete Piers (every 32m when rail height > 3.6m above valley ground)
    const pierPositions: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion; height: number }> = [];
    for (let s = sStart + 16; s < sEnd; s += 32) {
      const infra = this.track.getInfrastructureAt(s);
      if (infra === 'bridge' || infra === 'tunnel') continue;
      const pose = this.track.getPose(s);
      if (pose.position.y > 3.5) {
        const h = pose.position.y - 1.8;
        pierPositions.push({
          pos: new THREE.Vector3(pose.position.x, h * 0.5, pose.position.z),
          quat: this.track.getOrientationQuaternion(pose),
          height: h,
        });
      }
    }
    if (pierPositions.length > 0) {
      const pierInst = new THREE.InstancedMesh(this.pierGeo, this.concreteMat, pierPositions.length);
      pierPositions.forEach((p, idx) => {
        dummy.position.copy(p.pos);
        dummy.quaternion.copy(p.quat);
        dummy.scale.set(1, p.height, 1);
        dummy.updateMatrix();
        pierInst.setMatrixAt(idx, dummy.matrix);
      });
      group.add(pierInst);
    }

    // 4. Overhead 25kV Electrification Catenary Portal Gantries & Contact Wires (every 50m)
    const catStep = 50;
    const catCount = Math.floor(this.chunkSize / catStep);
    const leftPostInst = new THREE.InstancedMesh(this.mastPostGeo, this.catenaryMastMat, catCount);
    const rightPostInst = new THREE.InstancedMesh(this.mastPostGeo, this.catenaryMastMat, catCount);
    const crossBeamInst = new THREE.InstancedMesh(this.mastBeamGeo, this.catenaryMastMat, catCount);

    const contactPts: THREE.Vector3[] = [];
    const messengerPts: THREE.Vector3[] = [];

    for (let i = 0; i <= catCount; i++) {
      const s = sStart + i * catStep;
      const pose = this.track.getPose(s);
      const quat = this.track.getOrientationQuaternion(pose);
      const infra = this.track.getInfrastructureAt(s);

      // Contact wire at 5.38m above rail (matches pantograph collector head!)
      contactPts.push(pose.position.clone().add(new THREE.Vector3(0, 5.38, 0)));
      messengerPts.push(pose.position.clone().add(new THREE.Vector3(0, 6.05, 0)));

      if (i < catCount) {
        if (infra === 'tunnel') {
          // Hide exterior portal masts inside mountain tunnel bores
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          leftPostInst.setMatrixAt(i, dummy.matrix);
          rightPostInst.setMatrixAt(i, dummy.matrix);
          crossBeamInst.setMatrixAt(i, dummy.matrix);
        } else {
          dummy.scale.set(1, 1, 1);
          dummy.quaternion.copy(quat);

          dummy.position.copy(pose.position).addScaledVector(pose.right, -3.45);
          dummy.position.y += 2.85;
          dummy.updateMatrix();
          leftPostInst.setMatrixAt(i, dummy.matrix);

          dummy.position.copy(pose.position).addScaledVector(pose.right, 3.45);
          dummy.position.y += 2.85;
          dummy.updateMatrix();
          rightPostInst.setMatrixAt(i, dummy.matrix);

          dummy.position.copy(pose.position);
          dummy.position.y += 6.05;
          dummy.updateMatrix();
          crossBeamInst.setMatrixAt(i, dummy.matrix);
        }
      }
    }
    group.add(leftPostInst, rightPostInst, crossBeamInst);

    const contactWireGeo = new THREE.BufferGeometry().setFromPoints(contactPts);
    const messengerWireGeo = new THREE.BufferGeometry().setFromPoints(messengerPts);
    disposables.push(contactWireGeo, messengerWireGeo);
    group.add(new THREE.Line(contactWireGeo, this.wireMat));
    group.add(new THREE.Line(messengerWireGeo, this.wireMat));

    // 5. Lush Malaysian Valley Terrain Floor, Distant Rainforest Hills & Tropical Trees / Oil Palms
    const midPose = this.track.getPose(sStart + this.chunkSize * 0.5);
    const groundPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(760, this.chunkSize + 24),
      this.groundGrassMat
    );
    disposables.push(groundPlane.geometry);
    groundPlane.rotation.x = -Math.PI / 2;
    groundPlane.position.set(midPose.position.x, 0, midPose.position.z);
    groundPlane.receiveShadow = true;
    group.add(groundPlane);

    // Distant East Coast tropical hills flanking the valley
    for (let h = 0; h < 4; h++) {
      const side = h % 2 === 0 ? -1 : 1;
      const hs = sStart + (h + 0.5) * 100;
      const hPose = this.track.getPose(hs);
      const seed = Math.abs(Math.sin(hs * 0.017 + h));
      const hillRadius = 65 + seed * 55;
      const hillHeight = 36 + seed * 48;
      const hillGeo = new THREE.ConeGeometry(hillRadius, hillHeight, 8);
      disposables.push(hillGeo);
      const hillMesh = new THREE.Mesh(hillGeo, this.hillFoliageMat);
      hillMesh.position.set(
        hPose.position.x + side * (145 + seed * 85),
        hillHeight * 0.44,
        hPose.position.z
      );
      group.add(hillMesh);
    }

    // Instanced Tropical Rainforest Trees & Oil Palms along both sides of corridor
    const treeDensity = this.quality === 'low' ? 28 : this.quality === 'medium' ? 52 : 76;
    const trunkInst = new THREE.InstancedMesh(this.trunkGeo, this.trunkMat, treeDensity);
    const canopyInst = new THREE.InstancedMesh(this.canopyGeo, this.canopyMat, treeDensity);
    const palmInst = new THREE.InstancedMesh(this.palmCrownGeo, this.palmFrondMat, treeDensity);

    for (let t = 0; t < treeDensity; t++) {
      const rand1 = this.pseudoRand(chunkIndex * 197 + t * 13);
      const rand2 = this.pseudoRand(chunkIndex * 311 + t * 29);
      const rand3 = this.pseudoRand(chunkIndex * 523 + t * 47);

      const ts = sStart + rand1 * this.chunkSize;
      const infra = this.track.getInfrastructureAt(ts);
      const tPose = this.track.getPose(ts);
      const side = t % 2 === 0 ? -1 : 1;
      const minClearance = infra === 'station' ? 22 : 14;
      const lateral = side * (minClearance + rand2 * 95);

      if (infra === 'bridge') {
        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(t, dummy.matrix);
        canopyInst.setMatrixAt(t, dummy.matrix);
        palmInst.setMatrixAt(t, dummy.matrix);
        continue;
      }

      const scale = 0.85 + rand3 * 0.75;
      const worldX = tPose.position.x + tPose.right.x * lateral;
      const worldZ = tPose.position.z + tPose.right.z * lateral;

      dummy.position.set(worldX, 1.8 * scale, worldZ);
      dummy.rotation.set(0, rand2 * Math.PI * 2, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(t, dummy.matrix);

      if (t % 3 === 0) {
        // Oil palm frond crown
        dummy.position.set(worldX, 3.9 * scale, worldZ);
        dummy.scale.set(scale * 1.15, scale, scale * 1.15);
        dummy.updateMatrix();
        palmInst.setMatrixAt(t, dummy.matrix);

        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        canopyInst.setMatrixAt(t, dummy.matrix);
      } else {
        // Lush tropical rainforest canopy
        dummy.position.set(worldX, 4.3 * scale, worldZ);
        dummy.scale.set(scale, scale * 0.92, scale);
        dummy.updateMatrix();
        canopyInst.setMatrixAt(t, dummy.matrix);

        dummy.scale.set(0, 0, 0);
        dummy.updateMatrix();
        palmInst.setMatrixAt(t, dummy.matrix);
      }
    }
    group.add(trunkInst, canopyInst, palmInst);

    this.chunkContainer.add(group);
    this.activeChunks.set(chunkIndex, { index: chunkIndex, group, disposables });
  }

  private pseudoRand(seed: number): number {
    const x = Math.sin(seed * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  }

  /**
   * Extrudes a prism/box ribbon along the exact `TrackSystem` spline from `sStart` to `sEnd`.
   */
  private buildTrackRibbonGeometry(
    sStart: number,
    sEnd: number,
    steps: number,
    xLeft: number,
    xRight: number,
    yTop: number,
    yBottom: number,
    skipInsideStations = false
  ): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const ds = (sEnd - sStart) / steps;

    for (let i = 0; i <= steps; i++) {
      const s = sStart + i * ds;
      const pose = this.track.getPose(s);
      const collapse = skipInsideStations && this.track.getInfrastructureAt(s) === 'station';
      const yt = collapse ? yBottom : yTop;

      // 4 corners per cross-section: 0=TopLeft, 1=TopRight, 2=BotRight, 3=BotLeft
      const pTL = pose.position
        .clone()
        .addScaledVector(pose.right, xLeft)
        .addScaledVector(pose.up, yt);
      const pTR = pose.position
        .clone()
        .addScaledVector(pose.right, xRight)
        .addScaledVector(pose.up, yt);
      const pBR = pose.position
        .clone()
        .addScaledVector(pose.right, xRight)
        .addScaledVector(pose.up, yBottom);
      const pBL = pose.position
        .clone()
        .addScaledVector(pose.right, xLeft)
        .addScaledVector(pose.up, yBottom);

      positions.push(
        pTL.x,
        pTL.y,
        pTL.z,
        pTR.x,
        pTR.y,
        pTR.z,
        pBR.x,
        pBR.y,
        pBR.z,
        pBL.x,
        pBL.y,
        pBL.z
      );

      const v = i / steps;
      uvs.push(0, v, 1, v, 1, v, 0, v);
    }

    for (let i = 0; i < steps; i++) {
      const base = i * 4;
      const next = base + 4;
      // Top face
      indices.push(base + 0, base + 1, next + 0, next + 0, base + 1, next + 1);
      // Right face
      indices.push(base + 1, base + 2, next + 1, next + 1, base + 2, next + 2);
      // Left face
      indices.push(base + 3, base + 0, next + 3, next + 3, base + 0, next + 0);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }
}
