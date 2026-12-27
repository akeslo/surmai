import dayjs from 'dayjs';

import { distanceInMeters, explorableDestinations } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { toLocation } from '@src/lib/api/pocketbase/placeSearch.ts';
import { fakeAsUtcString } from '@src/lib/time.ts';
import { placeholderTime } from '@src/lib/untimed.ts';

import type { FoundPlace } from '@src/lib/api';
import type { BookingEnd } from '@src/lib/untimed.ts';
import type { Place, Trip } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

/** Farther from every destination than this, a place is not in one of them. */
const IN_REACH = 150_000;

/**
 * The destination a place belongs to, which gives it its time zone, or the
 * place itself when none is near.
 */
export const destinationOf = (found: FoundPlace, trip: Pick<Trip, 'destinations'>): Partial<Place> => {
  const near = explorableDestinations(trip as Trip)
    .map((destination) => ({
      destination,
      distance: distanceInMeters(
        [Number(destination.latitude), Number(destination.longitude)],
        [found.latitude, found.longitude]
      ),
    }))
    .sort((a, b) => a.distance - b.distance)[0];
  if (near && near.distance <= IN_REACH) return near.destination;
  return {
    id: found.id,
    name: found.name,
    latitude: String(found.latitude),
    longitude: String(found.longitude),
  };
};

/** The activity or restaurant saved for a place on a day, without a time until somebody gives it one. */
export const entryFromFound = (found: FoundPlace, trip: Trip, day: Dayjs) => {
  const untimed: BookingEnd[] = ['start', 'end'];
  const at = dayjs(day).format('YYYY-MM-DDTHH:mm:ss');
  return {
    name: found.name,
    address: found.address || found.name,
    startDate: fakeAsUtcString(placeholderTime(at, 'start', untimed)),
    ...(found.food ? { type: 'restaurant' } : { endDate: fakeAsUtcString(placeholderTime(at, 'end', untimed)) }),
    untimed,
    metadata: { place: destinationOf(found, trip), location: toLocation(found) },
  };
};
