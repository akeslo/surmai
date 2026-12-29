import { MantineProvider } from '@mantine/core';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';

const createTrip = vi.fn(async (_: unknown) => ({ id: 'new' }));

vi.mock('@src/lib/api', () => ({ createTrip }));
vi.mock('@src/auth/useCurrentUser.ts', () => ({ useCurrentUser: () => ({ user: { id: 'u1' } }) }));
vi.mock('@src/components/nav/Header.tsx', () => ({ Header: () => null }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_: string, fallback: string) => fallback }) }));
// Sets the dates in two steps, as the calendar does
vi.mock('@src/components/trip/basic/EditTripBasicForm.tsx', () => ({
  EditTripBasicForm: ({ form }: { form: { setFieldValue: (field: string, value: unknown) => void } }) => (
    <>
      <button type="button" onClick={() => form.setFieldValue('dateRange', ['2027-03-10', null])}>
        first day
      </button>
      <button type="button" onClick={() => form.setFieldValue('dateRange', ['2027-03-10', '2027-03-14'])}>
        last day
      </button>
    </>
  ),
}));

const { CreateNewTrip } = await import('@src/pages/trips/CreateNewTrip.tsx');

it('creates the trip when the dates are the last thing filled in', async () => {
  const user = userEvent.setup();
  render(
    <MantineProvider>
      <MemoryRouter>
        <CreateNewTrip />
      </MemoryRouter>
    </MantineProvider>
  );
  await user.click(screen.getByText('first day'));
  await user.click(screen.getByRole('button', { name: 'Create Trip' }));
  expect(createTrip).not.toHaveBeenCalled();
  await user.click(screen.getByText('last day'));
  await user.click(screen.getByRole('button', { name: 'Create Trip' }));
  await waitFor(() => expect(createTrip).toHaveBeenCalledOnce());
});
