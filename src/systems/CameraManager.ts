import * as THREE from 'three';
import type { EcrlTrainModel } from '../models/EcrlTrainModel';
import type { TrackSystem } from '../physics/TrackSystem';

export type CameraMode = 1 | 2 | 3 | 4;

export const CAMERA_LABELS: Record<CameraMode, string> = {
  1: 'CAM 1 • DRIVER CAB',
  2: 'CAM 2 • SIDE TRACKING',
  3: 'CAM 3 • PASSENGER CABIN',
  4: 'CAM 4 • EXTERNAL CHASE',
};

/**
 * Manages the 4 gameplay cameras + Main Menu cinematic showcase orbit camera,
 * with smooth interpolation, pointer drag look-around, and speed-proportional rail vibration.
 */
export class CameraManager {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 1;
  public menuShowcaseActive = true;
  public sensitivity = 1.0;

  private readonly train: EcrlTrainModel;
  private readonly track: TrackSystem;

  // User look/orbit offsets controlled via mouse drag or touch drag on canvas
  private lookYawOffset = 0;
  private lookPitchOffset = 0;
  private isDragging = false;
  private prevPointerX = 0;
  private prevPointerY = 0;

  // Smooth external camera interpolation vectors
  private readonly smoothedPos = new THREE.Vector3();
  private readonly smoothedLookAt = new THREE.Vector3();
  private snapNextFrame = true;
  private elapsed = 0;

  constructor(
    aspect: number,
    train: EcrlTrainModel,
    track: TrackSystem,
    canvasElement: HTMLElement
  ) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.12, 1800);
    this.train = train;
    this.track = track;
    this.bindPointerLook(canvasElement);
  }

  private bindPointerLook(el: HTMLElement): void {
    el.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.prevPointerX = e.clientX;
      this.prevPointerY = e.clientY;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging || this.menuShowcaseActive) return;
      const dx = e.clientX - this.prevPointerX;
      const dy = e.clientY - this.prevPointerY;
      this.prevPointerX = e.clientX;
      this.prevPointerY = e.clientY;

      const scale = 0.0035 * this.sensitivity;
      this.lookYawOffset -= dx * scale;
      this.lookPitchOffset -= dy * scale;

      if (this.mode === 1) {
        // Driver cab head-turn limits
        this.lookYawOffset = Math.max(-0.95, Math.min(0.95, this.lookYawOffset));
        this.lookPitchOffset = Math.max(-0.48, Math.min(0.35, this.lookPitchOffset));
      } else if (this.mode === 3) {
        // Passenger cabin head-turn limits (allows looking right out panoramic windows!)
        this.lookYawOffset = Math.max(-1.65, Math.min(1.65, this.lookYawOffset));
        this.lookPitchOffset = Math.max(-0.45, Math.min(0.4, this.lookPitchOffset));
      } else {
        this.lookYawOffset = Math.max(-2.8, Math.min(2.8, this.lookYawOffset));
        this.lookPitchOffset = Math.max(-0.35, Math.min(0.65, this.lookPitchOffset));
      }
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
    this.lookYawOffset = 0;
    this.lookPitchOffset = 0;
    this.snapNextFrame = true;
    this.camera.fov = mode === 1 ? 64 : mode === 3 ? 62 : 54;
    this.camera.updateProjectionMatrix();
  }

  public cycleMode(): CameraMode {
    const next = ((this.mode % 4) + 1) as CameraMode;
    this.setMode(next);
    return next;
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = Math.max(0.4, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  public update(dt: number, frontStopDistance: number, speedKmh: number): void {
    this.elapsed += dt;

    if (this.train.driverCabGroup) {
      this.train.driverCabGroup.visible = !this.menuShowcaseActive && this.mode === 1;
    }

    // Cinematic Main Menu Showcase Camera orbiting the ECRL Head Car on the viaduct!
    if (this.menuShowcaseActive) {
      const focusS = frontStopDistance - 11;
      const pose = this.track.getPose(focusS);
      const angle = -0.52 + Math.sin(this.elapsed * 0.22) * 0.34;
      const radius = 15.5;
      const offset = pose.right
        .clone()
        .multiplyScalar(Math.cos(angle) * radius)
        .addScaledVector(pose.tangent, Math.sin(angle) * radius + 7.5);
      this.camera.position.copy(pose.position).add(offset);
      this.camera.position.y += 3.6 + Math.sin(this.elapsed * 0.35) * 0.45;
      const target = pose.position.clone().addScaledVector(pose.tangent, 3.5);
      target.y += 2.2;
      this.camera.lookAt(target);
      return;
    }

    // Subtle high-speed rail joint micro-vibration
    const speedRatio = Math.min(1, speedKmh / 160);
    const vibY =
      (Math.sin(this.elapsed * 24) * 0.005 + Math.sin(this.elapsed * 9.3) * 0.007) * speedRatio;
    const vibX = Math.cos(this.elapsed * 15.7) * 0.004 * speedRatio;

    if (this.mode === 1) {
      // CAMERA 1: DRIVER CAB FIRST-PERSON VIEW
      this.train.root.updateMatrixWorld(true);
      const anchorWorld = new THREE.Vector3();
      const anchorQuat = new THREE.Quaternion();
      this.train.driverCameraAnchor.getWorldPosition(anchorWorld);
      this.train.driverCameraAnchor.getWorldQuaternion(anchorQuat);

      anchorWorld.y += vibY;
      anchorWorld.x += vibX;
      this.camera.position.copy(anchorWorld);

      const euler = new THREE.Euler(-0.07 + this.lookPitchOffset, this.lookYawOffset, 0, 'YXZ');
      const localLookQuat = new THREE.Quaternion().setFromEuler(euler);
      this.camera.quaternion.copy(anchorQuat).multiply(localLookQuat);
      return;
    }

    if (this.mode === 3) {
      // CAMERA 3: PASSENGER CABIN INTERIOR VIEW (Car 2 with 3+2 Batik Seats & Windows)
      this.train.root.updateMatrixWorld(true);
      const anchorWorld = new THREE.Vector3();
      const anchorQuat = new THREE.Quaternion();
      this.train.passengerCameraAnchor.getWorldPosition(anchorWorld);
      this.train.passengerCameraAnchor.getWorldQuaternion(anchorQuat);

      anchorWorld.y += vibY * 0.7;
      this.camera.position.copy(anchorWorld);

      // Slight default glance (-0.24 rad) so both the 3+2 batik seats AND panoramic left window scenery are visible!
      const euler = new THREE.Euler(
        -0.04 + this.lookPitchOffset,
        0.24 + this.lookYawOffset,
        0,
        'YXZ'
      );
      const localLookQuat = new THREE.Quaternion().setFromEuler(euler);
      this.camera.quaternion.copy(anchorQuat).multiply(localLookQuat);
      return;
    }

    const infra = this.track.getInfrastructureAt(frontStopDistance - 15);
    const inTunnel = infra === 'tunnel';

    if (this.mode === 2) {
      // CAMERA 2: EXTERNAL BROADSIDE / SIDE VIEW (Shows sleek ECRL consist & station alignment)
      const focusS = frontStopDistance - 18;
      const pose = this.track.getPose(focusS);
      const lateralDist = inTunnel ? -3.9 : -21.5; // Left side shows station platform boarding & full livery!
      const forwardLead = inTunnel ? 6.5 : 10.5 + Math.sin(this.lookYawOffset) * 14;
      const height = inTunnel ? 2.5 : 4.2 + this.lookPitchOffset * 6;

      const desiredPos = pose.position
        .clone()
        .addScaledVector(pose.right, lateralDist)
        .addScaledVector(pose.tangent, forwardLead);
      desiredPos.y += height;

      const desiredLook = pose.position.clone().addScaledVector(pose.tangent, 4.0);
      desiredLook.y += 2.25;

      this.applySmoothFollow(desiredPos, desiredLook, dt);
      return;
    }

    // CAMERA 4: EXTERNAL THIRD-PERSON FRONT-QUARTER / REAR CHASE VIEW
    const focusS = frontStopDistance - 14;
    const pose = this.track.getPose(focusS);
    const baseYaw = this.lookYawOffset;
    const chaseRadius = inTunnel ? 18 : 26;
    const lateral = (inTunnel ? 2.4 : 7.8) * Math.cos(baseYaw) + Math.sin(baseYaw) * chaseRadius;
    // Default elevated front-three-quarter / chase angle looking along the moving train & track
    const longitudinal = Math.cos(baseYaw) * (inTunnel ? 17 : 23);
    const height = (inTunnel ? 3.5 : 6.4) + this.lookPitchOffset * 8;

    const desiredPos = pose.position
      .clone()
      .addScaledVector(pose.right, inTunnel ? Math.max(-3.6, Math.min(3.6, lateral)) : lateral)
      .addScaledVector(pose.tangent, longitudinal);
    desiredPos.y += Math.max(1.6, height);

    const desiredLook = pose.position.clone().addScaledVector(pose.tangent, -6);
    desiredLook.y += 2.4;

    this.applySmoothFollow(desiredPos, desiredLook, dt);
  }

  private applySmoothFollow(
    desiredPos: THREE.Vector3,
    desiredLook: THREE.Vector3,
    dt: number
  ): void {
    if (this.snapNextFrame) {
      this.smoothedPos.copy(desiredPos);
      this.smoothedLookAt.copy(desiredLook);
      this.snapNextFrame = false;
    } else {
      const alpha = 1 - Math.exp(-10 * dt);
      this.smoothedPos.lerp(desiredPos, alpha);
      this.smoothedLookAt.lerp(desiredLook, alpha);
    }
    this.camera.position.copy(this.smoothedPos);
    this.camera.lookAt(this.smoothedLookAt);
  }
}
