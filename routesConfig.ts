export interface StationConfig {
  id: string;
  name: string;
  code: string;
  stateName: string;
  /** Track coordinate of the 6-car front cab stopping marker (in metres) */
  trackDistance: number;
  /** Usable platform length (in metres) */
  platformLength: number;
  /** Maximum +/- distance (in metres) around trackDistance considered valid station stop */
  stoppingTolerance: number;
  /** Ideal +/- distance (in metres) for maximum stopping score */
  perfectTolerance: number;
  /** Number of passengers waiting on the platform to board */
  waitingPassengers: number;
  /** Number of onboard passengers alighting at this station */
  alightingPassengers: number;
  /** Side of platform relative to direction of travel */
  platformSide: 'left' | 'right';
}
export type InfrastructureType = 'station' | 'viaduct' | 'ground' | 'bridge' | 'tunnel';
export interface TrackZoneConfig {
  startDistance: number;
  endDistance: number;
  type: InfrastructureType;
  label?: string;
  speedLimitKmh: number;
  hasVillage?: boolean;
  hasRoadCrossing?: boolean;
}
export interface MissionConfig {
