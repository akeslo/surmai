import dayjs from 'dayjs';

import { arrivalZone, departureZone, stayZone } from '@src/lib/bookingZones.ts';
import { placeInDay } from '@src/lib/dayOrder.ts';
import { instant } from '@src/lib/localTime.ts';
import { isUntimed } from '@src/lib/untimed.ts';

import type { DayEntry } from '@src/lib/dayOrder.ts';
import type { BookingEnd } from '@src/lib/untimed.ts';
import type { Activity, Lodging, Transportation, Trip } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

/*
  What happens on a trip, moment by moment, and which moment is next.

  A booking has up to two moments: a flight leaves, a hotel has a check-in and
  a check-out. Each has a place in time (`at`), worked out in the time zone of
  the place, so the clock of the phone does not matter.

  Which one is next, in this order:

  1. A flight or a ride under way leads until it arrives. With live data that
     is when the flight has landed, however late; without, the planned arrival.
     A flight that has not left yet leads as well, past its planned time.
  2. Something else that has begun leads for a while (see `overAt`), unless the
     next thing with a time is an hour away or less: then that one leads.
  3. Something without a time leads right after what it follows, such as a ride
     after a landing, for two hours at most and under the same exception.
  4. Otherwise the next thing with a time leads. Something without a time leads
     only on a day with nothing at a known time left.

  A check-out or the return of a car is due by its time, and over at that time.
*/

export type MomentKind =
  | 'depart'
  | 'arrive'
  | 'pick_up'
  | 'return'
  | 'park'
  | 'fetch'
  | 'check_in'
  | 'check_out'
  | 'activity';

export type Moment = {
  id: string;
  kind: MomentKind;
  /** The booking it belongs to */
  entry: DayEntry;
  /** The calendar day where it happens, YYYY-MM-DD */
  day: string;
  /** The instant, or without a time only where it stands in its day */
  at: Dayjs;
  /** The time on the clock there, as saved; none when it is not known */
  time?: string;
  /** Has to be done by its time, rather than at it */
  by: boolean;
  zone?: string;
  /** When it ends, for a journey or an activity that says so */
  endsAt?: Dayjs;
  endTime?: string;
  endZone?: string;
};

/** Where a flight really stands, from its live status. */
export type LiveFlight = {
  state: 'waiting' | 'flying' | 'landed' | 'cancelled';
  departure?: Dayjs;
  arrival?: Dayjs;
};
export type LiveFlights = Record<string, LiveFlight | undefined>;

const HOUR = 60;
/** This close to the next thing, it is time to look at that one */
const LEAVE_BEFORE = HOUR;
const FOLLOWS_FOR = 2 * HOUR;
/** A status that stopped changing does not keep a flight at the top for ever */
const LATEST = 12 * HOUR;

const KEY = 'YYYY-MM-DD';

/** An instant for a wall-clock time; without a zone the clock of this device is the best guess. */
const momentOf = (localTime: string, zone?: string) => instant(localTime, zone) || dayjs(localTime);

const moment = (
  kind: MomentKind,
  item: DayEntry & { end: BookingEnd },
  local: string | undefined,
  zone: string | undefined,
  journeys: Transportation[],
  more: Partial<Moment> = {}
): Moment[] => {
  if (!local || !dayjs(local).isValid()) return [];
  const untimed = isUntimed(item.entry, item.end);
  const day = dayjs(local).startOf('day');
  const at = untimed
    ? momentOf(day.format('YYYY-MM-DDTHH:mm:ss'), zone).add(placeInDay(item, day, journeys) - day.valueOf(), 'ms')
    : momentOf(local, zone);
  return [
    {
      id: `${item.entry.id}-${kind}`,
      kind,
      entry: item,
      day: day.format(KEY),
      at,
      by: false,
      ...(!untimed && { time: local }),
      ...(zone && { zone }),
      ...more,
    },
  ];
};

const transportationMoments = (entry: Transportation, journeys: Transportation[]): Moment[] => {
  const start = { kind: 'transportation', entry, end: 'start' } as const;
  const end = { kind: 'transportation', entry, end: 'end' } as const;
  const from = departureZone(entry);
  const to = arrivalZone(entry);
  if (entry.type === 'rental_car') {
    return [
      ...moment('pick_up', start, entry.departureTime, from, journeys),
      ...moment('return', end, entry.arrivalTime, to, journeys, { by: true }),
    ];
  }
  if (entry.type === 'parking') {
    return [
      ...moment('park', start, entry.departureTime, from, journeys),
      ...moment('fetch', end, entry.arrivalTime, to, journeys),
    ];
  }
  const arrives = !!entry.arrivalTime && dayjs(entry.arrivalTime).isValid();
  const endZone = to || from;
  const knownEnd = arrives && !isUntimed(entry, 'end');
  return [
    ...moment('depart', start, entry.departureTime, from, journeys, {
      ...(knownEnd && { endsAt: momentOf(entry.arrivalTime, endZone), endTime: entry.arrivalTime }),
      ...(endZone && { endZone }),
    }),
    // The day it arrives, when that is another one
    ...(arrives && !dayjs(entry.arrivalTime).isSame(entry.departureTime, 'day')
      ? moment('arrive', end, entry.arrivalTime, endZone, journeys)
      : []),
  ];
};

/** Every moment of a trip, in the order they happen. */
export const tripMoments = (
  transportations: Transportation[] = [],
  lodgings: Lodging[] = [],
  activities: Activity[] = []
): Moment[] =>
  [
    ...transportations.flatMap((entry) => transportationMoments(entry, transportations)),
    ...lodgings.flatMap((entry) => [
      ...moment('check_in', { kind: 'lodging', entry, end: 'start' }, entry.startDate, stayZone(entry), transportations),
      ...moment('check_out', { kind: 'lodging', entry, end: 'end' }, entry.endDate, stayZone(entry), transportations, {
        by: true,
      }),
    ]),
    ...activities.flatMap((entry) => {
      const zone = stayZone(entry);
      const ends = !!entry.endDate && dayjs(entry.endDate).isValid() && !isUntimed(entry, 'end');
      return moment('activity', { kind: 'activity', entry, end: 'start' }, entry.startDate, zone, transportations, {
        ...(ends && { endsAt: momentOf(entry.endDate as string, zone), endTime: entry.endDate }),
      });
    }),
  ].sort((a, b) => a.at.valueOf() - b.at.valueOf() || a.id.localeCompare(b.id));

/** The calendar day in a zone, or on this device when the zone is not known. */
export const dayIn = (now: Dayjs, zone?: string) => {
  try {
    return (zone ? now.tz(zone) : now.local()).format(KEY);
  } catch {
    return now.format(KEY); // not a zone this browser knows
  }
};

/** What a clock in a zone shows, as bookings save their times. */
export const clockIn = (now: Dayjs, zone?: string) => {
  const KEEP = 'YYYY-MM-DDTHH:mm';
  try {
    return (zone ? now.tz(zone) : now.local()).format(KEEP);
  } catch {
    return now.format(KEEP);
  }
};

export type TripNow = {
  phase: 'before' | 'during' | 'after';
  /** The calendar day where the travelers are, YYYY-MM-DD */
  today: string;
};

const isFlight = ({ entry }: Moment) => entry.kind === 'transportation' && entry.entry.type === 'flight';

/** When a moment is over. `followed` is when the next thing with a time began, if it has. */
const overAt = (item: Moment, live: LiveFlight | undefined, followed: Dayjs | undefined): Dayjs => {
  const cut = (end: Dayjs) => (followed && followed.isBefore(end) ? followed : end);
  if (item.by) return item.at;
  if (item.kind === 'depart') {
    const planned = item.endsAt?.isAfter(item.at) ? item.endsAt : undefined;
    if (live && live.state !== 'cancelled') {
      if (live.state === 'landed') return live.arrival || item.at;
      return (planned || item.at).add(LATEST, 'minute');
    }
    return planned || cut(item.at.add(2 * HOUR, 'minute'));
  }
  if (item.kind === 'activity' && item.endsAt?.isAfter(item.at) && item.endsAt.diff(item.at, 'hour') <= 12) {
    return item.endsAt;
  }
  return cut(item.at.add(item.kind === 'check_in' ? 2 * HOUR : HOUR, 'minute'));
};

export type WhatIsNext = {
  /** What leads, or nothing when nothing is left */
  lead?: Moment;
  /** Whether it has begun: a flight in the air, a dinner under way */
  running: boolean;
  /** The ids of everything that is over */
  over: Set<string>;
};

export const whatIsNext = (moments: Moment[], now: Dayjs, live: LiveFlights = {}): WhatIsNext => {
  // An arrival is part of its journey, which leads until then
  const items = moments.filter((item) => item.kind !== 'arrive');
  const begun = (item: Moment) => !!item.time && !item.at.isAfter(now);
  const liveOf = (item: Moment) => (isFlight(item) ? live[item.entry.entry.id] : undefined);

  const over = new Set<string>();
  items.forEach((item, index) => {
    const next = items.slice(index + 1).find((later) => later.time && later.at.isAfter(item.at));
    const followed = next && begun(next) ? next.at : undefined;
    if (!item.time) {
      if (followed || item.day < dayIn(now, item.zone)) over.add(item.id);
      return;
    }
    const landed = liveOf(item)?.state === 'landed';
    if (landed || (begun(item) && !overAt(item, liveOf(item), followed).isAfter(now))) over.add(item.id);
  });
  moments.forEach((item) => {
    if (item.kind !== 'arrive') return;
    const flight = isFlight(item) ? live[item.entry.entry.id] : undefined;
    const waiting = flight && (flight.state === 'waiting' || flight.state === 'flying');
    if (flight?.state === 'landed' || (!waiting && !item.at.isAfter(now))) over.add(item.id);
  });

  const left = items.filter((item) => !over.has(item.id));
  const isRunning = (item: Moment) => {
    const flight = liveOf(item);
    // Left early, or not left yet although its time has come
    if (flight) return flight.state === 'flying' || (flight.state !== 'waiting' && begun(item));
    return begun(item);
  };
  const lead = (item?: Moment): WhatIsNext => ({ lead: item, running: !!item && isRunning(item), over });

  const journey = left.filter((item) => item.kind === 'depart' && (begun(item) || isRunning(item))).at(-1);
  if (journey) return lead(journey);

  const upcoming = left.find((item) => item.time && item.at.isAfter(now));
  if (upcoming && upcoming.at.diff(now, 'minute') <= LEAVE_BEFORE) return lead(upcoming);

  const started = left.filter(begun).at(-1);
  // Without a time, but right after something that is over
  const follows = left.find((item) => {
    if (item.time || item.at.isAfter(now)) return false;
    const before = items.slice(0, items.indexOf(item)).filter((earlier) => earlier.day === item.day && earlier.time);
    const last = before.at(-1);
    if (!last || !over.has(last.id)) return false;
    // A late landing moves what comes after it
    const since = liveOf(last)?.arrival || item.at;
    return now.diff(since, 'minute') < FOLLOWS_FOR;
  });
  if (follows && (!started || !follows.at.isBefore(started.at))) return lead(follows);
  if (started) return lead(started);

  const first = left[0];
  if (first && !first.time) {
    return lead(left.find((item) => item.time && item.day === first.day) || first);
  }
  return lead(first);
};

/** Whether the trip is still ahead, under way or over, and which day it is where the travelers are. */
export const tripNow = (
  trip: Pick<Trip, 'startDate' | 'endDate' | 'destinations'>,
  moments: Moment[],
  now: Dayjs,
  left = whatIsNext(moments, now).lead
): TripNow => {
  const begun = moments.filter((item) => item.time && !item.at.isAfter(now)).at(-1);
  const zone =
    begun?.kind === 'depart' && begun.endsAt && !begun.endsAt.isAfter(now) ? begun.endZone || begun.zone : begun?.zone;
  const today = dayIn(now, zone);
  const start = dayjs(trip.startDate).format(KEY);
  const end = dayjs(trip.endDate).format(KEY);
  if (today < start && !begun) return { phase: 'before', today };
  if (today > end && !left) return { phase: 'after', today };
  return { phase: 'during', today };
};

/**
 * What to show large before the trip: the first flight when it is on the first
 * day with bookings, as everything before it only leads up to it.
 */
export const firstOfTrip = (moments: Moment[]): Moment | undefined => {
  const first = moments.find((item) => item.time) || moments[0];
  return moments.find((item) => item.day === first?.day && item.kind === 'depart' && isFlight(item)) || first;
};
