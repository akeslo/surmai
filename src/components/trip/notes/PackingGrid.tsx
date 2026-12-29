import { useTranslation } from 'react-i18next';

import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import classes from '@src/components/trip/notes/PackingGrid.module.css';
import { PackingMenu, PackingNotes, PersonTick } from '@src/components/trip/notes/SharedPackingRow.tsx';
import { isPacked } from '@src/lib/packingRows.ts';

import type { PackingRow } from '@src/lib/packingRows.ts';
import type { TripListItem } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

/** The things to pack against the people who pack them, where there is room for columns. */
export const PackingGrid = ({
  title,
  groups,
  people,
  tripId,
  personName,
  canEdit,
  canTick,
  formOf,
  onToggle,
  onEdit,
  onDelete,
}: {
  title: string;
  groups: { category: string; rows: PackingRow[] }[];
  /** A traveler's id, or nothing for what is shared */
  people: { id: string; name: string }[];
  tripId: string;
  personName: (item: TripListItem) => string;
  canEdit: boolean;
  canTick: (item: TripListItem) => boolean;
  /** The form of a row that is being changed */
  formOf: (row: PackingRow) => ReactNode;
  onToggle: (item: TripListItem, done: boolean) => void;
  onEdit: (item: TripListItem) => void;
  onDelete: (item: TripListItem) => void;
}) => {
  const { t } = useTranslation();
  const columns = people.length + (canEdit ? 2 : 1);
  const named = groups.length > 1 || !!groups[0]?.category;
  return (
    <div className={classes.scroller}>
      <table className={classes.grid} aria-label={title}>
        <thead>
          <tr>
            <th scope="col">{t('list_thing', 'Thing')}</th>
            {people.map(({ id, name }) => (
              <th key={id} scope="col" className={classes.person} title={name}>
                {name}
              </th>
            ))}
            {canEdit && <td />}
          </tr>
        </thead>
        {groups.map(({ category, rows }) => (
          <tbody key={category.toLowerCase()}>
            {named && (
              <tr className={classes.group}>
                <th scope="rowgroup" colSpan={columns}>
                  {category || t('list_no_category', 'Without a category')}
                  <span className="surmai-numbers">
                    {rows.filter(isPacked).length}/{rows.length}
                  </span>
                </th>
              </tr>
            )}
            {rows.map((row) => {
              const form = formOf(row);
              if (form) {
                return (
                  <tr key={row.id}>
                    <td colSpan={columns}>{form}</td>
                  </tr>
                );
              }
              return (
                <tr key={row.id} data-done={isPacked(row) || undefined}>
                  <th scope="row">
                    <span className={classes.name}>{row.name}</span>
                    <PackingNotes row={row} personName={personName} />
                  </th>
                  {people.map(({ id }) => {
                    const item = row.items.find((entry) => (entry.traveller || '') === id);
                    return (
                      <td key={id} className={classes.person}>
                        {item && (
                          <>
                            <PersonTick
                              item={item}
                              person={personName(item)}
                              disabled={!canTick(item)}
                              onToggle={(done) => onToggle(item, done)}
                              short
                            />
                            <NotSyncedBadge tripId={tripId} recordId={item.id} />
                          </>
                        )}
                      </td>
                    );
                  })}
                  {canEdit && (
                    <td className={classes.actions}>
                      <PackingMenu row={row} personName={personName} onEdit={onEdit} onDelete={onDelete} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
};
