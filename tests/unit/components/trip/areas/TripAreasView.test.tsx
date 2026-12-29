import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@tests/unit/helpers/queryClient.tsx';

import type { Activity, Lodging, Transportation, Trip, TripListItem } from '@src/types/trips.ts';

vi.mock('react-i18next', async (original) => ({
  ...(await original<object>()),
  useTranslation: () => ({
    t: (_key: string, text: string, values: Record<string, unknown> = {}) =>
      text.replace(/{{\s*(\w+)\s*}}/g, (_match, name) => String(values[name])),
    i18n: { language: 'en-US' },
  }),
}));
vi.mock('@src/auth/useCurrentUser.ts', () => ({ useCurrentUser: () => ({ user: { email: 'sam@example.com' } }) }));
vi.mock('@src/app/useSurmaiContext.ts', () => ({ useSurmaiContext: () => ({ isMobile: true, offline: false }) }));
vi.mock('@src/components/nav/Header.tsx', () => ({ Header: () => null }));
// The maps need a real screen
vi.mock('@src/components/trip/map/TripMap.tsx', () => ({ TripMap: () => <div>the map</div> }));
vi.mock('@src/components/trip/areas/SideMap.tsx', () => ({ SideMap: () => <div>the side map</div> }));

const data = vi.hoisted(() => ({
  transportations: [] as unknown[],
  lodgings: [] as unknown[],
  activities: [] as unknown[],
  lists: [] as unknown[],
}));
const deleteActivity = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@src/lib/api', async (original) => ({
  ...(await original<object>()),
  listTransportations: () => Promise.resolve(data.transportations),
  listLodgings: () => Promise.resolve(data.lodgings),
  listActivities: () => Promise.resolve(data.activities),
  listTripListItems: () => Promise.resolve(data.lists),
  listExpenses: () => Promise.resolve([]),
  deleteActivity,
}));

Object.defineProperty(document, 'fonts', { value: new EventTarget() });
window.scrollTo = vi.fn();

const { TripAreasView } = await import('@src/components/trip/areas/TripAreasView.tsx');

const trip = {
  id: 't1',
  name: 'Coast',
  startDate: '2027-03-01 00:00:00',
  endDate: '2027-03-05 00:00:00',
  destinations: [],
  canUpdate: true,
} as unknown as Trip;
const stay = (id: string, name: string, from: string, to: string) =>
  ({ id, trip: 't1', type: 'hotel', name, startDate: from, endDate: to, metadata: {} }) as unknown as Lodging;
const plan = (id: string, name: string, start: string, more: object = {}) =>
  ({ id, trip: 't1', name, startDate: start, endDate: start, metadata: {}, ...more }) as unknown as Activity;

const Where = () => <output data-testid="where">{useLocation().hash}</output>;
const show = async (address = '/trips/t1', wide = false) => {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <MemoryRouter initialEntries={[address]}>
        <MantineProvider>
          <ModalsProvider>
            <TripAreasView
              trip={trip}
              attachments={[]}
              expenseMap={new Map()}
              tripTravellers={[]}
              refetchTrip={() => {}}
              wide={wide}
            />
            <Where />
          </ModalsProvider>
        </MantineProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  await waitFor(() => expect(screen.queryByLabelText('Loading')).not.toBeInTheDocument());
};
const on = (time: string) => vi.setSystemTime(new Date(time));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  data.transportations = [] as Transportation[];
  data.lodgings = [
    stay('l1', 'Example Inn', '2027-03-01 15:00:00', '2027-03-03 10:00:00'),
    stay('l2', 'Sample House', '2027-03-04 15:00:00', '2027-03-05 10:00:00'),
  ];
  data.activities = [
    plan('a1', 'Tile workshop', '2027-03-02 14:00:00', { confirmationCode: 'TILES9', address: '5 Sample Square' }),
    plan('a2', 'Morning walk', '2027-03-02 08:00:00', { endDate: '2027-03-02 09:00:00' }),
  ];
  data.lists = [] as TripListItem[];
  deleteActivity.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('a trip on a phone', () => {
  it('opens on today, on one line with what is over, now and what is next', async () => {
    on('2027-03-02T12:30:00');
    await show();
    expect(screen.getByRole('heading', { name: /Today, Tue, Mar 2/ })).toBeInTheDocument();
    expect(screen.getByText('in 1 hr 30 min')).toBeInTheDocument();
    expect(screen.getByText('TILES9')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Directions' })).toBeInTheDocument();
    const line = screen.getByRole('list', { name: 'Today' });
    const [over, now, next] = within(line).getAllByRole('listitem');
    expect(over).toHaveTextContent('Morning walk');
    expect(now).toHaveTextContent('Now');
    expect(next).toHaveTextContent('Tile workshop');
    // Under way, planning is in Bookings
    expect(screen.queryByText('Still missing')).not.toBeInTheDocument();
  });

  it('says what is missing before the trip, and offers to add it', async () => {
    on('2027-02-20T12:00:00');
    await show();
    expect(screen.getByText('Still missing')).toBeInTheDocument();
    expect(screen.getByText('3 of 4 nights have a place')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Add a place to stay, Mar 3/ }));
    expect(await screen.findByRole('dialog', { name: 'Add Lodging' })).toBeInTheDocument();
  });

  it('goes through the days with the strip and the keyboard', async () => {
    on('2027-03-02T12:30:00');
    await show();
    const strip = screen.getByRole('slider', { name: 'Day of the trip' });
    expect(strip).toHaveAttribute('aria-valuetext', expect.stringContaining('Tuesday'));
    fireEvent.keyDown(strip, { key: 'ArrowRight' });
    expect(screen.getByRole('heading', { name: 'Wed, Mar 3' })).toBeInTheDocument();
    expect(screen.getByText('No place to sleep this night')).toBeInTheDocument();
    await userEvent.keyboard('k');
    expect(screen.getByRole('heading', { name: /Today/ })).toBeInTheDocument();
  });

  it.each([
    ['#organization', 'Bookings'],
    ['#itinerary', 'Days'],
    ['#map', 'Map'],
    ['#attachments', 'More'],
    ['#expenses', 'More'],
    ['#notes', 'More'],
  ])('opens the old link %s in %s', async (hash, area) => {
    on('2027-03-02T12:30:00');
    await show(`/trips/t1${hash}`);
    const bar = screen.getByRole('navigation', { name: 'Parts of the trip' });
    expect(within(bar).getByRole('link', { current: 'page' })).toHaveTextContent(area);
  });

  it('changes area more than once, also with the number keys', async () => {
    on('2027-03-02T12:30:00');
    await show();
    for (const [key, hash] of [['2', '#bookings'], ['3', '#map'], ['4', '#more'], ['1', '#days'], ['5', '#expenses']]) {
      await userEvent.keyboard(key);
      expect(screen.getByTestId('where')).toHaveTextContent(hash);
    }
  });

  it('opens a booking with a tap and deletes it only after asking', async () => {
    on('2027-03-02T12:30:00');
    await show('/trips/t1#bookings');
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Tile workshop/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Tile workshop' });
    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete this booking' }));
    expect(deleteActivity).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(deleteActivity).toHaveBeenCalledWith('a1', 't1');
  });

  it('labels only what is not confirmed', async () => {
    data.activities = [
      plan('a1', 'Sure', '2027-03-02 14:00:00', { status: 'confirmed' }),
      plan('a2', 'Maybe', '2027-03-02 16:00:00', { status: 'pending' }),
    ];
    on('2027-02-20T12:00:00');
    await show('/trips/t1#bookings');
    expect(screen.getByRole('button', { name: /Maybe/ })).toHaveTextContent('Pending');
    expect(screen.getByRole('button', { name: /Sure/ })).not.toHaveTextContent(/Pending|Confirmed/);
  });
});

describe('a trip with room beside it', () => {
  it('opens a booking in place, and Escape goes back to it', async () => {
    on('2027-03-02T12:30:00');
    await show('/trips/t1', true);
    expect(screen.getByText('the side map')).toBeInTheDocument();
    const row = screen.getByRole('button', { name: /Morning walk/ });
    await userEvent.click(row);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Morning walk' })).toBeInTheDocument();
    expect(row).toHaveAttribute('aria-current', 'true');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Morning walk' })).not.toBeInTheDocument();
    expect(row).toHaveFocus();
  });

  it('asks before a filled-in form goes', async () => {
    on('2027-02-20T12:00:00');
    await show('/trips/t1', true);
    await userEvent.click(screen.getByRole('button', { name: 'Add a place to stay' }));
    const form = screen.getByRole('region', { name: 'Add Lodging' });
    await userEvent.type(within(form).getByRole('textbox', { name: /Name/ }), 'Cabin');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByText('Leave this form?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep writing' }));
    expect(within(form).getByRole('textbox', { name: /Name/ })).toHaveValue('Cabin');
  });
});
