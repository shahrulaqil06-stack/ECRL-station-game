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
