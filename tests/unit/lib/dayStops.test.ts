import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import {
  buildActivitiesIndex,
  buildLodgingIndex,
  buildTransportationIndex,
  itineraryDays,
} from '@src/components/trip/itinerary/helper.ts';
import { formatDistance, splitDuration, stopsOfDay } from '@src/lib/dayStops.ts';

import type { Activity, Lodging, Transportation } from '@src/types/trips.ts';

const town = { id: 'dest1', name: 'Lyon', latitude: '45.75', longitude: '4.85' };
const at = (latitude: number, longitude = 4.85) => ({ place: town, location: { latitude, longitude } });

const hotel = {
  id: 'hotel',
  type: 'hotel',
  name: 'Hotel',
  startDate: '2026-07-05T15:00:00',
  endDate: '2026-07-07T10:00:00',
  metadata: at(45.7),
} as unknown as Lodging;
const activity = (id: string, startDate: string, metadata: object) =>
  ({ id, name: id, startDate, endDate: startDate, metadata }) as unknown as Activity;
const flight = {
  id: 'flight',
  type: 'flight',
  origin: 'CDG',
  destination: 'LYS',
  departureTime: '2026-07-05T09:00:00',
  arrivalTime: '2026-07-05T10:00:00',
  metadata: {
    origin: { iataCode: 'CDG', latitude: '49.0', longitude: '2.5' },
    destination: { iataCode: 'LYS', latitude: '45.72', longitude: '5.08' },
  },
} as unknown as Transportation;

const stops = (date: string, transportations: Transportation[], lodgings: Lodging[], activities: Activity[]) => {
  const days = itineraryDays(
    { startDate: '2026-07-05', endDate: '2026-07-07' },
    buildTransportationIndex(transportations),
    buildLodgingIndex(lodgings),
    buildActivitiesIndex(activities)
  );
  const found = stopsOfDay(days.find(({ day }) => day.isSame(dayjs(date), 'day'))!);
  return { parts: found.parts.map((part) => part.map((stop) => stop.name)), unknown: found.unknown.map(({ name }) => name) };
};

describe('stopsOfDay', () => {
  it('starts and ends a day in the middle of a stay where the night is spent', () => {
    const visits = [activity('museum', '2026-07-06T10:00:00', at(45.76)), activity('park', '2026-07-06T14:00:00', at(45.78))];
    expect(stops('2026-07-06', [], [hotel], visits)).toEqual({ parts: [['Hotel', 'museum', 'park', 'Hotel']], unknown: [] });
  });

  it('does not lead along a flight, which is not a way on the road', () => {
    const dinner = activity('dinner', '2026-07-05T19:00:00', at(45.76));
    expect(stops('2026-07-05', [flight], [hotel], [dinner]).parts).toEqual([['CDG'], ['LYS', 'Hotel', 'dinner', 'Hotel']]);
  });

  it('starts the last day where the night was spent', () => {
    const visits = [activity('market', '2026-07-07T09:00:00', at(45.76)), activity('lunch', '2026-07-07T12:00:00', at(45.78))];
    expect(stops('2026-07-07', [], [hotel], visits).parts).toEqual([['Hotel', 'market', 'Hotel', 'lunch']]);
  });

  it('leaves out what stands in the middle of its town, and says so', () => {
    const visits = [activity('tour', '2026-07-06T10:00:00', { place: town }), activity('walk', '2026-07-06T11:00:00', {})];
    expect(stops('2026-07-06', [], [hotel], visits)).toEqual({ parts: [['Hotel']], unknown: ['tour', 'walk'] });
  });

  it('takes a parked car for a stop on the days it is dropped off and picked up', () => {
    const parking = {
      id: 'parking',
      type: 'parking',
      origin: '1 Shore Road',
      departureTime: '2026-07-05T07:00:00',
      arrivalTime: '2026-07-07T20:00:00',
      metadata: { ...at(48.99, 2.49), provider: 'Parking' },
    } as unknown as Transportation;
    expect(stops('2026-07-05', [parking, flight], [], []).parts).toEqual([['Parking', 'CDG'], ['LYS']]);
    expect(stops('2026-07-06', [parking, flight], [hotel], []).parts).toEqual([['Hotel']]);
  });
});

describe('formatDistance', () => {
  it('is in the measure of the country', () => {
    expect(formatDistance(1609.344, 'en-US')).toBe('1 mi');
    expect(formatDistance(3218, 'de-DE')).toBe('3,2 km');
    expect(formatDistance(414, 'fr')).toBe('410 m');
    expect(formatDistance(25_400, 'en-CA')).toBe('25 km');
  });
});

describe('splitDuration', () => {
  it('gives hours and minutes', () => {
    expect(splitDuration(20)).toEqual({ hours: 0, minutes: 1 });
    expect(splitDuration(900)).toEqual({ hours: 0, minutes: 15 });
    expect(splitDuration(3599)).toEqual({ hours: 1, minutes: 0 });
    expect(splitDuration(5400)).toEqual({ hours: 1, minutes: 30 });
  });
});
