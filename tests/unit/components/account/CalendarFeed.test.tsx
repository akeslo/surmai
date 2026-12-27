import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { feedAddresses } from '@src/lib/calendarFeed';

import { withQueryClient } from '@tests/unit/helpers/queryClient';

const api = { getCalendarFeed: vi.fn(), renewCalendarFeed: vi.fn(), turnOffCalendarFeed: vi.fn() };
vi.mock('@src/lib/api/pocketbase/calendarFeed.ts', () => api);
vi.mock('@src/lib/api/pocketbase/pocketbase.ts', () => ({ pocketBaseUrl: 'https://trips.example.test' }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

const { CalendarFeed } = await import('@src/components/account/CalendarFeed.tsx');

describe('CalendarFeed', () => {
  it('gives an address only to who asks for one', async () => {
    api.getCalendarFeed.mockResolvedValue({ path: '' });
    api.renewCalendarFeed.mockResolvedValue({ path: '/api/surmai/calendar/secret.ics' });
    const Wrapper = withQueryClient();
    render(
      <MantineProvider>
        <Wrapper>
          <CalendarFeed />
        </Wrapper>
      </MantineProvider>
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Create an address' }));
    expect(await screen.findByTestId('calendar-feed-address')).toHaveTextContent(
      'https://trips.example.test/api/surmai/calendar/secret.ics'
    );
    expect(screen.getByRole('link', { name: 'Subscribe on this device' })).toHaveAttribute(
      'href',
      'webcal://trips.example.test/api/surmai/calendar/secret.ics'
    );
  });

  it('keeps the port of a server at home', () => {
    expect(feedAddresses('/a.ics', 'http://localhost:9000').subscribe).toBe('webcal://localhost:9000/a.ics');
  });
});
