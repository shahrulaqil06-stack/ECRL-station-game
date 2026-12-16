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
  id: string;
  number: number;
  title: string;
  subtitle: string;
  routeId: string;
  departureStationId: string;
  destinationStationId: string;
  intermediateStationIds: string[];
  /** Target journey duration in seconds (excluding initial boarding) */
  targetDurationSec: number;
  weather: 'sunny' | 'mist' | 'rain';
  maxSpeedKmh: number;
  briefing: string;
}

export interface RouteConfig {
  id: string;
  name: string;
  region: string;
  disclaimer: string;
  defaultMaxSpeedKmh: number;
  stations: StationConfig[];
  zones: TrackZoneConfig[];
}

/**
 * Editable illustrative route and station configuration.
 * Note: Distances, alignments, and schedules are simplified simulation values
 * created for gameplay and do not represent official ECRL operational data.
 */
export const EAST_COAST_ROUTE: RouteConfig = {
  id: 'kelantan-coastal-corridor',
  name: 'Kelantan Coastal Viaduct Corridor (Illustrative)',
  region: 'Kelantan Sector • Simulation Prototype Route',
  disclaimer:
    'Illustrative simulation route & station parameters. Not official Malaysia Rail Link (MRL) / ECRL operational data.',
  defaultMaxSpeedKmh: 160,
  stations: [
    {
      id: 'kota-bharu',
      name: 'Kota Bharu',
      code: 'KBH',
      stateName: 'Kelantan',
      trackDistance: 300,
      platformLength: 185,
      stoppingTolerance: 16,
      perfectTolerance: 1.5,
      waitingPassengers: 10,
      alightingPassengers: 0,
      platformSide: 'left',
    },
    {
      id: 'wakaf-bharu',
      name: 'Wakaf Bharu',
      code: 'WKB',
      stateName: 'Kelantan',
      trackDistance: 2700,
      platformLength: 185,
      stoppingTolerance: 16,
      perfectTolerance: 1.5,
      waitingPassengers: 12,
      alightingPassengers: 8,
      platformSide: 'left',
    },
    {
      id: 'pasir-puteh',
      name: 'Pasir Puteh',
      code: 'PSP',
      stateName: 'Kelantan',
      trackDistance: 8100,
      platformLength: 185,
      stoppingTolerance: 16,
      perfectTolerance: 1.5,
      waitingPassengers: 14,
      alightingPassengers: 10,
      platformSide: 'left',
    },
  ],
  zones: [
    {
      startDistance: -400,
      endDistance: 520,
      type: 'station',
      label: 'Kota Bharu Elevated Station',
      speedLimitKmh: 160,
    },
    {
      startDistance: 520,
      endDistance: 1150,
      type: 'viaduct',
      label: 'Kota Bharu Concrete Viaduct',
      speedLimitKmh: 160,
    },
    {
      startDistance: 1150,
      endDistance: 1650,
      type: 'bridge',
      label: 'Sungai Kelantan Railway Bridge',
      speedLimitKmh: 160,
    },
    {
      startDistance: 1650,
      endDistance: 2480,
      type: 'ground',
      label: 'Kampung Laut Tropical Corridor',
      speedLimitKmh: 160,
      hasVillage: true,
      hasRoadCrossing: true,
    },
    {
      startDistance: 2480,
      endDistance: 2920,
      type: 'station',
      label: 'Wakaf Bharu Station Zone',
      speedLimitKmh: 160,
    },
    {
      startDistance: 2920,
      endDistance: 4650,
      type: 'ground',
      label: 'Tumpat Palm & Rainforest Valley',
      speedLimitKmh: 160,
      hasVillage: true,
    },
    {
      startDistance: 4650,
      endDistance: 5600,
      type: 'tunnel',
      label: 'Bukit Bakar Limestone Tunnel',
      speedLimitKmh: 140,
    },
    {
      startDistance: 5600,
      endDistance: 6350,
      type: 'bridge',
      label: 'Semerak River Viaduct Span',
      speedLimitKmh: 160,
    },
    {
      startDistance: 6350,
      endDistance: 7880,
      type: 'viaduct',
      label: 'Pasir Puteh Elevated Corridor',
      speedLimitKmh: 160,
    },
    {
      startDistance: 7880,
      endDistance: 8400,
      type: 'station',
      label: 'Pasir Puteh Station Zone',
      speedLimitKmh: 160,
    },
  ],
};

export const CAREER_MISSIONS: MissionConfig[] = [
  {
    id: 'mission-1-inaugural',
    number: 1,
    title: 'Inaugural East Coast Service',
    subtitle: 'Kota Bharu → Wakaf Bharu (2.4 km)',
    routeId: EAST_COAST_ROUTE.id,
    departureStationId: 'kota-bharu',
    destinationStationId: 'wakaf-bharu',
    intermediateStationIds: [],
    targetDurationSec: 95,
    weather: 'sunny',
    maxSpeedKmh: 160,
    briefing:
      'Operate the 6-car ECRL EMU from Kota Bharu across the elevated viaduct, Sungai Kelantan bridge, and Kampung Laut corridor. Manage momentum and execute a precision platform stop at Wakaf Bharu.',
  },
  {
    id: 'mission-2-tunnel-express',
    number: 2,
    title: 'Limestone Tunnel Express',
    subtitle: 'Wakaf Bharu → Pasir Puteh (5.4 km)',
    routeId: EAST_COAST_ROUTE.id,
    departureStationId: 'wakaf-bharu',
    destinationStationId: 'pasir-puteh',
    intermediateStationIds: [],
    targetDurationSec: 185,
    weather: 'mist',
    maxSpeedKmh: 160,
    briefing:
      'Depart Wakaf Bharu in morning tropical mist. Observe the 5 km approach milestone and 140 km/h speed limit inside Bukit Bakar Tunnel before crossing Semerak River into Pasir Puteh.',
  },
  {
    id: 'mission-3-full-corridor',
    number: 3,
    title: 'Monsoon Coastal Express',
    subtitle: 'Kota Bharu → Wakaf Bharu → Pasir Puteh (7.8 km)',
    routeId: EAST_COAST_ROUTE.id,
    departureStationId: 'kota-bharu',
    destinationStationId: 'pasir-puteh',
    intermediateStationIds: ['wakaf-bharu'],
    targetDurationSec: 285,
    weather: 'rain',
    maxSpeedKmh: 160,
    briefing:
      'Complete the full multi-station coastal service under tropical monsoon rain. Complete passenger boarding at Wakaf Bharu before continuing to final termination at Pasir Puteh.',
  },
];

export const ANNOUNCEMENT_TEMPLATES = {
  departure: (nextStationName: string) =>
    `Ladies and gentlemen, welcome aboard the East Coast Rail Link. Our next station is ${nextStationName}.`,
  approaching: (stationName: string) =>
    `Attention please. We are approaching ${stationName} Station. Please prepare your belongings.`,
  arrival: (stationName: string) =>
    `We have arrived at ${stationName} Station. Please mind your step when leaving the train.`,
};
