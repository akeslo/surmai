import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import { destinationOf, entryFromFound } from '@src/lib/foundPlaces.ts';

import type { FoundPlace } from '@src/lib/api';
import type { Trip } from '@src/types/trips.ts';

const paris = { id: 'paris', name: 'Paris', latitude: '48.8566', longitude: '2.3522', timezone: 'Europe/Paris' };
const lyon = { id: 'lyon', name: 'Lyon', latitude: '45.7578', longitude: '4.8320', timezone: 'Europe/Paris' };
const trip = { id: 't1', destinations: [paris, lyon, { id: 'nowhere', name: 'Nowhere' }] } as unknown as Trip;
const museum: FoundPlace = {
  id: 'way/7',
  name: 'City Museum',
  kind: 'museum',
  address: '1 Shore Road, Lyon',
  latitude: 45.76,
  longitude: 4.84,
};

describe('destinationOf', () => {
  it('is the nearest destination, for its time zone', () => {
    expect(destinationOf(museum, trip)).toBe(lyon);
  });

  it('is the place itself when no destination is near', () => {
    const far = { ...museum, latitude: 10, longitude: 10 };
    expect(destinationOf(far, trip)).toEqual({ id: 'way/7', name: 'City Museum', latitude: '10', longitude: '10' });
    expect(destinationOf(museum, {})).toMatchObject({ id: 'way/7' });
  });
});

describe('entryFromFound', () => {
  const day = dayjs('2026-07-05').startOf('day');

  it('puts a place on the day without a time, at its exact position', () => {
    expect(entryFromFound(museum, trip, day)).toEqual({
      name: 'City Museum',
      address: '1 Shore Road, Lyon',
      startDate: '2026-07-05T00:00:00Z',
      endDate: '2026-07-05T23:59:00Z',
      untimed: ['start', 'end'],
      metadata: { place: lyon, location: { osmId: 'way/7', latitude: 45.76, longitude: 4.84 } },
    });
  });

  it('makes a restaurant of a place to eat, which has no end', () => {
    const entry = entryFromFound({ ...museum, food: true }, trip, day);
    expect(entry).toMatchObject({ type: 'restaurant', startDate: '2026-07-05T00:00:00Z' });
    expect(entry).not.toHaveProperty('endDate');
  });
});
