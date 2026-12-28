import { useQueries } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';

import {
  buildActivitiesIndex,
  buildLodgingIndex,
  buildTransportationIndex,
  itineraryDays,
} from '@src/components/trip/itinerary/helper.ts';
import { findDayRoute } from '@src/lib/api';
import { stopsOfDay } from '@src/lib/dayStops.ts';

import type { TravelMode } from '@src/lib/api';
import type { Activity, Lodging, Transportation, Trip } from '@src/types/trips.ts';

/**
 * One day of the trip on the map: its stops in order, and the way between
 * them. The way is only asked for once somebody wants it, since that sends the
 * stops' coordinates to a server on the internet.
 */
export const useDayPlan = (
  trip: Trip,
  entries: { transportations?: Transportation[]; lodgings?: Lodging[]; activities?: Activity[] },
  /** The day to show, when something else than the map's own list decides it */
  shownDay?: string
) => {
  const { transportations, lodgings, activities } = entries;
  const [dayKey, setDayKey] = useState<string>();
  const [mode, setMode] = useState<TravelMode>('car');
  // The day the way was asked for. Another day has to be asked for again.
  const [askedFor, setAskedFor] = useState<string>();

  const days = useMemo(
    () =>
      itineraryDays(
        trip,
        buildTransportationIndex(transportations || []),
        buildLodgingIndex(lodgings || []),
        buildActivitiesIndex(activities || [])
      )
        .map((day) => ({ key: day.day.format('YYYY-MM-DD'), day: day.day, ...stopsOfDay(day) }))
        .filter((day) => day.parts.length > 0 || day.unknown.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [transportations, lodgings, activities, trip.startDate, trip.endDate]
  );
  const chosen = days.find((day) => day.key === (shownDay || dayKey));
  const asked = !!chosen && askedFor === chosen.key;

  const routes = useQueries({
    queries: (chosen?.parts || []).map((stops) => ({
      queryKey: ['dayRoute', trip.id, mode, stops.map((stop) => stop.position)],
      queryFn: () =>
        findDayRoute(
          trip.id,
          mode,
          stops.map((stop) => stop.position)
        ),
      enabled: asked && stops.length > 1,
      staleTime: Infinity,
      retry: false,
    })),
  });

  return {
    days,
    chosen,
    choose: (key: string | null) => setDayKey(key || undefined),
    today: days.find((day) => day.day.isSame(dayjs(), 'day'))?.key,
    mode,
    setMode,
    asked,
    ask: () => chosen && setAskedFor(chosen.key),
    canAsk: !!chosen?.parts.some((stops) => stops.length > 1),
    routes,
  };
};

export type DayPlan = ReturnType<typeof useDayPlan>;
