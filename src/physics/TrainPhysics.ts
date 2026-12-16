export type PowerNotch = 0 | 1 | 2 | 3 | 4 | 5;
export type BrakeNotch = 0 | 1 | 2 | 3 | 4 | 5;

export interface TrainPhysicsState {
  /** Track coordinate of the front cab nose / stopping reference (metres) */
  trackDistance: number;
  /** Forward velocity (m/s) */
  speedMps: number;
  /** Forward velocity (km/h) */
  speedKmh: number;
  /** Instantaneous longitudinal acceleration (m/s^2) */
  accelerationMps2: number;
  powerNotch: PowerNotch;
  brakeNotch: BrakeNotch;
  emergencyBrake: boolean;
  isOverspeed: boolean;
  activeSpeedLimitKmh: number;
  /** Estimated stopping distance (metres) under B4 strong service brake */
  estimatedStopDistB4: number;
  /** Cumulative distance driven in current session (metres) */
  odometerMetres: number;
  /** Highest speed recorded during session (km/h) */
  peakSpeedKmh: number;
}

/**
 * Simplified, consistent longitudinal railway physics simulation for a 6-car electric passenger EMU.
 * Clearly separated from any claims regarding actual ECRL rolling stock specifications.
 */
export class TrainPhysics {
  /** Simulated 6-car EMU mass in kg (310 tonnes) */
  private readonly massKg = 310_000;
  /** Maximum traction force at P5 (Newtons) -> ~0.92 m/s^2 initial acceleration */
  private readonly maxTractiveEffortN = 285_000;
  /** Service brake deceleration rates (m/s^2) for B0..B5 */
  private readonly brakeDecelTable: readonly number[] = [0, 0.28, 0.54, 0.82, 1.12, 1.38];
  /** Emergency brake deceleration rate (m/s^2) */
  private readonly emergencyDecelMps2 = 1.98;

  private readonly maxPermittedSpeedKmh: number;

  public trackDistance = 300;
  public speedMps = 0;
  public accelerationMps2 = 0;
  public powerNotch: PowerNotch = 0;
  public brakeNotch: BrakeNotch = 3; // Parked safely with service brake applied
  public emergencyBrake = false;
  public odometerMetres = 0;
  public peakSpeedKmh = 0;

  /** Smoothed net acceleration for realistic jerk-limited traction & pneumatic brake buildup */
  private smoothedAccel = 0;

  constructor(initialTrackDistance = 300, maxPermittedSpeedKmh = 160) {
    this.trackDistance = initialTrackDistance;
    this.maxPermittedSpeedKmh = maxPermittedSpeedKmh;
  }

  public reset(startDistance: number): void {
    this.trackDistance = startDistance;
    this.speedMps = 0;
    this.accelerationMps2 = 0;
    this.smoothedAccel = 0;
    this.powerNotch = 0;
    this.brakeNotch = 3;
    this.emergencyBrake = false;
    this.odometerMetres = 0;
    this.peakSpeedKmh = 0;
  }

  public increasePower(doorsClosed: boolean): { blockedByDoors: boolean; blockedByBrake: boolean } {
    if (this.emergencyBrake) {
      return { blockedByDoors: false, blockedByBrake: true };
    }
    if (!doorsClosed) {
      this.powerNotch = 0;
      return { blockedByDoors: true, blockedByBrake: false };
    }
    // If service brakes are applied, stepping up first releases brakes progressively toward B0
    if (this.brakeNotch > 0) {
      this.brakeNotch = (this.brakeNotch - 1) as BrakeNotch;
      return { blockedByDoors: false, blockedByBrake: false };
    }
    if (this.powerNotch < 5) {
      this.powerNotch = (this.powerNotch + 1) as PowerNotch;
    }
    return { blockedByDoors: false, blockedByBrake: false };
  }

  public decreasePower(): void {
    if (this.powerNotch > 0) {
      this.powerNotch = (this.powerNotch - 1) as PowerNotch;
    }
  }

  public setPowerNotch(notch: PowerNotch, doorsClosed: boolean): boolean {
    if (this.emergencyBrake) return false;
    if (!doorsClosed && notch > 0) {
      this.powerNotch = 0;
      return false;
    }
    if (notch > 0) {
      this.brakeNotch = 0;
    }
    this.powerNotch = notch;
    return true;
  }

  public increaseBrake(): void {
    if (this.emergencyBrake) return;
    // Applying brake immediately cuts traction power to P0 (realistic master controller interlock)
    this.powerNotch = 0;
    if (this.brakeNotch < 5) {
      this.brakeNotch = (this.brakeNotch + 1) as BrakeNotch;
    }
  }

  public decreaseBrake(): void {
    if (this.emergencyBrake) {
      // Can release emergency brake once train is nearly stopped or driver explicitly resets
      if (this.speedMps < 0.05) {
        this.emergencyBrake = false;
        this.brakeNotch = 3;
      }
      return;
    }
    if (this.brakeNotch > 0) {
      this.brakeNotch = (this.brakeNotch - 1) as BrakeNotch;
    }
  }

  public setBrakeNotch(notch: BrakeNotch): void {
    if (this.emergencyBrake && this.speedMps >= 0.05) return;
    this.emergencyBrake = false;
    if (notch > 0) {
      this.powerNotch = 0;
    }
    this.brakeNotch = notch;
  }

  public setNeutral(): void {
    if (this.emergencyBrake && this.speedMps < 0.1) {
      this.emergencyBrake = false;
    }
    if (!this.emergencyBrake) {
      this.powerNotch = 0;
      this.brakeNotch = 0;
    }
  }

  public triggerEmergencyBrake(): void {
    this.emergencyBrake = true;
    this.powerNotch = 0;
    this.brakeNotch = 5;
  }

  public releaseEmergencyBrake(): boolean {
    if (this.speedMps > 2.0) {
      // Modern EMU safety: EB stays latched until speed is very low (< 7 km/h) or stopped
      return false;
    }
    this.emergencyBrake = false;
    this.brakeNotch = 2;
    return true;
  }

  /**
   * Advances longitudinal train physics by `dt` seconds.
   */
  public update(
    dt: number,
    gradeSin: number,
    zoneSpeedLimitKmh: number,
    doorsClosed: boolean
  ): TrainPhysicsState {
    const clampedDt = Math.min(dt, 0.05);

    // Enforce traction door interlock continuously
    if (!doorsClosed && this.powerNotch > 0) {
      this.powerNotch = 0;
    }

    const speedKmhCurrent = this.speedMps * 3.6;
    const maxAllowedKmh = Math.min(this.maxPermittedSpeedKmh, zoneSpeedLimitKmh);

    // 1. Tractive Effort (constant force at low speed, constant power taper above 78 km/h, smooth cutoff at 160 km/h)
    const powerFractions = [0, 0.2, 0.4, 0.62, 0.82, 1.0];
    let tractionForceN = 0;
    if (this.powerNotch > 0 && this.brakeNotch === 0 && !this.emergencyBrake && doorsClosed) {
      const baseEffort = this.maxTractiveEffortN * powerFractions[this.powerNotch];
      // Constant-power hyperbola taper above 22 m/s (~79 km/h)
      const speedFactor = this.speedMps > 22 ? 22 / (22 + (this.speedMps - 22) * 0.52) : 1.0;
      // Traction regulator smoothly tapers motor torque approaching 161.5 km/h max envelope
      const governorTaper =
        speedKmhCurrent >= this.maxPermittedSpeedKmh + 2.5
          ? 0
          : speedKmhCurrent > this.maxPermittedSpeedKmh - 1.5
            ? Math.max(0, 1 - (speedKmhCurrent - (this.maxPermittedSpeedKmh - 1.5)) / 4.0)
            : 1.0;
      tractionForceN = baseEffort * speedFactor * governorTaper;
    }

    // 2. Davis Resistance: Rolling + Flange + Aerodynamic Drag (Newtons)
    // Tuned so coasting at P0/B0 from 140 km/h loses ~0.06 m/s^2 (realistic long high-speed glide!)
    const rollingResistanceN = this.speedMps > 0.001 ? 3100 + 48 * this.speedMps : 0;
    const aeroDragN = 9.4 * this.speedMps * this.speedMps;
    const totalDragAccel = (rollingResistanceN + aeroDragN) / this.massKg;

    // 3. Track Grade Gravity Component (mildly scaled so stations remain intuitive)
    const gradeAccel = -9.81 * gradeSin * 0.35;

    // 4. Service & Emergency Braking Deceleration
    let brakeDecel = 0;
    if (this.emergencyBrake) {
      brakeDecel = this.emergencyDecelMps2;
    } else if (this.brakeNotch > 0) {
      brakeDecel = this.brakeDecelTable[this.brakeNotch];
    }

    const tractionAccel = tractionForceN / this.massKg;

    // Target longitudinal acceleration
    let targetAccel = tractionAccel + gradeAccel - totalDragAccel - brakeDecel;

    // Prevent backward rolling when stopped or nearly stopped with no traction
    if (this.speedMps <= 0.02 && tractionAccel <= 0 && (brakeDecel > 0 || targetAccel < 0)) {
      targetAccel = 0;
      this.speedMps = 0;
      this.smoothedAccel = 0;
    }

    // Jerk-limited smoothing (simulates electric inverter ramp & pneumatic brake cylinder fill time)
    const jerkRate = this.emergencyBrake ? 5.5 : 2.6;
    const maxDelta = jerkRate * clampedDt;
    const diff = targetAccel - this.smoothedAccel;
    if (Math.abs(diff) <= maxDelta) {
      this.smoothedAccel = targetAccel;
    } else {
      this.smoothedAccel += Math.sign(diff) * maxDelta;
    }

    // Integrate velocity (strictly >= 0 so train never moves backwards unintentionally)
    const prevSpeed = this.speedMps;
    this.speedMps = Math.max(0, this.speedMps + this.smoothedAccel * clampedDt);

    // Snap cleanly to zero when braking to a halt
    if (this.speedMps < 0.03 && this.powerNotch === 0 && (this.brakeNotch > 0 || this.emergencyBrake)) {
      this.speedMps = 0;
      this.smoothedAccel = 0;
    }

    // Hard safety ceiling at 164 km/h so physics remain stable even on steep downgrades
    const maxCeilingMps = (this.maxPermittedSpeedKmh + 4) / 3.6;
    if (this.speedMps > maxCeilingMps) {
      this.speedMps = maxCeilingMps;
    }

    this.accelerationMps2 = clampedDt > 0 ? (this.speedMps - prevSpeed) / clampedDt : 0;

    // Integrate track distance using trapezoidal rule for crisp stopping accuracy
    const stepDist = 0.5 * (prevSpeed + this.speedMps) * clampedDt;
    this.trackDistance += stepDist;
    this.odometerMetres += stepDist;

    const speedKmh = this.speedMps * 3.6;
    if (speedKmh > this.peakSpeedKmh) {
      this.peakSpeedKmh = speedKmh;
    }

    // Overspeed triggers when exceeding active speed limit by > 0.8 km/h
    const isOverspeed = speedKmh > maxAllowedKmh + 0.8;

    // Estimated stopping distance under B4 strong service brake (1.12 m/s^2 + avg drag ~0.04)
    const estStopDistB4 = (this.speedMps * this.speedMps) / (2 * 1.15);

    return {
      trackDistance: this.trackDistance,
      speedMps: this.speedMps,
      speedKmh,
      accelerationMps2: this.accelerationMps2,
      powerNotch: this.powerNotch,
      brakeNotch: this.brakeNotch,
      emergencyBrake: this.emergencyBrake,
      isOverspeed,
      activeSpeedLimitKmh: maxAllowedKmh,
      estimatedStopDistB4: estStopDistB4,
      odometerMetres: this.odometerMetres,
      peakSpeedKmh: this.peakSpeedKmh,
    };
  }

  public getState(zoneSpeedLimitKmh = 160): TrainPhysicsState {
    const speedKmh = this.speedMps * 3.6;
    const maxAllowedKmh = Math.min(this.maxPermittedSpeedKmh, zoneSpeedLimitKmh);
    return {
      trackDistance: this.trackDistance,
      speedMps: this.speedMps,
      speedKmh,
      accelerationMps2: this.accelerationMps2,
      powerNotch: this.powerNotch,
      brakeNotch: this.brakeNotch,
      emergencyBrake: this.emergencyBrake,
      isOverspeed: speedKmh > maxAllowedKmh + 0.8,
      activeSpeedLimitKmh: maxAllowedKmh,
      estimatedStopDistB4: (this.speedMps * this.speedMps) / (2 * 1.15),
      odometerMetres: this.odometerMetres,
      peakSpeedKmh: this.peakSpeedKmh,
    };
  }
}
