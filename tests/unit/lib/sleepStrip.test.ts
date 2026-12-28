import { describe, expect, it } from 'vitest';

import { nightCount, sleepRuns, stayColors, stayKey, townOf, tripNights } from '@src/lib/sleepStrip';

import type { Lodging, Transportation, Trip } from '@src/types/trips';

const trip = (startDate: string, endDate: string) =>
  ({ startDate: `${startDate}T00:00:00`, endDate: `${endDate}T23:59:59` }) as Trip;
const stay = (id: string, from: string, to: string, more: Partial<Lodging> = {}) =>
  ({ id, name: id, startDate: `${from}T15:00:00`, endDate: `${to}T11:00:00`, ...more }) as Lodging;
const runs = (days: Trip, stays: Lodging[], journeys: Transportation[] = []) =>
  sleepRuns(tripNights(days, stays, journeys)).map((run) => [run.kind, run.stay?.id, run.from, run.nights]);

const week = trip('2027-05-01', '2027-05-08');

describe('the strip of nights', () => {
  it('joins the nights in one place and shows the ones without as a gap', () => {
    const stays = [stay('a', '2027-05-01', '2027-05-04'), stay('b', '2027-05-05', '2027-05-08')];
    expect(runs(week, stays)).toEqual([
      ['stay', 'a', '2027-05-01', 3],
      ['gap', undefined, '2027-05-04', 1],
      ['stay', 'b', '2027-05-05', 3],
    ]);
    expect(nightCount(tripNights(week, stays))).toEqual({ covered: 6, needed: 7 });
  });

  it('has no nights on a day trip', () => {
    expect(runs(trip('2027-05-01', '2027-05-01'), [])).toEqual([]);
  });

  it('is one gap without any lodging', () => {
    expect(runs(week, [])).toEqual([['gap', undefined, '2027-05-01', 7]]);
  });

  it('covers a trip of many weeks, also over a clock change', () => {
    const long = trip('2027-03-01', '2027-04-14');
    expect(runs(long, [stay('a', '2027-03-01', '2027-04-14')])).toEqual([['stay', 'a', '2027-03-01', 44]]);
  });

  it('puts a night away in the middle of a longer stay', () => {
    const stays = [stay('long', '2027-05-01', '2027-05-08'), stay('away', '2027-05-03', '2027-05-04')];
    expect(runs(week, stays).map(([, id, , nights]) => [id, nights])).toEqual([
      ['long', 2],
      ['away', 1],
      ['long', 4],
    ]);
    expect(tripNights(week, stays)[2].stays.map(({ id }) => id)).toEqual(['away', 'long']);
  });

  it('joins two bookings of the same place, and gives them one colour', () => {
    const again = [
      stay('1', '2027-05-01', '2027-05-03', { name: 'Inn' }),
      stay('2', '2027-05-03', '2027-05-05', { name: 'Inn ' }),
      stay('3', '2027-05-05', '2027-05-08'),
    ];
    const same = again.map((entry) => ({ ...entry, name: entry.name.trim() }));
    expect(runs(week, same).map(([, , , nights]) => nights)).toEqual([4, 3]);
    expect([...stayColors(same).values()]).toEqual([0, 1]);
    expect(stayColors(same).get(stayKey(same[1]))).toBe(0);
  });

  it('needs no place for a night on the way', () => {
    const redEye = {
      id: 'f',
      type: 'flight',
      departureTime: '2027-05-01T22:00:00',
      arrivalTime: '2027-05-02T09:00:00',
    } as unknown as Transportation;
    expect(runs(week, [stay('a', '2027-05-02', '2027-05-08')], [redEye])[0]).toEqual([
      'travel',
      undefined,
      '2027-05-01',
      1,
    ]);
    // A parked car is away for the whole trip and is no bed
    expect(runs(week, [], [{ ...redEye, type: 'parking' }])[0][0]).toBe('gap');
  });
});

describe('townOf', () => {
  const destinations = [
    { id: 'x', name: 'Port Example', latitude: '40', longitude: '-8' },
    { id: 'y', name: 'Hill Example', latitude: '41.5', longitude: '-8' },
  ] as Trip['destinations'];

  it('is the destination a stay is in, or the one it was saved with', () => {
    const place = (metadata: Lodging['metadata']) => stay('a', '2027-05-01', '2027-05-02', { metadata });
    expect(townOf(place({ location: { latitude: 41.4, longitude: -8.1 } }), { destinations })).toBe('Hill Example');
    expect(townOf(place({ place: { name: 'Far Example' } }), { destinations })).toBe('Far Example');
    expect(townOf(place({}), { destinations })).toBeUndefined();
  });
});
