import dayjs from 'dayjs';

import { departureZone, stayZone } from '@src/lib/bookingZones.ts';
import { placeInDay } from '@src/lib/dayOrder.ts';
import { instant } from '@src/lib/localTime.ts';
import { PASSPORT_VALIDITY_MONTHS, travelPassport } from '@src/lib/passports.ts';
import { dueTodos } from '@src/lib/tripLists.ts';
import { tripDays } from '@src/lib/tripPhase.ts';
import { isUntimed } from '@src/lib/untimed.ts';

import type { DayEntry } from '@src/lib/dayOrder.ts';
import type { Activity, Lodging, Transportation, TravellerProfile, Trip, TripListItem } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export type AgendaKind = 'flight' | 'transportation' | 'check_in' | 'check_out' | 'activity';

/** One thing that happens at a point in time during a trip. */
export type AgendaEvent = {
  id: string;
  kind: AgendaKind;
  trip: Trip;
  /**
   * The moment it happens, for countdowns and ordering. Without a time it is
   * only where the entry stands in its day, and nothing to count down to.
   */
  at: Dayjs;
  /** The time on the clock where it happens, as the entry was saved */
  localTime: string;
  /** The calendar day it falls on, where it happens */
  day: string;
  /** It has no time of day, so localTime tells only its day */
  untimed?: boolean;
  transportation?: Transportation;
  lodging?: Lodging;
  activity?: Activity;
};

export type TripEntries = {
  trip: Trip;
  transportations?: Transportation[];
  lodgings?: Lodging[];
  activities?: Activity[];
  listItems?: TripListItem[];
};

// Entries are saved as the time on the clock where they happen. With the time
// zone there it is a moment; without one, this browser's zone is assumed.
const momentOf = (localTime: string, timezone?: string) => instant(localTime, timezone) || dayjs(localTime);

const event = (
  kind: AgendaKind,
  id: string,
  trip: Trip,
  localTime: string | undefined,
  timezone: string | undefined,
  item: DayEntry,
  journeys: Transportation[]
): AgendaEvent | undefined => {
  if (!localTime || !dayjs(localTime).isValid()) {
    return undefined;
  }
  const untimed = isUntimed(item.entry, item.end || 'start');
  let at = momentOf(localTime, timezone);
  if (untimed) {
    const day = dayjs(localTime).startOf('day');
    at = momentOf(day.format('YYYY-MM-DDTHH:mm:ss'), timezone).add(placeInDay(item, day, journeys) - day.valueOf(), 'ms');
  }
  return {
    id,
    kind,
    trip,
    at,
    localTime,
    day: dayjs(localTime).format('YYYY-MM-DD'),
    ...(untimed && { untimed }),
    [item.kind]: item.entry,
  };
};

/** Tells a trip from one place to another from a car that is rented or parked, often for days. */
const isJourney = ({ type }: Transportation) => type !== 'parking' && type !== 'rental_car';

/** Every departure, check-in, check-out and activity of the trips, in time order. */
export const buildAgenda = (entries: TripEntries[]): AgendaEvent[] => {
  const events: (AgendaEvent | undefined)[] = [];

  for (const { trip, transportations = [], lodgings = [], activities = [] } of entries) {
    for (const transportation of transportations) {
      // A parked car or a rental is not a departure to count down to
      if (!isJourney(transportation)) continue;
      events.push(
        event(
          transportation.type === 'flight' ? 'flight' : 'transportation',
          `${transportation.id}-departure`,
          trip,
          transportation.departureTime,
          departureZone(transportation),
          { kind: 'transportation', entry: transportation, end: 'start' },
          transportations
        )
      );
    }
    for (const lodging of lodgings) {
      const timezone = stayZone(lodging);
      events.push(
        event('check_in', `${lodging.id}-in`, trip, lodging.startDate, timezone, { kind: 'lodging', entry: lodging, end: 'start' }, transportations),
        event('check_out', `${lodging.id}-out`, trip, lodging.endDate, timezone, { kind: 'lodging', entry: lodging, end: 'end' }, transportations)
      );
    }
    for (const activity of activities) {
      events.push(
        event('activity', activity.id, trip, activity.startDate, stayZone(activity), { kind: 'activity', entry: activity }, transportations)
      );
    }
  }

  return events
    .filter((e): e is AgendaEvent => !!e)
    .sort((a, b) => a.at.valueOf() - b.at.valueOf() || a.id.localeCompare(b.id));
};

/**
 * The first thing still to come. Something without a time is that only on a day
 * with nothing at a known time ahead, and until something later has begun.
 */
export const nextEvent = (agenda: AgendaEvent[], now: Dayjs = dayjs()) => {
  const timed = agenda.find((e) => !e.untimed && e.at.isAfter(now));
  const begun = agenda.map((e) => !e.untimed && !e.at.isAfter(now)).lastIndexOf(true);
  const today = now.format('YYYY-MM-DD');
  const untimed = agenda.slice(begun + 1).find((e) => e.untimed && e.day >= today);
  return untimed && (!timed || untimed.day < timed.day) ? untimed : timed;
};

/** What happens on a calendar day, in time order. */
export const eventsOnDay = (agenda: AgendaEvent[], tripId: string, day: Dayjs) => {
  const key = day.format('YYYY-MM-DD');
  return agenda.filter((e) => e.trip.id === tripId && e.day === key);
};

/** The stay that covers the night starting on a day, if any. */
export const stayOnNight = (lodgings: Lodging[] = [], night: Dayjs) =>
  lodgings.find((lodging) => {
    const start = dayjs(lodging.startDate).startOf('day');
    const end = dayjs(lodging.endDate).startOf('day');
    return !night.isBefore(start) && night.isBefore(end);
  });

export type TodoItem =
  | { kind: 'passport_expired'; traveller: TravellerProfile; expiry: Dayjs }
  | { kind: 'passport_expiring'; traveller: TravellerProfile; expiry: Dayjs }
  | { kind: 'nights_without_lodging'; from: Dayjs; to: Dayjs; nights: number }
  | { kind: 'missing_confirmation'; transportation: Transportation }
  | { kind: 'no_transportation' }
  | { kind: 'list_item'; item: TripListItem; day: Dayjs; overdue: boolean };

/** When the passport a traveler would travel on runs out, if it says. */
const passportExpiry = (traveller: TravellerProfile) => {
  const passport = travelPassport(traveller.passports);
  return passport?.expiryDate ? dayjs(passport.expiryDate).endOf('day') : undefined;
};

/**
 * Things worth sorting out before a trip, worked out from what is already
 * saved: passports running out, nights with nowhere to stay, bookings
 * without a confirmation code, and to-dos that are due.
 */
export const tripTodos = (
  { trip, transportations, lodgings, listItems }: TripEntries,
  travellers: TravellerProfile[] = [],
  now: Dayjs = dayjs()
): TodoItem[] => {
  const todos: TodoItem[] = [];
  const tripEnd = dayjs(trip.endDate);

  for (const traveller of travellers) {
    const expiry = passportExpiry(traveller);
    if (!expiry) continue;
    if (expiry.isBefore(tripEnd)) {
      todos.push({ kind: 'passport_expired', traveller, expiry });
    } else if (expiry.isBefore(tripEnd.add(PASSPORT_VALIDITY_MONTHS, 'month'))) {
      todos.push({ kind: 'passport_expiring', traveller, expiry });
    }
  }

  // Only once the lodging has been loaded: an empty list and a pending one look alike
  if (lodgings) {
    const nights = tripDays(trip).slice(0, -1);
    let gap: Dayjs[] = [];
    const closeGap = () => {
      if (gap.length > 0) {
        todos.push({ kind: 'nights_without_lodging', from: gap[0], to: gap[gap.length - 1], nights: gap.length });
      }
      gap = [];
    };
    // A night spent travelling, on a red-eye or a sleeper train, needs no bed
    const travelling = (night: Dayjs) =>
      (transportations || []).some(
        (entry) =>
          isJourney(entry) &&
          dayjs(entry.departureTime).isSame(night, 'day') &&
          dayjs(entry.arrivalTime).isAfter(night.endOf('day'))
      );
    for (const night of nights) {
      if (stayOnNight(lodgings, night) || travelling(night) || night.isBefore(now.startOf('day'))) {
        closeGap();
      } else {
        gap.push(night);
      }
    }
    closeGap();
  }

  if (transportations) {
    for (const transportation of transportations) {
      if (
        transportation.type === 'flight' &&
        !transportation.metadata?.reservation &&
        momentOf(transportation.departureTime, departureZone(transportation)).isAfter(now)
      ) {
        todos.push({ kind: 'missing_confirmation', transportation });
      }
    }
    if (transportations.length === 0 && dayjs(trip.startDate).isAfter(now)) {
      todos.push({ kind: 'no_transportation' });
    }
  }

  for (const { item, day, overdue } of dueTodos(listItems, now)) {
    todos.push({ kind: 'list_item', item, day, overdue });
  }

  return todos;
};
