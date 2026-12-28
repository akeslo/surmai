import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';

import { tripMoments } from '@src/lib/tripMoments';
import { openTodos, todosOn, tripNeeds } from '@src/lib/tripNeeds';

import type { Activity, Lodging, Transportation, Trip, TripListItem } from '@src/types/trips';

dayjs.extend(utc);
dayjs.extend(timezone);

const trip = { id: 't', startDate: '2027-05-01T00:00:00', endDate: '2027-05-04T23:59:59' } as unknown as Trip;
const now = dayjs('2027-04-20T12:00:00');
const flight = {
  id: 'f',
  type: 'flight',
  status: 'pending',
  departureTime: '2027-05-01T09:00:00',
  arrivalTime: '2027-05-01T11:00:00',
  metadata: {},
} as unknown as Transportation;
const ride = {
  id: 'r',
  type: 'car',
  status: 'pending',
  untimed: ['start', 'end'],
  departureTime: '2027-05-01T00:00:00',
  arrivalTime: '2027-05-01T23:59:00',
  metadata: {},
} as unknown as Transportation;
const stay = { id: 's', name: 's', startDate: '2027-05-01T15:00:00', endDate: '2027-05-03T11:00:00' } as Lodging;
const activity = (id: string) =>
  ({ id, name: id, status: 'pending', startDate: '2027-05-02T10:00:00' }) as unknown as Activity;

const needs = (transportations: Transportation[], lodgings: Lodging[], activities: Activity[] = [], at = now) =>
  tripNeeds({ trip, transportations, lodgings, activities }, tripMoments(transportations, lodgings, activities), [], at);

describe('tripNeeds', () => {
  it('lists each thing once, the most pressing first', () => {
    const list = needs([flight, ride], [stay], [activity('a')]);
    expect(list.map((need) => need.kind)).toEqual([
      'nights_without_lodging',
      'no_ride_time',
      'missing_confirmation',
      'pending',
    ]);
  });

  it('counts the bookings that wait for an answer when there are many', () => {
    const list = needs([], [stay], ['a', 'b', 'c', 'd'].map(activity));
    expect(list.at(-1)).toEqual({ kind: 'many_pending', count: 4 });
  });

  it('has nothing to say about a trip with everything in place', () => {
    const booked = { ...flight, status: 'confirmed', metadata: { reservation: 'TEST01' } } as Transportation;
    expect(needs([booked], [{ ...stay, endDate: '2027-05-04T11:00:00' }])).toEqual([]);
  });

  it('leaves out what is in the past', () => {
    expect(needs([ride], [stay], [activity('a')], dayjs('2027-05-06T12:00:00'))).toEqual([]);
  });
});

describe('to-dos', () => {
  const todo = (id: string, due?: string, done = false) =>
    ({ id, kind: 'todo', name: id, due: due && `${due}T00:00:00Z`, done }) as unknown as TripListItem;
  const items = [todo('later'), todo('b', '2027-05-02'), todo('a', '2027-05-01'), todo('done', '2027-05-02', true)];

  it('puts the ones with a day first', () => {
    expect(openTodos(items).map(({ id }) => id)).toEqual(['a', 'b', 'later']);
  });

  it('shows on today what is due, and what is overdue', () => {
    expect(todosOn(items, '2027-05-02', '2027-05-02').map(({ id }) => id)).toEqual(['a', 'b', 'done']);
    expect(todosOn(items, '2027-05-01', '2027-05-02').map(({ id }) => id)).toEqual(['a']);
  });
});
