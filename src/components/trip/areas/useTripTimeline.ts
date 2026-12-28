import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useNow } from '@src/components/trip/areas/useNow.ts';
import { useTripLists } from '@src/components/trip/notes/useTripLists.ts';
import { listActivities, listLodgings, listTransportations } from '@src/lib/api';
import { useLiveFlights } from '@src/lib/hooks/useFlightStatus.ts';
import { stayColors, tripNights } from '@src/lib/sleepStrip.ts';
import { tripMoments, tripNow, whatIsNext } from '@src/lib/tripMoments.ts';

import type { Activity, Lodging, Transportation, Trip } from '@src/types/trips.ts';

/**
 * Everything the areas of a trip show about its bookings: the moments in
 * order, what is next, and where the nights are spent. The bookings are read
 * under the same keys as everywhere else, so they are loaded once and work
 * offline.
 */
export const useTripTimeline = (trip: Trip) => {
  const now = useNow();
  const { data: transportations } = useQuery<Transportation[]>({
    queryKey: ['listTransportations', trip.id],
    queryFn: () => listTransportations(trip.id),
  });
  const { data: lodgings } = useQuery<Lodging[]>({
    queryKey: ['listLodgings', trip.id],
    queryFn: () => listLodgings(trip.id),
  });
  const { data: activities } = useQuery<Activity[]>({
    queryKey: ['listActivities', trip.id],
    queryFn: () => listActivities(trip.id),
  });
  const lists = useTripLists(trip.id);
  const live = useLiveFlights(transportations);

  const booked = useMemo(
    () => ({
      moments: tripMoments(transportations, lodgings, activities),
      nights: tripNights(trip, lodgings, transportations),
      colors: stayColors(lodgings || []),
    }),
    [trip, transportations, lodgings, activities]
  );
  const next = whatIsNext(booked.moments, now, live);
  const { phase, today } = tripNow(trip, booked.moments, now, next.lead);

  return {
    ...booked,
    ...next,
    now,
    live,
    phase,
    today,
    lists,
    transportations,
    lodgings,
    activities,
    loaded: !!transportations && !!lodgings && !!activities,
  };
};

export type TripTimeline = ReturnType<typeof useTripTimeline>;
