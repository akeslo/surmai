import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';

import { firstOfTrip, tripMoments, tripNow, whatIsNext } from '@src/lib/tripMoments';

import type { LiveFlights } from '@src/lib/tripMoments';
import type { Activity, Lodging, Transportation, Trip } from '@src/types/trips';

dayjs.extend(utc);
dayjs.extend(timezone);

const NY = 'America/New_York';
const LISBON = 'Europe/Lisbon';

// An invented trip: New York to Lisbon and back
const trip = {
  id: 't1',
  startDate: '2027-03-01T00:00:00',
  endDate: '2027-03-04T23:59:59',
} as unknown as Trip;

const out = {
  id: 'out',
  type: 'flight',
  origin: 'AAA',
  destination: 'BBB',
  departureTime: '2027-03-01T10:00:00',
  arrivalTime: '2027-03-01T21:30:00',
  departureTimezone: NY,
  arrivalTimezone: LISBON,
  metadata: {},
} as unknown as Transportation;
const parking = {
  id: 'park',
  type: 'parking',
  origin: 'Lot',
  departureTime: '2027-03-01T07:30:00',
  arrivalTime: '2027-03-04T20:00:00',
  departureTimezone: NY,
  arrivalTimezone: NY,
  metadata: {},
} as unknown as Transportation;
const ride = {
  id: 'ride',
  type: 'car',
  origin: 'BBB airport',
  destination: 'Hotel',
  departureTime: '2027-03-01T00:00:00',
  arrivalTime: '2027-03-01T23:59:00',
  untimed: ['start', 'end'],
  departureTimezone: LISBON,
  arrivalTimezone: LISBON,
  metadata: {},
} as unknown as Transportation;
const hotel = {
  id: 'hotel',
  name: 'Hotel',
  startDate: '2027-03-01T22:00:00',
  endDate: '2027-03-04T11:00:00',
  timezone: LISBON,
} as Lodging;
const activity = (id: string, startDate: string, more: Partial<Activity> = {}) =>
  ({ id, name: id, startDate, timezone: LISBON, ...more }) as Activity;
const dinner = activity('dinner', '2027-03-02T19:00:00', { endDate: '2027-03-02T21:00:00' });
const show = activity('show', '2027-03-02T20:30:00');
const walk = activity('walk', '2027-03-02T00:00:00', { untimed: ['start', 'end'] });

const at = (local: string, zone = LISBON) => dayjs.tz(local, zone);
const next = (moments: ReturnType<typeof tripMoments>, now: dayjs.Dayjs, live?: LiveFlights) => {
  const { lead, running } = whatIsNext(moments, now, live);
  return [lead?.id, running];
};
const all = tripMoments([parking, out, ride], [hotel], [dinner, walk]);

describe('tripMoments', () => {
  it('orders the moments by the instant they happen, not by the clock on the wall', () => {
    expect(all.map((item) => item.id)).toEqual([
      'park-park',
      'out-depart',
      'ride-depart',
      'hotel-check_in',
      'dinner-activity',
      'walk-activity',
      'hotel-check_out',
      'park-fetch',
    ]);
  });

  it('gives a moment without a time no time to show', () => {
    expect(all.find((item) => item.id === 'ride-depart')?.time).toBeUndefined();
    expect(all.find((item) => item.id === 'out-depart')?.time).toBe('2027-03-01T10:00:00');
  });

  it('shows an overnight journey again on the day it arrives', () => {
    const night = { ...out, arrivalTime: '2027-03-02T06:00:00' };
    expect(tripMoments([night]).map((item) => [item.id, item.day])).toEqual([
      ['out-depart', '2027-03-01'],
      ['out-arrive', '2027-03-02'],
    ]);
  });

  it('leaves out a booking without a usable date', () => {
    expect(tripMoments([], [], [activity('x', '')])).toEqual([]);
  });
});

describe('whatIsNext', () => {
  it('leads with the first thing with a time still ahead', () => {
    expect(next(all, at('2027-03-01T06:00', NY))).toEqual(['park-park', false]);
  });

  it('keeps something that has begun for an hour, until the next thing is an hour away', () => {
    expect(next(all, at('2027-03-01T07:45', NY))).toEqual(['park-park', true]);
    expect(next(all, at('2027-03-01T08:40', NY))).toEqual(['out-depart', false]);
    expect(next(all, at('2027-03-01T09:15', NY))).toEqual(['out-depart', false]);
  });

  it('leads with a flight from its departure to its arrival, across time zones', () => {
    expect(next(all, at('2027-03-01T10:01', NY))).toEqual(['out-depart', true]);
    // 9:29 PM in Lisbon is 4:29 PM in New York
    expect(next(all, at('2027-03-01T21:29'))).toEqual(['out-depart', true]);
  });

  it('leads with a ride without a time right after the landing it belongs to', () => {
    const early = { ...hotel, startDate: '2027-03-01T23:30:00' };
    expect(next(tripMoments([out, ride], [early]), at('2027-03-01T21:35'))).toEqual(['ride-depart', false]);
    // Then the check-in is less than an hour away
    expect(next(tripMoments([out, ride], [early]), at('2027-03-01T22:35'))).toEqual(['hotel-check_in', false]);
  });

  it('does not let a ride without a time hide the flight it goes to', () => {
    const toAirport = { ...ride, origin: 'Home', destination: 'AAA airport', departureTimezone: NY };
    expect(next(tripMoments([toAirport, out]), at('2027-03-01T06:00', NY))).toEqual(['out-depart', false]);
  });

  it('leads with something without a time only when nothing with a time is left that day', () => {
    expect(next(all, at('2027-03-02T09:00'))).toEqual(['dinner-activity', false]);
    expect(next(all, at('2027-03-02T21:05'))).toEqual(['walk-activity', false]);
    // The day after, it is over
    expect(next(all, at('2027-03-03T00:05'))).toEqual(['hotel-check_out', false]);
  });

  it('gives way to what starts within the hour, although the dinner still runs', () => {
    const evening = tripMoments([], [], [dinner, show]);
    expect(next(evening, at('2027-03-02T19:15'))).toEqual(['dinner-activity', true]);
    expect(next(evening, at('2027-03-02T19:45'))).toEqual(['show-activity', false]);
    // The show began last, so it leads while both run
    expect(next(evening, at('2027-03-02T20:45'))).toEqual(['show-activity', true]);
  });

  it('counts a check-out as over at its time', () => {
    expect(next(all, at('2027-03-04T10:59'))).toEqual(['hotel-check_out', false]);
    expect(next(all, at('2027-03-04T11:00'))).toEqual(['park-fetch', false]);
  });

  it('ignores an activity that lasts for days after its first hour', () => {
    const pass = activity('pass', '2027-03-02T09:00:00', { endDate: '2027-03-04T09:00:00' });
    expect(next(tripMoments([], [], [pass, dinner]), at('2027-03-02T10:30'))).toEqual(['dinner-activity', false]);
  });

  it('works out a journey without a known arrival from what comes after it', () => {
    const open = { ...out, untimed: ['end'] } as Transportation;
    expect(next(tripMoments([open], [hotel]), at('2027-03-01T11:30', NY))).toEqual(['out-depart', true]);
    expect(next(tripMoments([open], [hotel]), at('2027-03-01T12:01', NY))).toEqual(['hotel-check_in', false]);
  });

  it('says when nothing is left', () => {
    const { lead, over } = whatIsNext(all, at('2027-03-05T12:00'));
    expect(lead).toBeUndefined();
    expect(over.size).toBe(all.length);
  });

  describe('with live flight status', () => {
    it('keeps a late flight at the top until it has landed', () => {
      const live: LiveFlights = { out: { state: 'waiting', departure: at('2027-03-01T13:00', NY) } };
      expect(next(all, at('2027-03-01T11:00', NY), live)).toEqual(['out-depart', false]);
      const flying: LiveFlights = { out: { state: 'flying', arrival: at('2027-03-02T00:20') } };
      // Past the planned landing and the planned check-in
      expect(next(all, at('2027-03-01T22:30'), flying)).toEqual(['out-depart', true]);
    });

    it('goes on as soon as the flight has landed, also early', () => {
      const live: LiveFlights = { out: { state: 'landed', arrival: at('2027-03-01T20:50') } };
      expect(next(all, at('2027-03-01T20:55'), live)).toEqual(['hotel-check_in', false]);
      const late = { ...hotel, startDate: '2027-03-01T23:55:00' };
      const landed: LiveFlights = { out: { state: 'landed', arrival: at('2027-03-01T22:40') } };
      expect(next(tripMoments([out, ride], [late]), at('2027-03-01T22:45'), landed)).toEqual(['ride-depart', false]);
    });

    it('does not trust a status for more than half a day', () => {
      const stuck: LiveFlights = { out: { state: 'flying' } };
      expect(next(all, at('2027-03-02T10:00'), stuck)[0]).toBe('dinner-activity');
    });

    it('shows a cancelled flight until it would have landed', () => {
      const live: LiveFlights = { out: { state: 'cancelled' } };
      expect(next(all, at('2027-03-01T09:30', NY), live)).toEqual(['out-depart', false]);
      expect(next(all, at('2027-03-01T21:31'), live)[0]).toBe('hotel-check_in');
    });
  });
});

describe('tripNow', () => {
  it('is before the trip until its first day, and after it once nothing is left', () => {
    expect(tripNow(trip, [], dayjs('2027-02-28T23:00:00')).phase).toBe('before');
    expect(tripNow(trip, [], dayjs('2027-03-01T00:10:00')).phase).toBe('during');
    expect(tripNow(trip, [], dayjs('2027-03-05T00:10:00')).phase).toBe('after');
  });

  it('takes the day of the place the travelers are at', () => {
    // 11:30 PM in New York is the next day in Lisbon
    expect(tripNow(trip, all, at('2027-03-02T23:30', NY))).toEqual({ phase: 'during', today: '2027-03-03' });
    // In the air it is still the day of the departure
    expect(tripNow(trip, all, at('2027-03-01T15:00', NY)).today).toBe('2027-03-01');
  });

  it('starts early for a flight on the evening before, and lasts until the last thing is over', () => {
    const evening = { ...out, departureTime: '2027-02-28T20:00:00', arrivalTime: '2027-03-01T08:00:00' };
    const moments = tripMoments([evening]);
    expect(tripNow(trip, moments, at('2027-02-28T21:00', NY))).toEqual({ phase: 'during', today: '2027-02-28' });
    const late = tripMoments([{ ...parking, arrivalTime: '2027-03-05T09:00:00' }]);
    expect(tripNow(trip, late, at('2027-03-05T08:00', NY)).phase).toBe('during');
  });
});

describe('firstOfTrip', () => {
  it('is the flight of the first day, or else the first thing', () => {
    expect(firstOfTrip(all)?.id).toBe('out-depart');
    expect(firstOfTrip(tripMoments([], [hotel]))?.id).toBe('hotel-check_in');
    expect(firstOfTrip([])).toBeUndefined();
  });
});
