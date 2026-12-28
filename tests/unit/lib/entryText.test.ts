import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import { howFar, nightsText } from '@src/components/trip/areas/entryText';
import { atTime } from '@src/lib/hooks/useAddFromLink';

import type { TFunction } from 'i18next';

const t = ((_key: string, text: string, values: Record<string, unknown> = {}) =>
  text.replace(/{{(\w+)}}/g, (_match, name) => String(values[name]))) as unknown as TFunction;
const now = dayjs('2027-03-01T12:00:00');
const far = (minutes: number, day = '2027-03-01') => howFar(t, now.add(minutes, 'minute'), now, day, '2027-03-01');

describe('howFar', () => {
  it('says how long it still takes', () => {
    expect([far(0), far(15), far(60), far(665)]).toEqual(['now', 'in 15 min', 'in 1 hr', 'in 11 hr 5 min']);
    expect(far(26 * 60, '2027-03-02')).toBe('tomorrow');
    expect(far(70 * 60, '2027-03-04')).toBe('in 3 days');
  });
});

describe('nightsText', () => {
  it('names the month once', () => {
    const join = (from: string, to: string) => `${from} to ${to}`;
    expect(nightsText('2027-01-04', '2027-01-04', join)).toBe('Jan 4');
    expect(nightsText('2027-01-04', '2027-01-06', join)).toBe('Jan 4 to 6');
    expect(nightsText('2027-01-30', '2027-02-02', join)).toBe('Jan 30 to Feb 2');
  });
});

describe('atTime', () => {
  it('is the time on the clock wherever this device is', () => {
    expect(dayjs(atTime('2027-01-04', '15:00')).format('YYYY-MM-DD HH:mm')).toBe('2027-01-04 15:00');
    expect(atTime(undefined, '15:00')).toBeUndefined();
  });
});
