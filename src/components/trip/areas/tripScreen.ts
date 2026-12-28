import { createContext, useContext } from 'react';

import type { TripDays } from '@src/components/trip/areas/useTripDays.ts';
import type { TripTimeline } from '@src/components/trip/areas/useTripTimeline.ts';
import type { DayEntry } from '@src/lib/dayOrder.ts';
import type { Attachment, Expense, TravellerProfile, Trip, TripListItem } from '@src/types/trips.ts';

export type AddRequest = {
  kind: DayEntry['kind'];
  /** Such as flight, hotel or restaurant */
  type?: string;
  /** Calendar days, YYYY-MM-DD */
  from?: string;
  to?: string;
};

/** What the parts of a trip's screen share: its data, its colours, and the sheets that open over it. */
export type TripScreen = {
  trip: Trip;
  timeline: TripTimeline;
  /** The days of the strip, and which of them is shown */
  days: TripDays;
  /** Room for a panel and the map beside the day */
  wide: boolean;
  /** The booking that is open beside the list */
  openId?: string;
  attachments: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers: TravellerProfile[];
  /** Whether bookings may be added and changed; also offline, where changes wait */
  canEdit: boolean;
  stayColor: (stay: { name: string; address?: string }) => string;
  openEntry: (item: Pick<DayEntry, 'kind'> & { id: string }) => void;
  addEntry: (request: AddRequest) => void;
  /** A note about a day: a new one, or one to change */
  openNote: (request: { day?: string; note?: TripListItem }) => void;
  findPlace: (day?: string) => void;
  refetch: () => void;
};

export const TripScreenContext = createContext<TripScreen | undefined>(undefined);

export const useTripScreen = () => {
  const screen = useContext(TripScreenContext);
  if (!screen) throw new Error('This part belongs inside a trip');
  return screen;
};
