import type { BookingEnd } from '@src/lib/untimed.ts';
import type { Activity, Lodging, Place, Transportation } from '@src/types/trips.ts';

export type LatLng = [number, number];

export type TripMapEntryType = 'transportation' | 'lodging' | 'activity';

/** Where a pin sits for its entry: either end of a journey, or the entry's one place. */
export type TripMapRole = 'origin' | 'destination' | 'place';

export type TripMapEntry = {
  id: string;
  entryType: TripMapEntryType;
  /** The entry's own type, such as flight, hotel or activity */
  kind: string;
  name: string;
  startTime?: string;
  endTime?: string;
  untimed?: BookingEnd[];
};

export type TripMapMarker = TripMapEntry & {
  key: string;
  role: TripMapRole;
  placeName?: string;
  position: LatLng;
  /** Only the town is known, so the pin stands in the middle of it */
  approximate?: boolean;
};

export type TripMapRoute = TripMapEntry & {
  key: string;
  from: LatLng;
  to: LatLng;
};

export type UnplacedEntry = TripMapEntry & {
  /** What has no coordinates: the whole entry, or one end of a journey */
  missing: TripMapRole | 'exact';
};

export type TripMapData = {
  markers: TripMapMarker[];
  routes: TripMapRoute[];
  unplaced: UnplacedEntry[];
};

/** Transportation types kept in one place rather than travelled between */
const SINGLE_PLACE_TRANSPORTATION = ['rental_car', 'parking'];

type Coordinates = { latitude?: unknown; longitude?: unknown };

/** Reads a latitude or longitude stored as a number or a string; undefined when it is not one. */
export const parseCoordinate = (value: unknown, limit: number): number | undefined => {
  if (value === null || value === undefined || value === '') {
    return undefined;
  }
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  if (!Number.isFinite(number) || Math.abs(number) > limit) {
    return undefined;
  }
  return number;
};

/**
 * The position of a stored place, airport or point. 0,0 is treated as missing:
 * it is what an empty form leaves behind, not where anyone stays.
 */
export const toLatLng = (place: unknown): LatLng | undefined => {
  if (!place || typeof place !== 'object') {
    return undefined;
  }
  const { latitude, longitude } = place as Coordinates;
  const lat = parseCoordinate(latitude, 90);
  const lng = parseCoordinate(longitude, 180);
  if (lat === undefined || lng === undefined || (lat === 0 && lng === 0)) {
    return undefined;
  }
  return [lat, lng];
};

/**
 * Where a booking is. An exact position was looked up for it. Without one its
 * place stands in, which is mostly the town it is in, except for a place that
 * came from the explorer.
 */
export const positionOf = (
  metadata: { [key: string]: unknown } | null | undefined
): { position: LatLng; approximate?: boolean } | undefined => {
  const exact = toLatLng(metadata?.location);
  if (exact) return { position: exact };
  const place = metadata?.place;
  const position = toLatLng(place);
  if (!position) return undefined;
  const isPlaceItself = /^(node|way|relation)\//.test(String((place as Place).id || ''));
  return isPlaceItself ? { position } : { position, approximate: true };
};

const placeName = (place: unknown, fallback?: string): string | undefined => {
  if (place && typeof place === 'object' && typeof (place as Place).name === 'string') {
    return (place as Place).name;
  }
  return typeof place === 'string' && place ? place : fallback;
};

export const transportationName = (transportation: Transportation): string => {
  const metadata = transportation.metadata || {};
  if (transportation.type === 'rental_car') {
    return metadata.rentalCompany || placeName(metadata.place) || transportation.origin;
  }
  if (transportation.type === 'parking') {
    return metadata.provider || placeName(metadata.place) || transportation.origin;
  }
  const origin = placeName(metadata.origin, transportation.origin) || '?';
  const destination = placeName(metadata.destination, transportation.destination) || '?';
  return `${origin} → ${destination}`;
};

const transportationMapData = (transportation: Transportation, data: TripMapData) => {
  const metadata = transportation.metadata || {};
  const entry: TripMapEntry = {
    id: transportation.id,
    entryType: 'transportation',
    kind: transportation.type,
    name: transportationName(transportation),
    startTime: transportation.departureTime,
    endTime: transportation.arrivalTime,
    untimed: transportation.untimed,
  };

  if (SINGLE_PLACE_TRANSPORTATION.includes(transportation.type)) {
    singlePlaceMapData(entry, metadata, data);
    return;
  }

  const from = toLatLng(metadata.origin);
  const to = toLatLng(metadata.destination);
  if (!from && !to) {
    data.unplaced.push({ ...entry, missing: 'place' });
    return;
  }
  if (from) {
    data.markers.push({
      ...entry,
      key: `${entry.id}-origin`,
      role: 'origin',
      position: from,
      placeName: placeName(metadata.origin, transportation.origin),
    });
  } else {
    data.unplaced.push({ ...entry, missing: 'origin' });
  }
  if (to) {
    data.markers.push({
      ...entry,
      key: `${entry.id}-destination`,
      role: 'destination',
      position: to,
      placeName: placeName(metadata.destination, transportation.destination),
    });
  } else {
    data.unplaced.push({ ...entry, missing: 'destination' });
  }
  if (from && to) {
    data.routes.push({ ...entry, key: `${entry.id}-route`, from, to });
  }
};

const singlePlaceMapData = (
  entry: TripMapEntry,
  metadata: { [key: string]: unknown } | null | undefined,
  data: TripMapData
) => {
  const where = positionOf(metadata);
  if (where) {
    data.markers.push({ ...entry, key: `${entry.id}-place`, role: 'place', ...where, placeName: placeName(metadata?.place) });
  } else {
    data.unplaced.push({ ...entry, missing: 'place' });
  }
};

const byStartTime = (a: TripMapEntry, b: TripMapEntry) => (a.startTime || '').localeCompare(b.startTime || '');

/** Everything a trip map shows: the pins, the lines between journey ends, and what has no coordinates. */
export const buildTripMapData = ({
  transportations = [],
  lodgings = [],
  activities = [],
}: {
  transportations?: Transportation[];
  lodgings?: Lodging[];
  activities?: Activity[];
}): TripMapData => {
  const data: TripMapData = { markers: [], routes: [], unplaced: [] };

  [...transportations].sort((a, b) => (a.departureTime || '').localeCompare(b.departureTime || '')).forEach((t) => {
    transportationMapData(t, data);
  });

  [...lodgings].sort((a, b) => (a.startDate || '').localeCompare(b.startDate || '')).forEach((lodging) => {
    singlePlaceMapData(
      {
        id: lodging.id,
        entryType: 'lodging',
        kind: lodging.type,
        name: lodging.name,
        startTime: lodging.startDate,
        endTime: lodging.endDate,
        untimed: lodging.untimed,
      },
      lodging.metadata,
      data
    );
  });

  [...activities].sort((a, b) => (a.startDate || '').localeCompare(b.startDate || '')).forEach((activity) => {
    singlePlaceMapData(
      {
        id: activity.id,
        entryType: 'activity',
        kind: activity.type || 'activity',
        name: activity.name,
        startTime: activity.startDate,
        endTime: activity.endDate,
        untimed: activity.untimed,
      },
      activity.metadata,
      data
    );
  });

  data.unplaced.sort(byStartTime);
  return data;
};

/** The south-west and north-east corners around the points, or undefined when there are none. */
export const boundsOf = (points: LatLng[]): [LatLng, LatLng] | undefined => {
  if (points.length === 0) {
    return undefined;
  }
  let [south, west] = points[0];
  let [north, east] = points[0];
  for (const [lat, lng] of points) {
    south = Math.min(south, lat);
    north = Math.max(north, lat);
    west = Math.min(west, lng);
    east = Math.max(east, lng);
  }
  return [
    [south, west],
    [north, east],
  ];
};

/** The positions of the trip's destinations, used to frame a map that has no entries on it yet. */
export const destinationPositions = (destinations: Place[] | undefined): LatLng[] =>
  (destinations || []).map(toLatLng).filter((p): p is LatLng => !!p);

/** The link that opens an entry in the trip's Organization tab. */
export const entryLink = (tripId: string, entry: Pick<TripMapEntry, 'id' | 'entryType'>): string => {
  const section = entry.entryType === 'activity' ? 'activities' : entry.entryType;
  return `/trips/${tripId}?section=${section}&entry=${encodeURIComponent(entry.id)}#organization`;
};
