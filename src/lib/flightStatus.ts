import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';

import { arrivalZone, departureZone } from '@src/lib/bookingZones.ts';
import { instant } from '@src/lib/localTime.ts';
import { isUntimed } from '@src/lib/untimed.ts';

import type { FlightStatus } from '@src/lib/api';
import type { LiveFlight } from '@src/lib/tripMoments.ts';
import type { Transportation } from '@src/types/trips.ts';
import type { TFunction } from 'i18next';

dayjs.extend(utc);

/** Delays airlines count as late start at 15 minutes. */
export const LATE = 15;

const lateness = (t: TFunction, minutes: number) =>
  minutes >= 60
    ? t('flight_late_hours', '{{hours}} h {{minutes}} min', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
    : t('flight_late_minutes', '{{minutes}} min', { minutes });

/** The status word and its colour: green on time, orange late, red when it will not fly as booked. */
export const statusBadge = (t: TFunction, status: FlightStatus) => {
  switch (status.status) {
    case 'cancelled':
      return { color: 'red', label: t('flight_status_cancelled', 'Cancelled') };
    case 'diverted':
      return { color: 'red', label: t('flight_status_diverted', 'Diverted') };
    case 'landed':
      return { color: 'green', label: t('flight_status_landed', 'Landed') };
    case 'departed':
      return status.arrivalDelayMinutes >= LATE
        ? {
            color: 'orange',
            label: t('flight_status_departed_late', 'In the air, {{late}} late', {
              late: lateness(t, status.arrivalDelayMinutes),
            }),
          }
        : { color: 'blue', label: t('flight_status_departed', 'In the air') };
    case 'unknown':
      if (status.noLiveData) {
        return { color: 'gray', label: t('flight_no_live_data', 'No live data') };
      }
      return { color: 'gray', label: t('flight_status_unknown', 'No live signal') };
    default:
      // Someone who only hears the aircraft cannot promise that it is on time
      if (status.estimated && status.departureDelayMinutes < LATE) {
        return { color: 'blue', label: t('flight_status_on_ground', 'Not left yet') };
      }
      return status.departureDelayMinutes >= LATE
        ? {
            color: 'orange',
            label: t('flight_status_delayed', 'Delayed {{late}}', { late: lateness(t, status.departureDelayMinutes) }),
          }
        : { color: 'green', label: t('flight_status_on_time', 'On time') };
  }
};

const SOURCES: Record<string, string> = {
  'adsb.lol': 'https://www.adsb.lol',
  'adsb.fi': 'https://adsb.fi',
  FlightAware: 'https://www.flightaware.com',
};

/** Who said where a flight stands, to credit them. */
export const positionSource = (status: Pick<FlightStatus, 'source'>) =>
  status.source && SOURCES[status.source] ? { name: status.source, url: SOURCES[status.source] } : undefined;

const STATES: Partial<Record<FlightStatus['status'], LiveFlight['state']>> = {
  scheduled: 'waiting',
  delayed: 'waiting',
  departed: 'flying',
  diverted: 'flying',
  landed: 'landed',
  cancelled: 'cancelled',
};

/**
 * What a status says about when a flight leaves and lands, or nothing when it
 * is not known now. An old answer still counts once the flight has landed or is
 * cancelled: that does not change any more.
 */
export const liveFlight = (flight: Transportation, status: FlightStatus | null | undefined): LiveFlight | undefined => {
  const state = status && STATES[status.status];
  if (!state || (status.noLiveData && state !== 'landed' && state !== 'cancelled')) return undefined;
  // Without a time of its own, the delay counts from the time that is planned
  const late = (local: string, zone: string | undefined, end: 'start' | 'end', minutes: number) =>
    minutes && !isUntimed(flight, end) ? instant(local, zone)?.add(minutes, 'minute') : undefined;
  const at = (...times: (string | undefined)[]) => {
    // Provider times are UTC, also without saying so
    const time = times.find((value) => value && dayjs(value).isValid());
    return time ? dayjs.utc(time) : undefined;
  };
  const departure =
    at(status.actualDeparture, status.estimatedDeparture) ||
    late(flight.departureTime, departureZone(flight), 'start', status.departureDelayMinutes);
  const arrival =
    at(status.actualArrival, status.estimatedArrival) ||
    late(flight.arrivalTime, arrivalZone(flight), 'end', status.arrivalDelayMinutes);
  return { state, ...(departure && { departure }), ...(arrival && { arrival }) };
};
