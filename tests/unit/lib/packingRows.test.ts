import { describe, expect, it } from 'vitest';

import { isPacked, packingRows } from '@src/lib/packingRows';

import type { TravellerProfile, TripListItem } from '@src/types/trips';

const people = [
  { id: 'a', legalName: 'Ada' },
  { id: 'b', legalName: 'Ben Example' },
  { id: 'c', legalName: 'Cleo' },
] as unknown as TravellerProfile[];

let count = 0;
const item = (name: string, traveller = '', more: Partial<TripListItem> = {}) =>
  ({ id: `i${++count}`, trip: 't', kind: 'packing', name, traveller, ...more }) as TripListItem;
const shape = (items: TripListItem[]) =>
  packingRows(items, people).map(({ name, items: entries }) => [name, ...entries.map((entry) => entry.traveller)]);

describe('packing rows', () => {
  it('shows a thing once when several people pack it, whatever its letters and quantity', () => {
    expect(
      shape([item('White top', 'a'), item('Hat', 'a'), item(' white TOP ', 'b', { quantity: 3 }), item('White top', 'c')])
    ).toEqual([
      ['White top', 'a', 'b', 'c'],
      ['Hat', 'a'],
    ]);
  });

  it('hides nothing: the same thing twice for one person stays twice', () => {
    expect(shape([item('Socks', 'a'), item('Socks', 'a'), item('Socks', 'b')])).toEqual([
      ['Socks', 'a', 'b'],
      ['Socks', 'a'],
    ]);
  });

  it('puts what is for everyone in the same row', () => {
    expect(shape([item('Sun cream'), item('Sun cream', 'a')])).toEqual([['Sun cream', '', 'a']]);
  });

  it('does not split by a category that only says whose it is', () => {
    const rows = packingRows(
      [item('Hat', 'a', { category: 'Ada' }), item('Hat', 'b', { category: ' ben example' }), item('Hat', 'c', { category: 'Clothes' })],
      people
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].category).toBe('Clothes');
    expect(packingRows([item('Cap', 'a', { category: 'Ada' })], people)[0].category).toBe('');
    // Somebody else's name is a category like any other
    expect(packingRows([item('Cap', 'a', { category: 'Cleo' })], people)[0].category).toBe('Cleo');
  });

  it('is packed when everyone has packed it', () => {
    const [half] = packingRows([item('Hat', 'a', { done: true }), item('Hat', 'b')], people);
    const [all] = packingRows([item('Hat', 'a', { done: true }), item('Hat', 'b', { done: true })], people);
    expect([isPacked(half), isPacked(all)]).toEqual([false, true]);
  });
});
