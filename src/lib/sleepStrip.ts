import dayjs from 'dayjs';

import { distanceInMeters } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { tripDays } from '@src/lib/tripPhase.ts';

import type { Lodging, Transportation, Trip } from '@src/types/trips.ts';

/*
  Where each night of a trip is spent, for the strip of days: runs of nights in
  the same place, nights on the way, and nights without a place.
*/

const KEY = 'YYYY-MM-DD';
const dayOf = (date: string) => dayjs(date).format(KEY);
const dayAfter = (day: string) => dayjs(day).add(1, 'day').format(KEY);

export type Night = {
  /** The day the night begins on, YYYY-MM-DD */
  day: string;
  /** Every stay that covers it; the first is where it is spent */
  stays: Lodging[];
  /** Spent on a journey, such as an overnight flight */
  travelling: boolean;
};

/**
 * The stays that cover a night. With more than one, the one that began last
 * comes first, then the one that ends first: a night away in the middle of a
 * long rental is spent away.
 */
export const staysOn = (lodgings: Lodging[], day: string) =>
  lodgings
    .filter((stay) => dayOf(stay.startDate) <= day && day < dayOf(stay.endDate))
    .sort(
      (a, b) =>
        dayOf(b.startDate).localeCompare(dayOf(a.startDate)) ||
        dayOf(a.endDate).localeCompare(dayOf(b.endDate)) ||
        a.id.localeCompare(b.id)
    );

const isJourney = ({ type }: Transportation) => type !== 'parking' && type !== 'rental_car';

export const tripNights = (
  trip: Pick<Trip, 'startDate' | 'endDate'>,
  lodgings: Lodging[] = [],
  transportations: Transportation[] = []
): Night[] =>
  tripDays(trip)
    .slice(0, -1)
    .map((date) => {
      const day = date.format(KEY);
      return {
        day,
        stays: staysOn(lodgings, day),
        travelling: transportations.some(
          (entry) => isJourney(entry) && dayOf(entry.departureTime) === day && dayOf(entry.arrivalTime) > day
        ),
      };
    });

/** How many nights need a place, and how many have one. */
export const nightCount = (nights: Night[]) => {
  const needed = nights.filter((night) => night.stays.length > 0 || !night.travelling);
  return { covered: needed.filter((night) => night.stays.length > 0).length, needed: needed.length };
};

/** Tells one place from another; two bookings of the same place are one. */
export const stayKey = ({ name, address }: Pick<Lodging, 'name' | 'address'>) =>
  `${name}|${address || ''}`.trim().toLowerCase();

/** A colour number for each place, in the order they are first slept in. */
export const stayColors = (lodgings: Lodging[]): Map<string, number> => {
  const inOrder = [...lodgings].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
  const colors = new Map<string, number>();
  inOrder.forEach((stay) => {
    if (!colors.has(stayKey(stay))) colors.set(stayKey(stay), colors.size);
  });
  return colors;
};

export type SleepRun = {
  kind: 'stay' | 'gap' | 'travel';
  stay?: Lodging;
  /** The first and the last night, by the day they begin on */
  from: string;
  to: string;
  nights: number;
};

/** The nights as runs: one for each stretch in the same place, on the way, or without a place. */
export const sleepRuns = (nights: Night[]): SleepRun[] => {
  const runs: SleepRun[] = [];
  for (const night of nights) {
    const [stay] = night.stays;
    const kind = stay ? 'stay' : night.travelling ? 'travel' : 'gap';
    const last = runs.at(-1);
    const same =
      last?.kind === kind &&
      dayAfter(last.to) === night.day &&
      (!stay || (last.stay && stayKey(last.stay) === stayKey(stay)));
    if (last && same) {
      last.to = night.day;
      last.nights += 1;
    } else {
      runs.push({ kind, stay, from: night.day, to: night.day, nights: 1 });
    }
  }
  return runs;
};

/** As far as this from a destination, a stay is still in it */
const IN_TOWN = 40_000;

const pointOf = (place: unknown): [number, number] | undefined => {
  const { latitude, longitude } = (place && typeof place === 'object' ? place : {}) as Record<string, unknown>;
  const point: [number, number] = [Number(latitude || NaN), Number(longitude || NaN)];
  return point.every(Number.isFinite) ? point : undefined;
};

/**
 * The town of a stay: the destination it was saved with, or the one it is in.
 * An address is not taken apart to guess it.
 */
export const townOf = (stay: Lodging, trip: Pick<Trip, 'destinations'>): string | undefined => {
  const destinations = trip.destinations || [];
  const at = pointOf(stay.metadata?.location) || pointOf(stay.metadata?.place);
  const nearest = destinations
    .flatMap((destination) => {
      const point = pointOf(destination);
      return at && point ? [{ name: destination.name, distance: distanceInMeters(at, point) }] : [];
    })
    .sort((a, b) => a.distance - b.distance)[0];
  if (nearest && nearest.distance <= IN_TOWN) return nearest.name;
  const saved = stay.metadata?.place?.name;
  if (typeof saved === 'string' && saved) return saved;
  return undefined;
};
