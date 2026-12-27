import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';

import { itineraryDays } from '@src/components/trip/itinerary/helper';
import { dayNotesByDay, dayNoteText, daysWithNotes, dayNoteValues } from '@src/lib/dayNotes';

import type { TripListItem } from '@src/types/trips';

const note = (id: string, due: string, kind = 'day_note') =>
  ({ id, kind, due, name: 'Street market', notes: 'Street market\nuntil noon' }) as unknown as TripListItem;

describe('notes about a day', () => {
  it('files each under its day, whatever the time zone here', () => {
    const notes = dayNotesByDay([
      note('a', '2026-06-02 00:00:00.000Z'),
      note('b', '2026-06-02 00:00:00.000Z'),
      note('todo', '2026-06-02 00:00:00.000Z', 'todo'),
    ]);
    expect(Object.keys(notes)).toEqual(['2026-06-02']);
    expect(notes['2026-06-02'].map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('keeps the whole text and names a note by its first line', () => {
    const values = dayNoteValues('  Street market\nuntil noon ', dayjs('2026-06-02'));
    expect(values).toMatchObject({ kind: 'day_note', name: 'Street market', notes: 'Street market\nuntil noon' });
    expect(values?.due).toContain('2026-06-02');
    expect(dayNoteText(values!)).toBe('Street market\nuntil noon');
  });

  it('saves nothing for an empty note', () => {
    expect(dayNoteValues(' \n ', dayjs('2026-06-02'))).toBeUndefined();
  });

  it('lists a day outside the trip that has a note', () => {
    const trip = { startDate: '2026-06-01T00:00:00', endDate: '2026-06-02T00:00:00' };
    const extra = daysWithNotes(dayNotesByDay([note('a', '2026-05-30 00:00:00.000Z')]));
    expect(itineraryDays(trip, {}, {}, {}, extra).map(({ day }) => day.format('MM-DD'))).toEqual([
      '05-30',
      '06-01',
      '06-02',
    ]);
  });
});
