import dayjs from 'dayjs';

import { dayString, toStoredDay } from '@src/lib/localTime.ts';

import type { TripListItem } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

// The name of a list entry may have 500 characters, its notes 5000
const NAME_LENGTH = 200;

export const DAY_NOTE_LENGTH = 5000;

/** The notes about each day, by YYYY-MM-DD, in the order they were written. */
export const dayNotesByDay = (items: TripListItem[] = []): Record<string, TripListItem[]> => {
  const byDay: Record<string, TripListItem[]> = {};
  for (const item of items) {
    if (item.kind !== 'day_note' || !item.due) continue;
    (byDay[dayString(item.due)] ||= []).push(item);
  }
  return byDay;
};

/** What a note says. Its name is the start of it, for places that list names. */
export const dayNoteText = (item: Pick<TripListItem, 'name' | 'notes'>) => item.notes || item.name;

/** How a note about a day is saved, or nothing when there is nothing to save. */
export const dayNoteValues = (text: string, day: Dayjs) => {
  const notes = text.trim().slice(0, DAY_NOTE_LENGTH);
  if (!notes) return undefined;
  const [firstLine] = notes.split('\n');
  return { kind: 'day_note' as const, name: firstLine.trim().slice(0, NAME_LENGTH), notes, due: toStoredDay(day) };
};

/** The days that have notes, to list even when nothing else is on them. */
export const daysWithNotes = (notes: Record<string, TripListItem[]>) => Object.keys(notes).map((day) => dayjs(day));
