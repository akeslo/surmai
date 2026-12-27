import { describe, expect, it } from 'vitest';

import { buildAgenda } from '@src/lib/agenda';
import { formatSpan } from '@src/lib/time';
import { bookingTime, isUntimed, placeholderTime } from '@src/lib/untimed';

import type { User } from '@src/types/auth';
import type { Lodging, Trip } from '@src/types/trips';

const user = { timeFormat: '24' } as User;

describe('bookings without a time', () => {
  it('stores a placeholder that covers the whole day', () => {
    expect(placeholderTime('2026-06-01T14:30:00', 'start', ['start', 'end'])).toBe('2026-06-01T00:00:00');
    expect(placeholderTime('2026-06-03', 'end', ['start', 'end'])).toBe('2026-06-03T23:59:00');
  });

  it('leaves a time that is known alone', () => {
    expect(placeholderTime('2026-06-01T14:30:00', 'start', ['end'])).toBe('2026-06-01T14:30:00');
    expect(placeholderTime(undefined, 'end', ['end'])).toBeUndefined();
  });

  it('never shows the placeholder', () => {
    const stay = { startDate: '2026-06-01T00:00:00', endDate: '2026-06-03T11:00:00', untimed: ['start' as const] };
    expect(isUntimed(stay, 'start')).toBe(true);
    expect(bookingTime(stay, 'start', user)).toBeUndefined();
    expect(bookingTime(stay, 'end', user)).toBe('11:00');
  });

  it('shows the days of a span, and only the times that are known', () => {
    const span = (untimed: string[]) => formatSpan('2026-06-01T00:00:00', '2026-06-03T23:59:00', user, untimed);
    expect(span(['start', 'end']).whenMeta).toBeUndefined();
    expect(span(['start']).whenMeta).toBe('23:59');
    expect(span([]).whenMeta).toBe('00:00 → 23:59');
    expect(span(['start', 'end']).when).toContain('Jun 1');
  });

  it('tells the home page which events have no time', () => {
    const lodging = {
      id: 'stay',
      startDate: '2026-06-01T00:00:00',
      endDate: '2026-06-03T11:00:00',
      untimed: ['start'],
    } as unknown as Lodging;
    const agenda = buildAgenda([{ trip: { id: 'trip' } as unknown as Trip, lodgings: [lodging] }]);
    expect(agenda.map(({ kind, untimed }) => [kind, !!untimed])).toEqual([
      ['check_in', true],
      ['check_out', false],
    ]);
  });
});
