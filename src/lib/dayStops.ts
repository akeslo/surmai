import dayjs from 'dayjs';

import { distanceInMeters } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { positionOf, toLatLng, transportationName } from '@src/components/trip/map/tripMapData.ts';

import type { ItineraryDay } from '@src/components/trip/itinerary/helper.ts';
import type { LatLng } from '@src/components/trip/map/tripMapData.ts';
import type { Activity, Lodging, Transportation } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export type DayStop = { key: string; entryId: string; name: string; position: LatLng };

export type DayStops = {
  /**
   * The stops in order. A flight or another journey splits them, since it
   * brings people from the end of one part to the start of the next.
   */
  parts: DayStop[][];
  /** Entries that are left out, because where they are is not known exactly */
  unknown: { entryId: string; name: string }[];
};

/** Two stops closer together than this are one place, such as a hotel and its restaurant. */
const SAME_PLACE = 30;

const isKeptCar = ({ type }: Transportation) => type === 'rental_car' || type === 'parking';
const airportName = (place: unknown, fallback: string | undefined) => {
  const { name, iataCode } = (place || {}) as { name?: string; iataCode?: string };
  return iataCode || name || fallback || '';
};

/** Where a day leads, from the place the night before was spent at to the one for the next night. */
export const stopsOfDay = ({ day, lines }: ItineraryDay): DayStops => {
  const parts: DayStop[][] = [[]];
  const unknown = new Map<string, string>();
  const on = (date: string | Dayjs | undefined) => !!date && dayjs(date).isSame(day, 'day');
  const last = () => parts[parts.length - 1];

  const stopFor = (entryId: string, name: string, metadata: { [key: string]: unknown } | null | undefined, at: string) => {
    const where = positionOf(metadata);
    if (!where || where.approximate) {
      unknown.set(entryId, name);
      return undefined;
    }
    return { key: `${entryId}-${at}`, entryId, name, position: where.position };
  };
  const add = (stop: DayStop | undefined) => stop && last().push(stop);

  const beds = { before: undefined as DayStop | undefined, after: undefined as DayStop | undefined };
  for (const line of lines) {
    if (line.itineraryType === 'transportation') {
      const journey = line as Transportation;
      const metadata = journey.metadata || {};
      if (isKeptCar(journey)) {
        add(stopFor(journey.id, transportationName(journey), metadata, 'car'));
        continue;
      }
      const from = toLatLng(metadata.origin);
      const to = toLatLng(metadata.destination);
      if (on(journey.departureTime) && from) {
        add({ key: `${journey.id}-from`, entryId: journey.id, name: airportName(metadata.origin, journey.origin), position: from });
      }
      parts.push([]);
      if (on(journey.arrivalTime) && to) {
        add({ key: `${journey.id}-to`, entryId: journey.id, name: airportName(metadata.destination, journey.destination), position: to });
      }
    } else if (line.itineraryType === 'lodging') {
      const lodging = line as Lodging;
      const at = (when: string) => stopFor(lodging.id, lodging.name, lodging.metadata, when);
      const starts = on(lodging.startDate);
      const ends = on(lodging.endDate);
      if (starts || ends) add(at('stay'));
      if (!starts) beds.before = beds.before || at('morning');
      if (!ends) beds.after = at('night');
    } else {
      const activity = line as Activity;
      if (on(activity.startDate)) add(stopFor(activity.id, activity.name, activity.metadata, 'visit'));
    }
  }
  if (beds.before) parts[0].unshift(beds.before);
  if (beds.after) add(beds.after);

  return {
    parts: parts
      .map((stops) =>
        stops.filter((stop, index) => index === 0 || distanceInMeters(stops[index - 1].position, stop.position) > SAME_PLACE)
      )
      .filter((stops) => stops.length > 0),
    unknown: [...unknown].map(([entryId, name]) => ({ entryId, name })),
  };
};

/** Countries whose road signs are in miles */
const IN_MILES = new Set(['US', 'GB', 'LR', 'MM', 'PR']);

/** "3.2 km" or "2 mi", as people write distances where the browser is from. */
export const formatDistance = (meters: number, locale: string): string => {
  let region: string | undefined;
  try {
    region = new Intl.Locale(locale).region;
  } catch {
    region = undefined;
  }
  const inMiles = !!region && IN_MILES.has(region);
  const distance = meters / (inMiles ? 1609.344 : 1000);
  if (!inMiles && distance < 1) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  const digits = distance < 10 ? 1 : 0;
  return `${distance.toLocaleString(locale, { maximumFractionDigits: digits })} ${inMiles ? 'mi' : 'km'}`;
};

/** Whole minutes, at least one, split into hours when there are any. */
export const splitDuration = (seconds: number) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
};
