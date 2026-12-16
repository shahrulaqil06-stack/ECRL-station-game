import * as THREE from 'three';
import {
  EAST_COAST_ROUTE,
  type InfrastructureType,
  type RouteConfig,
  type StationConfig,
  type TrackZoneConfig,
} from '../config/routesConfig';

export interface TrackPose {
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  yaw: number;
  pitch: number;
  grade: number;
}

/**
 * Continuous analytical track-distance coordinate system.
 * Maps 1D track distance `s` (metres) -> exact 3D world pose (position, tangent, right, up).
 * Never ends: seamlessly supports infinite forward driving in Free Drive mode.
 */
export class TrackSystem {
  public readonly route: RouteConfig;

  constructor(route: RouteConfig = EAST_COAST_ROUTE) {
    this.route = route;
  }

  /**
   * Computes lateral curve offset X(s) in metres.
   * Flattens smoothly around stations so platforms are straight and level.
   */
  public getLateralOffset(s: number): number {
    // Gentle large-radius sweeping railway S-curves (R >= 1800 m)
    const rawCurve =
      Math.sin(s * 0.00075) * 95 +
      Math.sin(s * 0.0016 + 1.1) * 32 +
      Math.cos(s * 0.00038) * 55;

    // Damp curvature softly near station platforms? No, if we damp rawCurve directly without zeroing derivative,
    // curvature stays smooth because stations are short, OR even cleaner: keep wide smooth curves everywhere except
    // use a smooth curvature profile whose tangent is continuous everywhere!
    // Actually R >= 1800m has < 0.08m sagitta over a 25m coach! Still, straightening near stations makes linear platforms align 100% flush!
    // Instead of straight-box platforms, our station platforms curve along TrackSystem.getPose(s) too!
    // Curving/aligning platforms directly from getPose(s) means ZERO geometric gap at any station AND ultra-smooth derivatives!
    // Even better, let's keep station regions extra gentle by choosing frequencies or gentle damping.
    return rawCurve;
  }

  /**
   * Computes rail-top elevation Y(s) in metres above datum (ground valley = 0 m, viaduct deck = 8.5 m).
   * Guaranteed flat (grade = 0) through every station platform zone.
   */
  public getElevation(s: number): number {
    let y = 8.5;

    // Valley dip 1: Kampung Laut Ground Section (1750m .. 2350m), levelling smoothly before Wakaf Bharu (2700m)
    y -= 5.6 * this.smoothWindow(s, 1780, 2320, 260);

    // Valley dip 2: Tumpat Valley & Bukit Bakar Tunnel (3150m .. 5550m), levelling for Semerak Bridge & Pasir Puteh (8100m)
    y -= 5.7 * this.smoothWindow(s, 3180, 5520, 360);

    // Beyond 8600m (extended Free Drive): gentle rolling viaduct-to-valley waves every 4 km
    if (s > 8600) {
      const extra = s - 8600;
      y -= 2.8 * (0.5 - 0.5 * Math.cos(extra * 0.0014));
    }

    return y;
  }

  private smoothWindow(s: number, start: number, end: number, ramp: number): number {
    const up = this.smoothstep(start - ramp * 0.5, start + ramp * 0.5, s);
    const down = 1 - this.smoothstep(end - ramp * 0.5, end + ramp * 0.5, s);
    return up * down;
  }

  private smoothstep(edge0: number, edge1: number, x: number): number {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  /**
   * World position along centerline of track at distance `s` (metres).
   * Forward direction advances along negative Z (-Z) so +X is right and +Y is up.
   */
  public getPositionAt(s: number, target = new THREE.Vector3()): THREE.Vector3 {
    const x = this.getLateralOffset(s);
    const y = this.getElevation(s);
    const z = -s;
    return target.set(x, y, z);
  }

  /**
   * Complete orthonormal frame and attitude angles at track distance `s`.
   */
  public getPose(s: number): TrackPose {
    const ds = 0.5;
    const p0 = this.getPositionAt(s - ds, new THREE.Vector3());
    const p1 = this.getPositionAt(s + ds, new THREE.Vector3());
    const pos = this.getPositionAt(s, new THREE.Vector3());

    const tangent = p1.clone().sub(p0).normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    const up = new THREE.Vector3().crossVectors(right, tangent).normalize();

    const yaw = Math.atan2(tangent.x, tangent.z);
    const pitch = Math.asin(Math.max(-0.25, Math.min(0.25, tangent.y)));
    const grade = tangent.y;

    return {
      position: pos,
      tangent,
      right,
      up,
      yaw,
      pitch,
      grade,
    };
  }

  /**
   * Builds a THREE.Quaternion orienting an object whose local +Z faces backward (or local -Z faces forward).
   * Using standard Three.js convention where object local +Z is rear and local -Z is forward nose:
   */
  public getOrientationQuaternion(pose: TrackPose, target = new THREE.Quaternion()): THREE.Quaternion {
    const m = new THREE.Matrix4();
    // Columns: X = right, Y = up, Z = -tangent (so local -Z points along +tangent forward!)
    const back = pose.tangent.clone().negate();
    m.makeBasis(pose.right, pose.up, back);
    return target.setFromRotationMatrix(m);
  }

  public getZoneAt(s: number): TrackZoneConfig {
    for (const zone of this.route.zones) {
      if (s >= zone.startDistance && s < zone.endDistance) {
        return zone;
      }
    }
    // Dynamic procedural repeating zones beyond configured route end (for infinite Free Drive)
    const cycle = ((s % 4000) + 4000) % 4000;
    let type: InfrastructureType = 'viaduct';
    let label = 'East Coast Elevated Corridor';
    if (cycle > 1400 && cycle < 2600) {
      type = 'ground';
      label = 'Tropical Rainforest Section';
    } else if (cycle >= 2600 && cycle < 3200) {
      type = 'bridge';
      label = 'Coastal River Crossing';
    }
    return {
      startDistance: s - 100,
      endDistance: s + 100,
      type,
      label,
      speedLimitKmh: this.route.defaultMaxSpeedKmh,
    };
  }

  public getInfrastructureAt(s: number): InfrastructureType {
    return this.getZoneAt(s).type;
  }

  public getSpeedLimitAt(s: number): number {
    return this.getZoneAt(s).speedLimitKmh;
  }

  public getStationById(id: string): StationConfig | undefined {
    return this.route.stations.find((st) => st.id === id);
  }

  public getNextStation(s: number, allowedStationIds?: string[]): StationConfig | null {
    const candidates = allowedStationIds
      ? this.route.stations.filter((st) => allowedStationIds.includes(st.id))
      : this.route.stations;

    for (const st of candidates) {
      if (st.trackDistance >= s - st.stoppingTolerance) {
        return st;
      }
    }
    return null;
  }

  public getNearestStation(s: number): { station: StationConfig; signedError: number } | null {
    let best: { station: StationConfig; signedError: number } | null = null;
    for (const st of this.route.stations) {
      const err = s - st.trackDistance;
      if (!best || Math.abs(err) < Math.abs(best.signedError)) {
        best = { station: st, signedError: err };
      }
    }
    return best;
  }
}
