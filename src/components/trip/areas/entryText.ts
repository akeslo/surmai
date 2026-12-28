import {
  IconBike,
  IconBus,
  IconCar,
  IconKey,
  IconParking,
  IconPlane,
  IconShip,
  IconTicket,
  IconToolsKitchen2,
  IconTrain,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import type { DayEntry } from '@src/lib/dayOrder.ts';
import type { Moment } from '@src/lib/tripMoments.ts';
import type { Dayjs } from 'dayjs';
import type { TFunction } from 'i18next';

const nameOf = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value || undefined;
  const name = value && typeof value === 'object' ? (value as { name?: unknown }).name : undefined;
  return typeof name === 'string' && name ? name : undefined;
};
const codeOf = (value: unknown, fallback: string): string => {
  const code = value && typeof value === 'object' ? (value as { iataCode?: unknown }).iataCode : undefined;
  return typeof code === 'string' && code ? code : fallback;
};

const RIDE_ICONS: Record<string, typeof IconCar> = {
  flight: IconPlane,
  train: IconTrain,
  bus: IconBus,
  boat: IconShip,
  bike: IconBike,
  rental_car: IconKey,
  parking: IconParking,
};

export const entryIcon = ({ kind, entry }: DayEntry) =>
  kind === 'transportation'
    ? RIDE_ICONS[entry.type] || IconCar
    : kind === 'activity' && entry.type === 'restaurant'
      ? IconToolsKitchen2
      : IconTicket;

/** The code to show at the desk. */
export const entryCode = ({ kind, entry }: DayEntry): string | undefined =>
  (kind === 'transportation' ? entry.metadata?.reservation || entry.metadata?.confirmationCode : entry.confirmationCode) ||
  undefined;

export const entryNotes = ({ kind, entry }: DayEntry): string | undefined =>
  [kind === 'activity' ? entry.description : undefined, entry.metadata?.notes]
    .map((text) => (typeof text === 'string' ? text.trim() : ''))
    .filter(Boolean)
    .join('\n') || undefined;

/** Only what is not confirmed gets a label. */
export const isWaiting = ({ kind, entry }: DayEntry) =>
  entry.status === 'pending' || (kind === 'activity' && !!entry.metadata?.isDraft);

/** Both ends of a journey: the airport code or the place, and the name of the airport. */
export const journeyEnds = ({ kind, entry }: DayEntry) => {
  if (kind !== 'transportation') return undefined;
  const { origin, destination } = entry.metadata || {};
  return {
    from: { code: codeOf(origin, entry.origin), name: nameOf(origin) },
    to: { code: codeOf(destination, entry.destination), name: nameOf(destination) },
  };
};

/** Where to go for a moment: what a maps app can look up. Nothing when no place is saved. */
export const placeOf = ({ kind, entry }: Pick<Moment, 'kind' | 'entry'>): string | undefined => {
  if (entry.kind !== 'transportation') {
    const { address, name } = entry.entry;
    return address?.trim() || nameOf(entry.entry.metadata?.location) || (entry.kind === 'lodging' && entry.entry.type !== 'home' ? name : undefined);
  }
  const ride = entry.entry;
  const arriving = kind === 'arrive' || kind === 'return';
  const { originAddress, destinationAddress } = ride.metadata || {};
  const address = arriving ? destinationAddress : originAddress;
  if (typeof address === 'string' && address.trim()) return address;
  if (ride.type === 'flight') {
    const ends = journeyEnds(entry);
    const end = arriving ? ends?.to : ends?.from;
    const fallback = arriving ? ride.destination : ride.origin;
    return end?.name && end.name !== fallback ? end.name : fallback ? `${fallback} airport` : undefined;
  }
  return (arriving ? ride.destination || ride.origin : ride.origin) || undefined;
};

const kindLabel = (t: TFunction, { kind, entry }: DayEntry): string | undefined => {
  if (kind !== 'transportation') return undefined;
  switch (entry.type) {
    case 'flight':
      return t('transportation_flight', 'Flight');
    case 'train':
      return t('transportation_train', 'Train');
    case 'bus':
      return t('transportation_bus', 'Bus');
    case 'boat':
      return t('transportation_boat', 'Boat');
    case 'bike':
      return t('transportation_bike', 'Bike');
    case 'rental_car':
      return t('transportation_rental_car', 'Car Rental');
    case 'parking':
      return t('transportation_parking', 'Parking');
    default:
      return t('transportation_car_taxi', 'Car');
  }
};

/** The company, and the flight number for a flight. */
const companyOf = ({ kind, entry }: DayEntry) => {
  if (kind !== 'transportation') return undefined;
  const { provider, flightNumber, rentalCompany } = entry.metadata || {};
  return [nameOf(rentalCompany) || nameOf(provider), flightNumber].filter(Boolean).join(' ') || undefined;
};

export type EntryText = { title: string; subtitle?: string };

/** The words for a booking, and for one of its moments. */
export const useEntryText = () => {
  const { t } = useTranslation();

  const ofEntry = (item: DayEntry): EntryText => {
    if (item.kind !== 'transportation') return { title: item.entry.name, subtitle: item.entry.address || undefined };
    const company = companyOf(item);
    const ends = journeyEnds(item);
    if (item.entry.type === 'flight') {
      return {
        title: t('trip_fly', 'Fly {{from}} to {{to}}', { from: ends?.from.code, to: ends?.to.code }),
        subtitle: company,
      };
    }
    if (item.entry.type === 'rental_car' || item.entry.type === 'parking') {
      return {
        title: company
          ? t('trip_kind_company', '{{kind}}, {{company}}', { kind: kindLabel(t, item), company })
          : (kindLabel(t, item) as string),
        subtitle: item.entry.origin || undefined,
      };
    }
    return {
      title: t('transportation_from_to', '{{ origin }} to {{ destination }}', {
        origin: ends?.from.name || ends?.from.code,
        destination: ends?.to.name || ends?.to.code,
      }),
      subtitle: [kindLabel(t, item), company].filter(Boolean).join(', '),
    };
  };

  const ofMoment = ({ kind, entry }: Moment): EntryText => {
    const base = ofEntry(entry);
    const company = companyOf(entry);
    const from = entry.kind === 'transportation' ? entry.entry.origin : undefined;
    const joined = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(', ') || undefined;
    const spot = entry.kind === 'transportation' && entry.entry.metadata?.spotNumber;
    const spotText = spot ? `${t('parking_spot_number', 'Spot Number')} ${spot}` : undefined;
    switch (kind) {
      case 'arrive':
        return {
          title: t('trip_arrive_in', 'Arrive in {{place}}', {
            place: journeyEnds(entry)?.to.name || journeyEnds(entry)?.to.code,
          }),
          subtitle: joined(kindLabel(t, entry), company),
        };
      case 'pick_up':
        return { title: t('trip_pick_up_rental', 'Pick up the rental car'), subtitle: joined(company, from) };
      case 'return':
        return {
          title: t('trip_return_rental', 'Return the rental car'),
          subtitle: joined(company, entry.kind === 'transportation' ? entry.entry.destination || from : undefined),
        };
      case 'park':
        return { title: t('trip_park_car', 'Park the car'), subtitle: joined(company, from, spotText) };
      case 'fetch':
        return { title: t('trip_fetch_car', 'Pick up the car'), subtitle: joined(company, from, spotText) };
      case 'check_in':
        return { ...base, title: t('trip_check_in', 'Check in, {{name}}', { name: base.title }) };
      case 'check_out':
        return { ...base, title: t('trip_check_out', 'Check out, {{name}}', { name: base.title }) };
      default:
        return base;
    }
  };

  return { ofEntry, ofMoment };
};

/** How far off a moment is: "in 15 min", "in 11 hr 5 min", "tomorrow", "in 3 days". */
export const howFar = (t: TFunction, at: Dayjs, now: Dayjs, day: string, today: string): string => {
  const minutes = Math.ceil(at.diff(now, 'second') / 60);
  if (minutes <= 0) return t('trip_now', 'now');
  if (minutes < 60) return t('trip_in_minutes', 'in {{minutes}} min', { minutes });
  if (minutes < 24 * 60) {
    const hours = Math.floor(minutes / 60);
    return minutes % 60
      ? t('trip_in_hours_minutes', 'in {{hours}} hr {{minutes}} min', { hours, minutes: minutes % 60 })
      : t('trip_in_hours', 'in {{hours}} hr', { hours });
  }
  const days = dayjs(day).diff(dayjs(today), 'day');
  return days <= 1 ? t('trip_tomorrow', 'tomorrow') : t('trip_in_days', 'in {{count}} days', { count: days });
};

/** "Jan 7", or "Jan 7 to 9" for more nights than one */
export const nightsText = (from: string, to: string, join: (from: string, to: string) => string) => {
  const [first, last] = [dayjs(from), dayjs(to)];
  if (first.isSame(last, 'day')) return first.format('MMM D');
  return join(first.format('MMM D'), last.format(first.isSame(last, 'month') ? 'D' : 'MMM D'));
};
