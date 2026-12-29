import dayjs from 'dayjs';
import { expect, it, vi } from 'vitest';

import type { Trip } from '@src/types/trips';

const day = (offset: number) => `${dayjs().add(offset, 'day').format('YYYY-MM-DD')} 00:00:00.000Z`;
const trip = (id: string, from: number, to: number) =>
  ({ id, startDay: day(from), endDay: day(to), startDate: day(from), endDate: day(to) }) as unknown as Trip;

// As the device keeps them: last to start first
const saved = [trip('later', 9, 12), trip('next', 3, 5), trip('now', -2, 4), trip('recent', -9, -5), trip('old', -40, -30)];

vi.mock('@src/lib/api/pocketbase/pocketbase', () => ({ pb: { collection: () => ({}) } }));
vi.mock('@src/lib/offline/readWithFallback', () => ({
  asReadOnly: (value: unknown) => value,
  readTripPart: vi.fn(),
  readWithFallback: (_online: unknown, offline: () => unknown) => offline(),
}));
vi.mock('@src/lib/offline/savedData', () => ({
  getSavedTrip: vi.fn(),
  removeSavedTrip: vi.fn(),
  getSavedTripList: async () => saved,
}));

const { listPastTrips, listUpcomingTrips } = await import('@src/lib/api/pocketbase/trips');

it('lists saved trips offline in the order the server gives them', async () => {
  expect((await listUpcomingTrips()).map(({ id }) => id)).toEqual(['now', 'next', 'later']);
  expect((await listPastTrips()).map(({ id }) => id)).toEqual(['recent', 'old']);
});
