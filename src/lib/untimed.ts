import dayjs from 'dayjs';

import { formatTime } from '@src/lib/time.ts';

import type { User } from '@src/types/auth.ts';

/**
 * Bookings whose time is not known, such as a stay with family.
 *
 * The booking names the ends that have only a day. A time is stored for them
 * all the same, midnight for the start and a minute before midnight for the
 * end, but it is a placeholder and never shown. The server settles both the
 * same way; see backend/untimed.
 */
export type BookingEnd = 'start' | 'end';

type Untimed = { untimed?: BookingEnd[] };
type Times = Untimed & { departureTime?: string; arrivalTime?: string; startDate?: string; endDate?: string };

/** Whether an end of a booking has no time, only its day. */
export const isUntimed = (booking: Untimed | undefined, end: BookingEnd) => !!booking?.untimed?.includes(end);

/** The time of day an end of a booking is at, or undefined when it has none to show. */
export const bookingTime = (booking: Times, end: BookingEnd, user?: User): string | undefined => {
  const at = end === 'start' ? booking.departureTime || booking.startDate : booking.arrivalTime || booking.endDate;
  return at && !isUntimed(booking, end) ? formatTime(at, user) : undefined;
};

/** The time to store for an end of a booking: as it was picked, or the placeholder for its day. */
export const placeholderTime = (picked: string | undefined, end: BookingEnd, untimed: BookingEnd[]) => {
  if (!picked || !untimed.includes(end)) return picked;
  const day = dayjs(picked).startOf('day');
  return (end === 'end' ? day.hour(23).minute(59) : day).format('YYYY-MM-DDTHH:mm:ss');
};
