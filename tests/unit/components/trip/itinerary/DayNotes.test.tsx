import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { TripListItem } from '@src/types/trips';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

// A textarea that grows waits for the fonts, which jsdom does not have
Object.defineProperty(document, 'fonts', { value: new EventTarget() });

const { DayNotes } = await import('@src/components/trip/itinerary/DayNotes.tsx');

const day = dayjs('2026-06-02');
const note = { id: 'n1', kind: 'day_note', name: 'Street market', notes: 'Street market' } as unknown as TripListItem;
const lists = { add: vi.fn(), update: vi.fn(), remove: vi.fn() };
const draw = (props: { canEdit?: boolean; adding?: boolean; onAdded?: () => void }) =>
  render(<DayNotes day={day} notes={[note]} lists={lists} canEdit adding={false} onAdded={vi.fn()} {...props} />, {
    wrapper: MantineProvider,
  });

describe('DayNotes', () => {
  beforeEach(() => vi.clearAllMocks());

  it('changes a note in place', async () => {
    draw({});
    await userEvent.click(screen.getByRole('button', { name: 'Edit: Street market' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Edit note' }), ' at noon');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(lists.update).toHaveBeenCalledWith('n1', { name: 'Street market at noon', notes: 'Street market at noon' });
  });

  it('adds a note to its day', async () => {
    const onAdded = vi.fn();
    draw({ adding: true, onAdded });
    await userEvent.type(screen.getByRole('textbox', { name: 'Add a note' }), 'Buy water');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(lists.add).toHaveBeenCalledWith(expect.objectContaining({ kind: 'day_note', name: 'Buy water' }));
    expect(onAdded).toHaveBeenCalled();
  });

  it('lets someone who may only read the trip change nothing', () => {
    draw({ canEdit: false });
    expect(screen.getByText('Street market')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
