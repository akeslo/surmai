import dayjs from 'dayjs';
import { useState } from 'react';

import { dayNotesByDay } from '@src/lib/dayNotes.ts';
import { tripDays } from '@src/lib/tripPhase.ts';

import type { TripTimeline } from '@src/components/trip/areas/useTripTimeline.ts';
import type { Trip } from '@src/types/trips.ts';

const KEY = 'YYYY-MM-DD';

/**
 * The days a trip shows, and the one that is open. Until somebody picks one it
 * follows the clock: today while the trip is under way, else an overview.
 */
export const useTripDays = (trip: Trip, { moments, phase, today, lists }: TripTimeline) => {
  const [chosen, setChosen] = useState<{ day?: string }>();
  const notes = dayNotesByDay(lists.items);
  const inTrip = tripDays(trip).map((day) => day.format(KEY));
  // Something dated outside the trip shows as well, on a day of its own
  const all = [...new Set([...inTrip, ...moments.map(({ day }) => day), ...Object.keys(notes)])].sort();
  const home = phase === 'during' && all.includes(today) ? today : undefined;
  const day = chosen ? chosen.day : home;
  const index = day ? all.indexOf(day) : -1;
  const first = home ? 0 : -1;

  const select = (next?: string) => setChosen(next === home ? undefined : { day: next });
  return {
    all,
    inTrip,
    notes,
    home,
    day,
    index,
    isChosen: !!chosen,
    hasPrevious: index > first,
    hasNext: index < all.length - 1,
    select,
    step: (by: 1 | -1) => {
      const at = index + by;
      if (at >= first && at < all.length) select(at < 0 ? undefined : all[at]);
    },
    reset: () => setChosen(undefined),
    /** The day after one, whether or not the trip still runs then */
    after: (from: string) => dayjs(from).add(1, 'day').format(KEY),
  };
};

export type TripDays = ReturnType<typeof useTripDays>;
