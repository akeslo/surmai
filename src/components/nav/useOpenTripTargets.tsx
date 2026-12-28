import { IconCalendar } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useLocation } from 'react-router-dom';

import { entryCode, entryIcon, entryNotes, useEntryText } from '@src/components/trip/areas/entryText.ts';
import { entryLink } from '@src/components/trip/map/tripMapData.ts';
import { tripDays } from '@src/lib/tripPhase.ts';

import type { DayEntry } from '@src/lib/dayOrder.ts';
import type { Activity, Lodging, Transportation, Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

type Target = { id: string; label: string; detail?: string; also?: string; icon: ReactNode; to: string };

/** The days and bookings of the trip on screen, as places to jump to. They are loaded already. */
export const useOpenTripTargets = (): (() => Target[]) => {
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const { ofEntry } = useEntryText();
  const tripId = /^\/trips\/([^/]+)$/.exec(pathname)?.[1];

  return () => {
    const trip = tripId ? queryClient.getQueryData<Trip>(['trip', tripId]) : undefined;
    if (!trip) return [];
    const read = <T,>(key: string) => queryClient.getQueryData<T[]>([key, trip.id]) || [];
    const bookings: DayEntry[] = [
      ...read<Transportation>('listTransportations').map((entry): DayEntry => ({ kind: 'transportation', entry })),
      ...read<Lodging>('listLodgings').map((entry): DayEntry => ({ kind: 'lodging', entry })),
      ...read<Activity>('listActivities').map((entry): DayEntry => ({ kind: 'activity', entry })),
    ];
    return [
      ...bookings.map((item) => {
        const Icon = entryIcon(item);
        const { title, subtitle } = ofEntry(item);
        const start = item.kind === 'transportation' ? item.entry.departureTime : item.entry.startDate;
        return {
          id: item.entry.id,
          label: title,
          detail: [dayjs(start).format('ddd, MMM D'), subtitle, entryCode(item)].filter(Boolean).join(' · '),
          also: entryNotes(item),
          icon: <Icon size={16} />,
          to: entryLink(trip.id, { id: item.entry.id, entryType: item.kind }),
        };
      }),
      ...tripDays(trip).map((day) => ({
        id: day.format('YYYY-MM-DD'),
        label: day.format('dddd, LL'),
        detail: trip.name,
        icon: <IconCalendar size={16} />,
        to: `/trips/${trip.id}?day=${day.format('YYYY-MM-DD')}#days`,
      })),
    ];
  };
};
