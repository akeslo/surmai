import { useQueries, useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { getFlightStatus } from '@src/lib/api';
import { liveFlight } from '@src/lib/flightStatus.ts';

import type { FlightStatus } from '@src/lib/api';
import type { LiveFlights } from '@src/lib/tripMoments.ts';
import type { Transportation } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

/** How often a flight's status is asked for again while it is on screen. */
export const FLIGHT_STATUS_REFRESH = 10 * 60 * 1000;

/** The same for a flight whose aircraft is followed, which moves. The server decides when to ask for more. */
export const FLIGHT_POSITION_REFRESH = 60 * 1000;

/**
 * Whether today could be a day the flight flies. Times on trips are the local
 * time at the airport marked UTC, so their UTC date is the local date there;
 * a day either side covers time zones, and the server decides exactly.
 */
export const mayBeFlightDay = (
  transportation: Pick<Transportation, 'departureTime' | 'arrivalTime'>,
  now: Dayjs = dayjs()
) => {
  if (!transportation.departureTime) return false;
  const leaves = dayjs.utc(transportation.departureTime).format('YYYY-MM-DD');
  const lands = dayjs.utc(transportation.arrivalTime || transportation.departureTime).format('YYYY-MM-DD');
  const yesterday = now.subtract(1, 'day').format('YYYY-MM-DD');
  const tomorrow = now.add(1, 'day').format('YYYY-MM-DD');
  return leaves <= tomorrow && lands >= yesterday;
};

/** The same for a flight in the air whose position has a price: the server asks for it no more often. */
export const FLIGHT_PAID_POSITION_REFRESH = 5 * 60 * 1000;

const refreshEvery = (status: FlightStatus | null | undefined) => {
  if (status?.estimated && status.status !== 'landed') return FLIGHT_POSITION_REFRESH;
  return status?.status === 'departed' || status?.status === 'diverted'
    ? FLIGHT_PAID_POSITION_REFRESH
    : FLIGHT_STATUS_REFRESH;
};

const canHaveStatus = (transportation: Transportation, offline?: boolean) =>
  transportation.type === 'flight' &&
  !!transportation.metadata?.flightNumber &&
  !!transportation.id &&
  !offline &&
  mayBeFlightDay(transportation);

const flightStatusQuery = (transportation: Transportation) => ({
  queryKey: ['flightStatus', transportation.id],
  queryFn: () => getFlightStatus(transportation.id),
  staleTime: ({ state }: { state: { data?: FlightStatus | null } }) => refreshEvery(state.data) / 2,
  refetchInterval: ({ state }: { state: { data?: FlightStatus | null } }) => refreshEvery(state.data),
  retry: false,
});

/** The live status of a flight on the days it flies, kept fresh while it shows. */
export const useFlightStatus = (transportation: Transportation) => {
  const { offline } = useSurmaiContext();
  const enabled = canHaveStatus(transportation, offline);
  const { data } = useQuery({ ...flightStatusQuery(transportation), enabled });
  return enabled ? data || null : null;
};

/** Where the flights of a trip that fly around now stand, by their ids. The same answers as useFlightStatus gives. */
export const useLiveFlights = (transportations: Transportation[] = []): LiveFlights => {
  const { offline } = useSurmaiContext();
  const flights = transportations.filter((entry) => canHaveStatus(entry, offline));
  const results = useQueries({ queries: flights.map(flightStatusQuery) });
  return Object.fromEntries(flights.map((flight, index) => [flight.id, liveFlight(flight, results[index].data)]));
};
