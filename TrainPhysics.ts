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
