import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { BookingEnd } from '@src/lib/untimed';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));

const { BookingTimeField } = await import('@src/components/trip/BookingTimeField.tsx');

const Field = ({ onChange }: { onChange: (untimed: BookingEnd[]) => void }) => {
  const [untimed, setUntimed] = useState<BookingEnd[]>(['end']);
  return (
    <MantineProvider>
      <BookingTimeField
        end="start"
        untimed={untimed}
        onUntimedChange={(ends) => {
          setUntimed(ends);
          onChange(ends);
        }}
        label="Check-In"
        valueFormat="YYYY-MM-DD HH:mm"
        defaultValue="2026-06-01 15:00:00"
      />
    </MantineProvider>
  );
};

describe('BookingTimeField', () => {
  it('takes the time away and gives it back, without touching the other end', async () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);
    expect(screen.getByText('2026-06-01 15:00')).toBeInTheDocument();

    const noTime = screen.getByRole('checkbox', { name: 'Check-In: No set time' });
    await userEvent.click(noTime);
    expect(onChange).toHaveBeenLastCalledWith(['end', 'start']);
    expect(screen.queryByText('2026-06-01 15:00')).not.toBeInTheDocument();
    expect(screen.getByText('Jun 1, 2026')).toBeInTheDocument();

    await userEvent.click(noTime);
    expect(onChange).toHaveBeenLastCalledWith(['end']);
  });
});
