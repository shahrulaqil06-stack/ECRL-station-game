import type { MissionConfig, StationConfig } from '../config/routesConfig';

export interface PenaltyEntry {
  label: string;
  pointsDeducted: number;
}

export interface MissionScoreReport {
  finalScore: number;
  driverRating: string;
  stoppingScore: number; // out of 30
  speedScore: number; // out of 25
  arrivalTimeScore: number; // out of 25
  safetyScore: number; // out of 20
  journeyDurationSec: number;
  targetDurationSec: number;
  maxSpeedKmh: number;
  finalStoppingErrorMetres: number | null;
  missedDestination: boolean;
  passengersHandled: number;
  penalties: PenaltyEntry[];
}

export type DistanceMilestone = '5KM' | '2KM' | '500M' | '100M' | 'ARRIVAL_ZONE';

/**
 * Tracks active Career or Free Drive journey metrics, station approach milestones
 * (5 km, 2 km, 500 m, 100 m, Arrival Zone), penalties, and computes the 100-point Driver Score.
 */
export class MissionAndScoring {
  public mode: 'MENU' | 'CAREER' | 'FREE_DRIVE' = 'MENU';
  public activeMission: MissionConfig | null = null;

  public elapsedJourneySec = 0;
  public overspeedSeconds = 0;
  public overspeedIncidents = 0;
  private currentlyOverspeed = false;

  public doorWhileMovingViolations = 0;
  public tractionWithOpenDoorsViolations = 0;
  public emergencyBrakeActivations = 0;
  public missedStationsCount = 0;

  private readonly stopErrorsByStation = new Map<string, number>();
  private readonly triggeredMilestones = new Set<string>();

  public onMilestoneWarning?: (stationName: string, milestone: DistanceMilestone, message: string) => void;
  public onMissionComplete?: (report: MissionScoreReport) => void;

  public startCareerMission(mission: MissionConfig): void {
    this.mode = 'CAREER';
    this.activeMission = mission;
    this.resetMetrics();
  }

  public startFreeDrive(): void {
    this.mode = 'FREE_DRIVE';
    this.activeMission = null;
    this.resetMetrics();
  }

  public resetMetrics(): void {
    this.elapsedJourneySec = 0;
    this.overspeedSeconds = 0;
    this.overspeedIncidents = 0;
    this.currentlyOverspeed = false;
    this.doorWhileMovingViolations = 0;
    this.tractionWithOpenDoorsViolations = 0;
    this.emergencyBrakeActivations = 0;
    this.missedStationsCount = 0;
    this.stopErrorsByStation.clear();
    this.triggeredMilestones.clear();
  }

  public recordDoorWhileMovingAttempt(): void {
    this.doorWhileMovingViolations++;
  }

  public recordTractionBeforeDoorsClosed(): void {
    this.tractionWithOpenDoorsViolations++;
  }

  public recordEmergencyBrake(): void {
    this.emergencyBrakeActivations++;
  }

  public recordStationStopCompleted(
    station: StationConfig,
    signedErrorMetres: number,
    peakSpeedKmh: number,
    passengersHandled: number
  ): void {
    this.stopErrorsByStation.set(station.id, signedErrorMetres);

    if (this.mode === 'CAREER' && this.activeMission) {
      if (station.id === this.activeMission.destinationStationId) {
        const report = this.computeReport(false, peakSpeedKmh, passengersHandled);
        this.onMissionComplete?.(report);
      }
    }
  }

  /**
   * Per-frame mission progress, overspeed tracking, 5km/2km/500m/100m/Arrival warnings,
   * and missed/overshot destination detection.
   */
  public update(
    dt: number,
    frontStopDistance: number,
    isOverspeed: boolean,
    targetStation: StationConfig | null,
    peakSpeedKmh: number,
    passengersHandled: number
  ): void {
    if (this.mode === 'MENU') return;

    this.elapsedJourneySec += dt;

    // Overspeed tracking
    if (isOverspeed) {
      this.overspeedSeconds += dt;
      if (!this.currentlyOverspeed) {
        this.currentlyOverspeed = true;
        this.overspeedIncidents++;
      }
    } else {
      this.currentlyOverspeed = false;
    }

    if (!targetStation) return;

    const distRemaining = targetStation.trackDistance - frontStopDistance;

    // Distance Milestone Warnings: 5 km, 2 km, 500 m, 100 m, Arrival Zone
    const checks: Array<{
      key: DistanceMilestone;
      threshold: number;
      minBound: number;
      msg: string;
    }> = [
      {
        key: '5KM',
        threshold: 5000,
        minBound: 4650,
        msg: `5.0 KM TO ${targetStation.name.toUpperCase()} STATION`,
      },
      {
        key: '2KM',
        threshold: 2000,
        minBound: 1750,
        msg: `2.0 KM TO ${targetStation.name.toUpperCase()} — PLAN BRAKING PROFILE`,
      },
      {
        key: '500M',
        threshold: 500,
        minBound: 380,
        msg: `500 M TO ${targetStation.name.toUpperCase()} — APPLY SERVICE BRAKES`,
      },
      {
        key: '100M',
        threshold: 100,
        minBound: 35,
        msg: `100 M TO ${targetStation.name.toUpperCase()} — ALIGN WITH 6-CAR STOP MARKER`,
      },
      {
        key: 'ARRIVAL_ZONE',
        threshold: targetStation.stoppingTolerance,
        minBound: -targetStation.stoppingTolerance,
        msg: `ARRIVAL ZONE (${targetStation.name.toUpperCase()}) — BRING TRAIN TO COMPLETE STOP`,
      },
    ];

    for (const c of checks) {
      const mKey = `${targetStation.id}:${c.key}`;
      if (!this.triggeredMilestones.has(mKey) && distRemaining <= c.threshold && distRemaining >= c.minBound) {
        this.triggeredMilestones.add(mKey);
        this.onMilestoneWarning?.(targetStation.name, c.key, c.msg);
      }
    }

    // Overshot / Missed Destination Station Detection in Career Mode
    if (this.mode === 'CAREER' && this.activeMission) {
      const destId = this.activeMission.destinationStationId;
      if (
        targetStation.id === destId &&
        !this.stopErrorsByStation.has(destId) &&
        distRemaining < -(targetStation.stoppingTolerance + 35)
      ) {
        this.missedStationsCount++;
        const report = this.computeReport(true, peakSpeedKmh, passengersHandled);
        this.onMissionComplete?.(report);
      }
    }
  }

  public computeReport(
    missedDestination: boolean,
    peakSpeedKmh: number,
    passengersHandled: number
  ): MissionScoreReport {
    const mission = this.activeMission;
    const penalties: PenaltyEntry[] = [];

    // 1. Stopping Accuracy (30 points)
    let stoppingScore = 30;
    let finalStopError: number | null = null;

    if (missedDestination || !mission) {
      stoppingScore = 0;
      penalties.push({ label: 'Overshot / Missed destination stopping zone', pointsDeducted: 30 });
    } else {
      const signedErr = this.stopErrorsByStation.get(mission.destinationStationId) ?? 0;
      finalStopError = signedErr;
      const absErr = Math.abs(signedErr);

      if (absErr <= 1.0) {
        stoppingScore = 30;
      } else if (absErr <= 3.5) {
        const deduct = Math.round((absErr - 1.0) * 2.0);
        stoppingScore = Math.max(0, 30 - deduct);
        if (deduct > 0) {
          penalties.push({
            label:
              signedErr > 0
                ? `Slight overshoot (+${absErr.toFixed(1)} m)`
                : `Slight undershoot (-${absErr.toFixed(1)} m)`,
            pointsDeducted: deduct,
          });
        }
      } else {
        const deduct = Math.min(28, Math.round(5 + (absErr - 3.5) * 1.9));
        stoppingScore = Math.max(2, 30 - deduct);
        penalties.push({
          label:
            signedErr > 0
              ? `Overshot stopping marker (+${absErr.toFixed(1)} m)`
              : `Undershot stopping marker (-${absErr.toFixed(1)} m)`,
          pointsDeducted: deduct,
        });
      }

      // Check any missed intermediate stations in multi-stop missions
      for (const interId of mission.intermediateStationIds) {
        if (!this.stopErrorsByStation.has(interId)) {
          const interDeduct = 15;
          stoppingScore = Math.max(0, stoppingScore - interDeduct);
          penalties.push({
            label: 'Missed scheduled intermediate station stop',
            pointsDeducted: interDeduct,
          });
        }
      }
    }

    // 2. Speed Management (25 points)
    let speedScore = 25;
    if (this.overspeedSeconds > 0.3 || this.overspeedIncidents > 0) {
      const speedDeduct = Math.min(
        25,
        Math.round(this.overspeedIncidents * 3 + this.overspeedSeconds * 1.8)
      );
      speedScore = Math.max(0, 25 - speedDeduct);
      penalties.push({
        label: `Overspeed violation (${this.overspeedSeconds.toFixed(1)}s above limit)`,
        pointsDeducted: speedDeduct,
      });
    }

    // 3. Arrival Time / Schedule Adherence (25 points)
    const targetSec = mission ? mission.targetDurationSec : 180;
    let arrivalTimeScore = 25;
    if (missedDestination) {
      arrivalTimeScore = 5;
    } else {
      // Allow +/- 20s schedule grace window before gradual late/early deduction
      const timeDiff = Math.abs(this.elapsedJourneySec - targetSec);
      if (timeDiff > 20) {
        const timeDeduct = Math.min(20, Math.round((timeDiff - 20) * 0.25));
        arrivalTimeScore = Math.max(5, 25 - timeDeduct);
        if (timeDeduct > 0) {
          penalties.push({
            label:
              this.elapsedJourneySec > targetSec
                ? `Late arrival (+${Math.round(this.elapsedJourneySec - targetSec)}s)`
                : `Early arrival (-${Math.round(targetSec - this.elapsedJourneySec)}s)`,
            pointsDeducted: timeDeduct,
          });
        }
      }
    }

    // 4. Passenger Safety (20 points)
    let safetyScore = 20;
    if (this.doorWhileMovingViolations > 0) {
      const d = Math.min(12, this.doorWhileMovingViolations * 6);
      safetyScore -= d;
      penalties.push({
        label: `Attempted opening doors while moving (${this.doorWhileMovingViolations}x)`,
        pointsDeducted: d,
      });
    }
    if (this.tractionWithOpenDoorsViolations > 0) {
      const d = Math.min(10, this.tractionWithOpenDoorsViolations * 4);
      safetyScore -= d;
      penalties.push({
        label: `Applied traction before doors closed (${this.tractionWithOpenDoorsViolations}x)`,
        pointsDeducted: d,
      });
    }
    if (this.emergencyBrakeActivations > 0) {
      const d = Math.min(10, this.emergencyBrakeActivations * 5);
      safetyScore -= d;
      penalties.push({
        label: `Emergency brake passenger jolt (${this.emergencyBrakeActivations}x)`,
        pointsDeducted: d,
      });
    }
    safetyScore = Math.max(0, safetyScore);

    const finalScore = Math.max(
      0,
      Math.min(100, stoppingScore + speedScore + arrivalTimeScore + safetyScore)
    );

    let driverRating = 'TRAINEE OPERATOR';
    if (missedDestination) {
      driverRating = 'STATION OVERSHOOT • RETRY REQUIRED';
    } else if (finalScore >= 92) {
      driverRating = 'PLATINUM MASTER CAPTAIN';
    } else if (finalScore >= 80) {
      driverRating = 'GOLD SENIOR DRIVER';
    } else if (finalScore >= 65) {
      driverRating = 'SILVER CERTIFIED DRIVER';
    } else if (finalScore >= 45) {
      driverRating = 'JUNIOR LINE OPERATOR';
    }

    return {
      finalScore,
      driverRating,
      stoppingScore,
      speedScore,
      arrivalTimeScore,
      safetyScore,
      journeyDurationSec: this.elapsedJourneySec,
      targetDurationSec: targetSec,
      maxSpeedKmh: peakSpeedKmh,
      finalStoppingErrorMetres: finalStopError,
      missedDestination,
      passengersHandled,
      penalties,
    };
  }
}
