import type { TravellerProfile, TripListItem } from '@src/types/trips.ts';

const same = (text: string | undefined) => (text || '').trim().toLowerCase();

/** One thing to pack, with the entry of each person who packs it. */
export type PackingRow = {
  /** Of the first entry, which stays while others are ticked */
  id: string;
  name: string;
  category: string;
  items: TripListItem[];
};

/**
 * The packing list with each thing once: entries with the same name for
 * different people are one row. The same thing twice for one person stays
 * twice, so nothing is hidden. A category that only repeats whose entry it is
 * says nothing about the thing, so it does not count as one.
 */
export const packingRows = (
  items: TripListItem[],
  travellers: TravellerProfile[]
): PackingRow[] => {
  const nameOf = new Map(travellers.map(({ id, legalName }) => [id, same(legalName)]));
  const rows: PackingRow[] = [];
  for (const item of items) {
    const owner = item.traveller || '';
    const category = same(item.category) === (nameOf.get(owner) || '') ? '' : (item.category || '').trim();
    const row = rows.find(
      (candidate) =>
        same(candidate.name) === same(item.name) && !candidate.items.some((entry) => (entry.traveller || '') === owner)
    );
    if (row) {
      row.items.push(item);
      row.category ||= category;
    } else {
      rows.push({ id: item.id, name: item.name.trim(), category, items: [item] });
    }
  }
  return rows;
};

/** A thing is packed once everyone has packed it. */
export const isPacked = (row: PackingRow) => row.items.every((item) => item.done);
