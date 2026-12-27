import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import {
  buildActivitiesIndex,
  buildLodgingIndex,
  buildTransportationIndex,
  itineraryDays,
} from '@src/components/trip/itinerary/helper';
import { buildAgenda, eventsOnDay, nextEvent } from '@src/lib/agenda';

import type { Activity, Lodging, Transportation, Trip } from '@src/types/trips';

// Invented: from Northport (NPA) by way of Midvale (MDV) to Southbay (SBY)
const airports: Record<string, object> = {
  NPA: { iataCode: 'NPA', name: 'Northport International Airport', latitude: '10', longitude: '10' },
  MDV: { iataCode: 'MDV', name: 'Midvale Airport', latitude: '20', longitude: '20' },
  SBY: { iataCode: 'SBY', name: 'Southbay Regional Airport', latitude: '30', longitude: '30' },
};

const DAY = '2027-05-03';

const flight = (origin: string, destination: string, from: string, to: string, fields = {}) =>
  ({
    id: `${origin}-${destination}`,
    type: 'flight',
    origin,
    destination,
    departureTime: from.includes('T') ? from : `${DAY}T${from}:00`,
    arrivalTime: `${DAY}T${to}:00`,
    metadata: { origin: airports[origin], destination: airports[destination] },
    ...fields,
  }) as unknown as Transportation;

/** Stored as a booking without a time is: from midnight to a minute before the next */
const ride = (id: string, origin: string, destination: string, fields = {}) =>
  ({
    id,
    type: 'car',
    origin,
    destination,
    departureTime: `${DAY}T00:00:00`,
    arrivalTime: `${DAY}T23:59:00`,
    untimed: ['start', 'end'],
    metadata: {},
    ...fields,
  }) as unknown as Transportation;

const activity = (id: string, time?: string) =>
  ({
    id,
    name: id,
    startDate: `${DAY}T${time || '00:00'}:00`,
    ...(!time && { untimed: ['start'] }),
  }) as unknown as Activity;

const family = {
  id: 'family',
  name: 'With family',
  startDate: `${DAY}T00:00:00`,
  endDate: '2027-05-06T23:59:00',
  untimed: ['start', 'end'],
} as unknown as Lodging;

const trip = { id: 't1', name: 'South', startDate: `${DAY}T00:00:00`, endDate: '2027-05-06T23:59:59' } as unknown as Trip;

type Plans = { journeys?: Transportation[]; stays?: Lodging[]; activities?: Activity[] };

/** The order on the Itinerary tab, after checking that Home lists its departures and the rest the same way. */
const order = ({ journeys = [], stays = [], activities = [] }: Plans, day = DAY) => {
  const listed = itineraryDays(
    trip,
    buildTransportationIndex(journeys),
    buildLodgingIndex(stays),
    buildActivitiesIndex(activities)
  )
    .find((entry) => entry.day.format('YYYY-MM-DD') === day)!
    .lines.map((line) => line.id);
  const agenda = buildAgenda([{ trip, transportations: journeys, lodgings: stays, activities }]);
  const home = eventsOnDay(agenda, trip.id, dayjs(day)).map((e) => (e.transportation || e.lodging || e.activity)!.id);
  expect(home).toEqual(listed.filter((id) => home.includes(id!)));
  return listed;
};

describe('entries without a time', () => {
  const morning = flight('NPA', 'SBY', '07:10', '10:20');

  it.each([
    ['the code', 'SBY'],
    ['the code in other words', 'SBY arrivals'],
    ['the name', 'Southbay Regional Airport'],
    ['the town', 'Southbay'],
    ['only "airport"', 'Airport'],
  ])('puts a pickup after the landing, by %s', (_, origin) => {
    expect(order({ journeys: [ride('pickup', origin, 'Harbour Street'), morning] })).toEqual(['NPA-SBY', 'pickup']);
  });

  it('knows the airport by its position', () => {
    const pickup = ride('pickup', 'Terminal B', 'Harbour Street', { metadata: { origin: { latitude: '30.01', longitude: '30.01' } } });
    expect(order({ journeys: [pickup, morning], activities: [activity('dinner', '19:00')] })).toEqual(['NPA-SBY', 'pickup', 'dinner']);
  });

  it('puts a pickup after a flight that left the day before', () => {
    const night = flight('NPA', 'SBY', '2027-05-02T22:00:00', '06:15');
    expect(order({ journeys: [ride('pickup', 'SBY', 'Harbour Street'), night], activities: [activity('lunch', '12:00')] })).toEqual([
      'NPA-SBY',
      'pickup',
      'lunch',
    ]);
  });

  it('puts a drop-off before the take-off', () => {
    const plans = { journeys: [morning, ride('dropoff', 'Hill Road', 'Northport Airport')], activities: [activity('breakfast', '05:00')] };
    expect(order(plans)).toEqual(['breakfast', 'dropoff', 'NPA-SBY']);
  });

  it('keeps both rides of a travel day at their flights, with a change on the way', () => {
    const journeys = [
      ride('pickup', 'SBY', 'Harbour Street'),
      ride('dropoff', 'Hill Road', 'NPA'),
      flight('MDV', 'SBY', '11:00', '13:00'),
      flight('NPA', 'MDV', '08:00', '10:00'),
    ];
    expect(order({ journeys })).toEqual(['dropoff', 'NPA-MDV', 'MDV-SBY', 'pickup']);
  });

  it('takes the last landing and the first take-off when the airport is not named', () => {
    const journeys = [
      ride('pickup', 'Airport', 'Harbour Street'),
      ride('dropoff', 'Hill Road', 'Airport'),
      flight('NPA', 'MDV', '08:00', '10:00'),
      flight('MDV', 'SBY', '11:00', '13:00'),
    ];
    expect(order({ journeys })).toEqual(['dropoff', 'NPA-MDV', 'MDV-SBY', 'pickup']);
  });

  it('puts a ride home after the way back on a day there and back', () => {
    const journeys = [
      ride('home', 'NPA', 'Hill Road'),
      ride('out', 'Hill Road', 'NPA'),
      flight('SBY', 'NPA', '18:00', '21:00'),
      flight('NPA', 'SBY', '07:00', '10:00'),
    ];
    expect(order({ journeys })).toEqual(['out', 'NPA-SBY', 'SBY-NPA', 'home']);
  });

  it('puts a stay without a time after the flight, the ride and the plans of its first day', () => {
    const plans = { journeys: [ride('pickup', 'SBY', 'Harbour Street'), morning], stays: [family], activities: [activity('walk'), activity('dinner', '19:00')] };
    expect(order(plans)).toEqual(['NPA-SBY', 'pickup', 'dinner', 'walk', 'family']);
  });

  it('puts a car fetched at the airport after the landing, and one left there before the take-off', () => {
    const car = (id: string, fields: object) => ride(id, 'SBY', 'SBY', fields);
    const rental = car('rental', { type: 'rental_car', arrivalTime: '2027-05-06T23:59:00' });
    expect(order({ journeys: [rental, morning], activities: [activity('dinner', '19:00')] })).toEqual(['NPA-SBY', 'rental', 'dinner']);
    const parked = ride('parked', 'NPA', 'NPA', { type: 'parking', arrivalTime: '2027-05-06T23:59:00' });
    expect(order({ journeys: [morning, parked], activities: [activity('breakfast', '05:00')] })).toEqual(['breakfast', 'parked', 'NPA-SBY']);
  });

  it('goes by the end that has a time', () => {
    const shuttle = ride('shuttle', 'Hill Road', 'Harbour Street', { arrivalTime: `${DAY}T12:00:00`, untimed: ['start'] });
    expect(order({ journeys: [shuttle], activities: [activity('coffee', '11:00'), activity('lunch', '12:30')] })).toEqual([
      'coffee',
      'shuttle',
      'lunch',
    ]);
  });

  it('puts what belongs to no journey after the plans of the day', () => {
    const plans = { journeys: [ride('ride', 'Hill Road', 'Harbour Street'), morning], activities: [activity('dinner', '19:00')] };
    expect(order(plans)).toEqual(['NPA-SBY', 'dinner', 'ride']);
  });
});

describe('nextEvent', () => {
  const agenda = (plans: { transportations?: Transportation[]; activities?: Activity[]; lodgings?: Lodging[] }) => buildAgenda([{ trip, ...plans }]);
  const next = (events: ReturnType<typeof buildAgenda>, now: string) => nextEvent(events, dayjs(now))?.id;
  const morning = flight('NPA', 'SBY', '07:10', '10:20');

  it('is the flight, before a ride of that day without a time', () => {
    const events = agenda({ transportations: [ride('pickup', 'SBY', 'Harbour Street'), ride('dropoff', 'Hill Road', 'NPA'), morning] });
    expect(next(events, '2027-05-02T20:00:00')).toBe('NPA-SBY-departure');
    expect(next(events, `${DAY}T05:00:00`)).toBe('NPA-SBY-departure');
    // on the way, the ride is what is left; the one before the flight is over
    expect(next(events, `${DAY}T09:00:00`)).toBe('pickup-departure');
    expect(next(events, '2027-05-04T00:30:00')).toBeUndefined();
  });

  it('is something without a time on a day before anything that has one', () => {
    const later = { ...activity('later'), startDate: '2027-05-05T10:00:00', untimed: [] } as unknown as Activity;
    const events = agenda({ activities: [activity('walk'), later] });
    expect(next(events, '2027-05-01T10:00:00')).toBe('walk');
    expect(next(events, `${DAY}T15:00:00`)).toBe('walk');
    expect(next(events, '2027-05-04T08:00:00')).toBe('later');
  });
});
