import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

const { BookingStatusBadge, BookingStatusSelect } = await import('@src/components/trip/BookingStatus.tsx');

describe('BookingStatusBadge', () => {
  it('says how a booking stands', () => {
    render(<BookingStatusBadge status="pending" />, { wrapper: MantineProvider });
    expect(screen.getByText('Pending')).toBeInTheDocument();
  });

  it('says nothing about a booking nobody has marked', () => {
    render(<BookingStatusBadge status="" />, { wrapper: MantineProvider });
    expect(screen.queryByText(/Pending|Confirmed/)).not.toBeInTheDocument();
  });
});

describe('BookingStatusSelect', () => {
  it('offers pending and confirmed', async () => {
    const onChange = vi.fn();
    render(<BookingStatusSelect value="" onChange={onChange} />, { wrapper: MantineProvider });
    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    await userEvent.click(screen.getByRole('option', { name: 'Confirmed', hidden: true }));
    expect(onChange).toHaveBeenCalledWith('confirmed');
  });
});
