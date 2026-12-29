import { Accordion, MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockPocketBase } from '@tests/unit/helpers/pocketbase.ts';

import type { SavedTrip } from '@src/lib/offline/savedData.ts';
import type { TravellerProfile, Trip, TripListItem } from '@src/types/trips.ts';

const client = createMockPocketBase();
vi.mock('@src/lib/api/pocketbase/pocketbase.ts', () => ({
  pb: client.pb,
  pbAdmin: client.pbAdmin,
  pocketBaseUrl: 'http://localhost',
}));
vi.mock('react-i18next', async (original) => ({
  ...(await original<object>()),
  useTranslation: () => ({
    t: (_key: string, text: string, values: Record<string, unknown> = {}) =>
      text.replace(/{{(\w+)}}/g, (_match, name) => String(values[name])),
  }),
}));
const user = { email: 'ben@example.com' };
vi.mock('@src/auth/useCurrentUser.ts', () => ({ useCurrentUser: () => ({ user }) }));
const screenIs = { isMobile: false };
vi.mock('@src/app/useSurmaiContext.ts', () => ({ useSurmaiContext: () => screenIs }));

Object.defineProperty(document, 'fonts', { value: new EventTarget() });

const { ListSection } = await import('@src/components/trip/notes/ListSection.tsx');
const { useTripLists } = await import('@src/components/trip/notes/useTripLists.ts');
const { setReachable } = await import('@src/lib/offline/connectivity.ts');
const { clearSavedData, putSavedTrip } = await import('@src/lib/offline/savedData.ts');
const { getOutbox } = await import('@src/lib/offline/outbox.ts');

const travellers = [
  { id: 'a', legalName: 'Ada', email: 'ada@example.com' },
  { id: 'b', legalName: 'Ben', email: 'ben@example.com' },
] as unknown as TravellerProfile[];
const entry = (id: string, name: string, traveller: string, more: Partial<TripListItem> = {}) =>
  ({ id, trip: 't1', kind: 'packing', name, traveller, position: 1, created: id, ...more }) as TripListItem;
const items = [
  entry('1', 'White top', 'a', { category: 'Ada' }),
  entry('2', 'white top ', 'b', { category: 'Ben', quantity: 2 }),
  entry('3', 'Hat', 'a', { category: 'Ada', done: true }),
];

const Page = ({ trip }: { trip: Trip }) => (
  <Accordion multiple defaultValue={['packing']}>
    <ListSection kind="packing" trip={trip} lists={useTripLists('t1')} travellers={travellers} onUsed={() => {}} />
  </Accordion>
);
const show = (canUpdate = true) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <MantineProvider>
          <Page trip={{ id: 't1', name: 'Coast', canUpdate } as unknown as Trip} />
        </MantineProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );

// Without a connection, so what is ticked has to be kept on this device
beforeEach(async () => {
  setReachable(false);
  await putSavedTrip({
    savedAt: 1,
    trip: { id: 't1', name: 'Coast', canUpdate: true },
    transportations: [],
    lodgings: [],
    activities: [],
    expenses: [],
    attachments: [],
    travellers,
    collaborators: [],
    listItems: items,
    files: [],
    missingFiles: 0,
  } as unknown as SavedTrip);
});
afterEach(async () => {
  screenIs.isMobile = false;
  await clearSavedData();
  setReachable(true);
});

describe('packing for several people', () => {
  it('names a thing once, with a tick for each person', async () => {
    show();
    expect(await screen.findAllByText(/^white top$/i)).toHaveLength(1);
    const chips = within(screen.getByRole('row', { name: /White top/ })).getAllByRole('checkbox');
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual(['White top, Ada', 'white top, Ben × 2']);
    // The categories only say whose it is, so there are no headings for them
    expect(screen.queryByRole('heading', { name: /Ada|Ben/ })).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2 packed')).toBeInTheDocument();
  });

  it('has the ticks under the name on a phone', async () => {
    screenIs.isMobile = true;
    show();
    const chips = within(await screen.findByRole('group', { name: 'White top' })).getAllByRole('checkbox');
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual(['White top, Ada', 'white top, Ben × 2']);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('ticks one person with the keyboard and without a connection', async () => {
    show();
    const chip = await screen.findByRole('checkbox', { name: 'white top, Ben × 2' });
    chip.focus();
    await userEvent.keyboard(' ');
    expect(chip).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'White top, Ada' })).not.toBeChecked();
    await waitFor(async () => {
      const waiting = await getOutbox();
      expect(waiting.map(({ recordId, fields }) => [recordId, Object.keys(fields || {}), fields?.done?.new])).toEqual([['2', ['done'], true]]);
    });
    expect(screen.getByText('1 of 2 packed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'White top, Ada' }));
    expect(await screen.findByText('2 of 2 packed')).toBeInTheDocument();
  });

  it('shows single entries for one person', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: /^Ben/ }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Edit white top' })).toBeInTheDocument();
  });

  it('reaches the entry of each person to change or delete it', async () => {
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Change White top' }));
    expect(await screen.findByRole('menuitem', { name: 'Edit for Ada', hidden: true })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete for Ben', hidden: true }));
    await waitFor(async () => {
      expect((await getOutbox()).map(({ recordId, action }) => [recordId, action])).toEqual([['2', 'delete']]);
    });
    expect(screen.queryByRole('checkbox', { name: /white top, Ben/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'White top, Ada' })).toBeInTheDocument();
  });

  it('lets someone who may only read the trip tick what is theirs', async () => {
    show(false);
    expect(await screen.findByRole('checkbox', { name: 'white top, Ben × 2' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'White top, Ada' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Change White top' })).not.toBeInTheDocument();
  });
});
