import type { ListPriority, TripListItem } from '@src/types/trips.ts';

export const PRIORITIES: ListPriority[] = ['high', 'medium', 'low'];

// No priority is as important as medium: only what was marked stands out
const RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };
const rank = (item: Pick<TripListItem, 'priority'>) => RANK[item.priority || 'medium'];

const sameWords = (text: string | undefined) => (text || '').trim().toLowerCase();

export type ListGroup = { category: string; items: TripListItem[] };

/**
 * The entries under their categories, in the alphabet's order, after the ones
 * without. Inside a group what matters most comes first, and otherwise the
 * order stays as it was.
 */
export const groupItems = (items: TripListItem[]): ListGroup[] => {
  const groups = new Map<string, ListGroup>();
  for (const item of items) {
    const key = sameWords(item.category);
    const group = groups.get(key) || { category: (item.category || '').trim(), items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)))
    .map(([, group]) => ({ ...group, items: [...group.items].sort((a, b) => rank(a) - rank(b)) }));
};

/** The categories in use, once each, to pick from. */
export const categoriesOf = (items: TripListItem[]): string[] =>
  groupItems(items)
    .map((group) => group.category)
    .filter(Boolean);
