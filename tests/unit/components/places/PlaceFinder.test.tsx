import { MantineProvider } from '@mantine/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@tests/unit/helpers/queryClient.tsx';

import type { Trip } from '@src/types/trips.ts';

vi.mock('@src/lib/api', () => ({ findPlaces: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback, i18n: { language: 'en-US' } }),
}));

const { findPlaces } = await import('@src/lib/api');
const { PlaceFinder } = await import('@src/components/places/PlaceFinder.tsx');

const trip = {
  id: 'trip-1',
  destinations: [{ id: 'paris', name: 'Paris', latitude: '48.8', longitude: '2.3' }],
} as unknown as Trip;
const museum = { id: 'way/7', name: 'City Museum', kind: 'museum', address: '1 Shore Road', latitude: 48, longitude: 2 };

const show = (onPick = vi.fn().mockResolvedValue(undefined)) => {
  render(
    <MantineProvider>
      <QueryClientProvider client={createTestQueryClient()}>
        <PlaceFinder trip={trip} pickLabel="Add" pickedLabel="Added" onPick={onPick} />
      </QueryClientProvider>
    </MantineProvider>
  );
  return onPick;
};

describe('PlaceFinder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(findPlaces).mockResolvedValue([museum]);
  });

  it('searches when asked to and not while typing', async () => {
    show();
    await userEvent.type(screen.getByRole('textbox', { name: 'Name or address' }), 'museum');
    expect(findPlaces).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(findPlaces).toHaveBeenCalledTimes(1);
    expect(findPlaces).toHaveBeenCalledWith('trip-1', { query: 'museum', destinationId: 'paris', language: 'en-US' });
  });

  it('gives back the place that was picked, once', async () => {
    const onPick = show();
    await userEvent.type(screen.getByRole('textbox', { name: 'Name or address' }), 'museum{Enter}');
    await userEvent.click(await screen.findByRole('button', { name: 'Add: City Museum' }));
    expect(onPick).toHaveBeenCalledWith(museum);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Added: City Museum' })).toBeDisabled());
  });

  it('says so when nothing is found and when the search fails', async () => {
    vi.mocked(findPlaces).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('502'));
    show();
    await userEvent.type(screen.getByRole('textbox', { name: 'Name or address' }), 'xyz{Enter}');
    expect(await screen.findByText(/Nothing found/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText(/did not answer/)).toBeInTheDocument();
  });
});
