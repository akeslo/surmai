import { describe, expect, it } from 'vitest';

import { categoriesOf, groupItems } from '@src/lib/listGroups.ts';

import type { TripListItem } from '@src/types/trips.ts';

const item = (name: string, fields: Partial<TripListItem> = {}) =>
  ({ id: name, trip: 't1', kind: 'todo', name, ...fields }) as TripListItem;
const names = (items: TripListItem[]) =>
  groupItems(items).map((group) => [group.category, ...group.items.map((entry) => entry.name)]);

describe('groupItems', () => {
  it('leaves a list without categories in one group, in its order', () => {
    expect(names([item('b'), item('a')])).toEqual([['', 'b', 'a']]);
    expect(groupItems([])).toEqual([]);
  });

  it('puts what has no category first and the others in the order of the alphabet', () => {
    const items = [item('a', { category: 'Tickets' }), item('b', { category: 'House' }), item('c')];
    expect(names(items)).toEqual([
      ['', 'c'],
      ['House', 'b'],
      ['Tickets', 'a'],
    ]);
  });

  it('takes a category typed in other letters for the same one', () => {
    expect(names([item('a', { category: 'House' }), item('b', { category: ' house ' })])).toEqual([['House', 'a', 'b']]);
  });

  it('puts what matters most first, and one without a priority beside the medium ones', () => {
    const items = [
      item('low', { priority: 'low' }),
      item('none'),
      item('medium', { priority: 'medium' }),
      item('high', { priority: 'high' }),
    ];
    expect(names(items)).toEqual([['', 'high', 'none', 'medium', 'low']]);
    expect(items[0].name).toBe('low');
  });
});

describe('categoriesOf', () => {
  it('names each category once', () => {
    const items = [item('a', { category: 'House' }), item('b', { category: 'house' }), item('c'), item('d', { category: 'Car' })];
    expect(categoriesOf(items)).toEqual(['Car', 'House']);
  });
});
