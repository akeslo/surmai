import dayjs from 'dayjs';

import { tripTodos } from '@src/lib/agenda.ts';
import { isUntimed } from '@src/lib/untimed.ts';

import type { TodoItem, TripEntries } from '@src/lib/agenda.ts';
import type { Moment } from '@src/lib/tripMoments.ts';
import type { Transportation, TravellerProfile, TripListItem } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

/** Something a trip still misses. What cannot be known from its bookings is not guessed. */
export type TripNeed =
  | Exclude<TodoItem, { kind: 'list_item' }>
  | { kind: 'no_ride_time'; transportation: Transportation }
  | { kind: 'pending'; moment: Moment }
  | { kind: 'many_pending'; count: number };

/** More than this many bookings that wait for an answer are counted instead of listed */
const LISTED = 3;

const RIDES = ['car', 'bus', 'train', 'boat'];

/** What is still missing before a trip, the most pressing first. */
export const tripNeeds = (
  entries: TripEntries,
  moments: Moment[],
  travellers: TravellerProfile[] = [],
  now: Dayjs = dayjs()
): TripNeed[] => {
  const found = tripTodos(entries, travellers, now).filter((todo) => todo.kind !== 'list_item');
  const today = now.format('YYYY-MM-DD');
  const rides = (entries.transportations || []).filter(
    (entry) =>
      RIDES.includes(entry.type) &&
      isUntimed(entry, 'start') &&
      dayjs(entry.departureTime).format('YYYY-MM-DD') >= today
  );

  // One line for each booking: its first moment stands for it
  const listed = new Set([
    ...rides.map((ride) => ride.id),
    ...found.flatMap((todo) => (todo.kind === 'missing_confirmation' ? [todo.transportation.id] : [])),
  ]);
  const pending = moments.filter(({ entry, day }) => {
    if (entry.entry.status !== 'pending' || day < today || listed.has(entry.entry.id)) return false;
    listed.add(entry.entry.id);
    return true;
  });

  const kind = (name: TripNeed['kind']) => found.filter((todo) => todo.kind === name);
  return [
    ...kind('passport_expired'),
    ...kind('no_transportation'),
    ...kind('nights_without_lodging'),
    ...rides.map((transportation) => ({ kind: 'no_ride_time' as const, transportation })),
    ...kind('missing_confirmation'),
    ...(pending.length > LISTED
      ? [{ kind: 'many_pending' as const, count: pending.length }]
      : pending.map((moment) => ({ kind: 'pending' as const, moment }))),
    ...kind('passport_expiring'),
  ];
};

/** The to-dos that are open, those with a day first. */
export const openTodos = (items: TripListItem[] = []) =>
  items
    .filter((item) => item.kind === 'todo' && !item.done)
    .sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || (a.position || 0) - (b.position || 0));

/** The to-dos to show on a day: due that day, or on today also what is overdue. Done ones stay until the day is over. */
export const todosOn = (items: TripListItem[] = [], day: string, today: string) =>
  items
    .filter((item) => {
      if (item.kind !== 'todo' || !item.due) return false;
      const due = item.due.slice(0, 10);
      return due === day || (day === today && due < today && !item.done);
    })
    .sort((a, b) => (a.due || '').localeCompare(b.due || '') || (a.position || 0) - (b.position || 0));
