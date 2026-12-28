import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { Airline, Airport } from '@src/types/trips.ts';

export type FlightRoute = {
  callsign: string;
  callsign_icao: string;
  callsign_iata: string;
  airline: Airline;
  origin: Airport;
  destination: Airport;
};

export const getFlightRoute = (flightNumber: string): Promise<FlightRoute> => {
  const sanitizedFlightNumber = flightNumber.replace(/\s/g, '').toUpperCase();
  if (sanitizedFlightNumber === '') {
    return Promise.reject('Invalid Flight Number');
  }

  // /api/surmai/flight-route/{flightNumber}

  return pb.send(`/api/surmai/flight-route/${sanitizedFlightNumber}`, {
    method: 'GET',
    signal: AbortSignal.timeout(5 * 60 * 1000),
  });
};

export type FlightStatusState = 'scheduled' | 'delayed' | 'departed' | 'landed' | 'cancelled' | 'diverted' | 'unknown';

/** Where an aircraft was last heard. */
export type FlightPosition = {
  latitude: number;
  longitude: number;
  altitudeFeet: number;
  onGround: boolean;
  speedKnots: number;
  heading: number;
  seenAt: string;
  /** Nobody heard it there: the provider worked it out from the course */
  projected?: boolean;
};

/** Where a flight stands on the day it flies, from the flight provider. Times are UTC. */
export type FlightStatus = {
  status: FlightStatusState;
  departureGate?: string;
  departureTerminal?: string;
  arrivalGate?: string;
  arrivalTerminal?: string;
  baggageClaim?: string;
  /** Minutes late; negative when early */
  departureDelayMinutes: number;
  arrivalDelayMinutes: number;
  scheduledDeparture?: string;
  estimatedDeparture?: string;
  actualDeparture?: string;
  scheduledArrival?: string;
  estimatedArrival?: string;
  actualArrival?: string;
  position?: FlightPosition;
  /** Worked out from where the aircraft is; no airline or airport said it */
  estimated?: boolean;
  /** Who to credit */
  source?: string;
  checkedAt: string;
  /** The provider has no answer now: this is what it said at checkedAt, or nothing when unknown */
  noLiveData?: boolean;
};

/**
 * The live status of a flight on a trip, or null when there is none: not its
 * day, no flight number, or no flight provider with live data.
 */
export const getFlightStatus = async (transportationId: string): Promise<FlightStatus | null> => {
  const status = await pb.send<FlightStatus | Record<string, never>>(
    `/api/surmai/transportations/${encodeURIComponent(transportationId)}/flight-status`,
    { method: 'GET' }
  );
  return status && 'status' in status ? (status as FlightStatus) : null;
};
