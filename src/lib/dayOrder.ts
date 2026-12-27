import dayjs from 'dayjs';

import { distanceInMeters } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { isUntimed } from '@src/lib/untimed.ts';

import type { BookingEnd } from '@src/lib/untimed.ts';
import type { Activity, Lodging, Transportation } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

/*
  Where the entries of a day stand in it. The time stored for an entry without
  one is a placeholder, midnight or a minute before the next (see untimed.ts),
  and says nothing about when it happens. So such an entry stands next to the
  journey it belongs to, when there is one: a ride from the airport after the
  flight that lands there, a ride to the airport before the one that leaves.
*/

const STEP = 1;
/** Closer together than this, two places are the same for a journey: airports are large. */
const SAME_PLACE = 5_000;

const isKeptCar = ({ type }: Transportation) => type === 'rental_car' || type === 'parking';
const on = (date: string | undefined, day: Dayjs) => !!date && dayjs(date).isSame(day, 'day');

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const holds = (text: string, words: string) => ` ${text} `.includes(` ${words} `);

/** "Airport" in the languages of the app, for a ride that says no more than that */
const AIRPORT = /\b(airport|aeroport|aeropuerto|aeroporto|flughafen|luchthaven)\b/;

type Side = 'origin' | 'destination';
type PlaceDetails = { name?: string; iataCode?: string; latitude?: string | number; longitude?: string | number };

const detailsOf = (journey: Transportation, side: Side) => {
  const place = journey.metadata?.[side] as unknown;
  return (place && typeof place === 'object' ? place : {}) as PlaceDetails;
};

const pointOf = ({ latitude, longitude }: PlaceDetails): [number, number] | undefined => {
  const point: [number, number] = [Number(latitude || NaN), Number(longitude || NaN)];
  return point.every(Number.isFinite) ? point : undefined;
};

/** How surely an end of a ride is at an end of another journey, from 0 for not at all. */
const samePlace = (ride: Transportation, rideSide: Side, journey: Transportation, side: Side): number => {
  const place = detailsOf(ride, rideSide);
  const address = ride.metadata?.[`${rideSide}Address`];
  const texts = [ride[rideSide], place.name, typeof address === 'string' ? address : undefined]
    .map((text) => fold(text || ''))
    .filter((text) => text !== '');
  const station = detailsOf(journey, side);

  const from = pointOf(place);
  const to = pointOf(station);
  if (from && to && distanceInMeters(from, to) < SAME_PLACE) return 3;

  const names = [journey[side], station.iataCode, station.name].map((text) => fold(text || '')).filter((text) => text.length > 2);
  if (texts.some((text) => names.some((name) => holds(text, name)))) return 3;
  if (journey.type !== 'flight') return 0;
  // "Springfield" for "Springfield International Airport"
  if (texts.some((text) => text.length > 3 && names.some((name) => holds(name, text) && !AIRPORT.test(text)))) return 2;
  return texts.some((text) => AIRPORT.test(text)) ? 1 : 0;
};

type Moment = { leaves?: number; lands?: number };

/** When a journey leaves and lands on a day, as the clocks there show it. */
const momentsOf = (journey: Transportation, day: Dayjs, unknown: number): Moment => {
  const at = (date: string, end: BookingEnd) => (isUntimed(journey, end) ? unknown : dayjs(date).valueOf());
  const leaves = on(journey.departureTime, day) ? at(journey.departureTime, 'start') : undefined;
  let lands = on(journey.arrivalTime, day) ? at(journey.arrivalTime, 'end') : undefined;
  if (lands !== undefined && leaves !== undefined) {
    // It stands in the day where it leaves, which clocks can show as later
    // than its arrival. What comes after it has to come after both.
    lands = isUntimed(journey, 'end') ? leaves : Math.max(leaves, lands);
  }
  return { leaves, lands };
};

/** The entry, seen as the end of it that is on the day. */
export type DayEntry =
  | { kind: 'transportation'; entry: Transportation; end?: BookingEnd }
  | { kind: 'lodging'; entry: Lodging; end?: BookingEnd }
  | { kind: 'activity'; entry: Activity; end?: BookingEnd };

const endOn = ({ kind, entry, end }: DayEntry, day: Dayjs): BookingEnd => {
  if (end) return end;
  if (kind === 'activity') return 'start';
  const [start, last] =
    kind === 'transportation' ? [entry.departureTime, entry.arrivalTime] : [entry.startDate, entry.endDate];
  return on(start, day) || !on(last, day) ? 'start' : 'end';
};

/**
 * Where an entry stands in a day, in milliseconds on the clock there. With a
 * time that is its time. Without one it is next to the journey it belongs to,
 * else at the end of the day's plans; a stay or a car begins after those and
 * ends before them.
 */
export const placeInDay = (item: DayEntry, day: Dayjs, journeys: Transportation[]): number => {
  const { kind, entry } = item;
  const end = endOn(item, day);
  const last = day.endOf('day').valueOf();
  const [start, finish] =
    kind === 'transportation' ? [entry.departureTime, entry.arrivalTime] : [entry.startDate, entry.endDate];
  if (!isUntimed(entry, end)) return dayjs((end === 'start' ? start : finish) || start).valueOf();

  const afterPlans = last - 10 * STEP;
  const isStay = kind === 'lodging' || (kind === 'transportation' && isKeptCar(entry));
  // A parked car is left before the journey and fetched after it, unlike a rental
  const parked = kind === 'transportation' && entry.type === 'parking';
  const begins = parked ? end === 'end' : end === 'start';
  const fallback = !isStay ? afterPlans : begins ? last : day.startOf('day').valueOf();
  if (kind !== 'transportation') return fallback;

  // One end with a time says more than anything else
  if (!isStay && end === 'start' && on(finish, day) && !isUntimed(entry, 'end')) return dayjs(finish).valueOf() - STEP;
  // A flight or a train is what other entries stand next to
  if (entry.type === 'flight') return afterPlans;

  const fetched = isStay ? begins : end === 'start';
  const brought = !isStay || !begins;
  const rideSide = { from: 'origin', to: parked ? 'origin' : 'destination' } as const;
  const matches = journeys
    .filter((journey) => journey.id !== entry.id && !isKeptCar(journey))
    // Two rides without a time cannot stand next to each other
    .filter((journey) => journey.type === 'flight' || !journey.untimed?.length)
    .flatMap((journey) => {
      const { leaves, lands } = momentsOf(journey, day, afterPlans - 5 * STEP);
      return [
        fetched && lands !== undefined && { sure: samePlace(entry, rideSide.from, journey, 'destination'), after: true, at: lands },
        brought && leaves !== undefined && { sure: samePlace(entry, rideSide.to, journey, 'origin'), after: false, at: leaves },
      ];
    })
    .filter((match) => !!match && match.sure > 0) as { sure: number; after: boolean; at: number }[];
  // The surest, then a landing, then the last landing or the first take-off
  matches.sort(
    (a, b) => b.sure - a.sure || Number(b.after) - Number(a.after) || (a.after ? b.at - a.at : a.at - b.at)
  );
  const match = matches[0];
  return match ? match.at + (match.after ? STEP : -STEP) : fallback;
};
