import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

const URL = '/api/surmai/calendar-feed';

/** Where the user's calendar feed is on the server; empty when they have none. */
export type CalendarFeed = { path: string };

export const getCalendarFeed = () => pb.send<CalendarFeed>(URL, { method: 'GET' });

/** Gives the calendar a new address, which ends the one before. */
export const renewCalendarFeed = () => pb.send<CalendarFeed>(URL, { method: 'POST' });

export const turnOffCalendarFeed = () => pb.send<void>(URL, { method: 'DELETE' });
