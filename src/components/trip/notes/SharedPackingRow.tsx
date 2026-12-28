import { ActionIcon, Menu } from '@mantine/core';
import { IconCheck, IconDots, IconPencil, IconTrash } from '@tabler/icons-react';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import classes from '@src/components/trip/notes/Lists.module.css';
import { isPacked } from '@src/lib/packingRows.ts';

import type { PackingRow } from '@src/lib/packingRows.ts';
import type { TripListItem } from '@src/types/trips.ts';

/** One person's tick for a thing that several people pack. */
const PersonChip = ({
  item,
  person,
  disabled,
  onToggle,
}: {
  item: TripListItem;
  person: string;
  disabled: boolean;
  onToggle: (done: boolean) => void;
}) => {
  // Ticked in the same moment it is tapped; the lists follow a moment later
  const done = !!item.done;
  const [ticked, setTicked] = useState(done);
  const [lastDone, setLastDone] = useState(done);
  if (lastDone !== done) {
    setLastDone(done);
    setTicked(done);
  }
  const count = item.quantity && item.quantity > 0 ? ` × ${item.quantity}` : '';
  return (
    <label className={classes.chipPerson} data-done={ticked || undefined}>
      <input
        type="checkbox"
        aria-label={`${item.name.trim()}, ${person}${count}`}
        checked={ticked}
        disabled={disabled}
        // Saved as it is ticked, so it does not hold back an app update
        data-saves-itself
        onChange={(event) => {
          setTicked(event.currentTarget.checked);
          onToggle(event.currentTarget.checked);
        }}
      />
      <span className={classes.chipBox} aria-hidden>
        {ticked && <IconCheck size={13} stroke={3} />}
      </span>
      <span aria-hidden>
        {person}
        {count}
      </span>
    </label>
  );
};

/** A thing that several people pack: its name once, and a tick for each of them. */
export const SharedPackingRow = ({
  row,
  tripId,
  personName,
  canEdit,
  canTick,
  onToggle,
  onEdit,
  onDelete,
}: {
  row: PackingRow;
  tripId: string;
  personName: (item: TripListItem) => string;
  canEdit: boolean;
  /** Someone who may only read the trip can still tick what is theirs */
  canTick: (item: TripListItem) => boolean;
  onToggle: (item: TripListItem, done: boolean) => void;
  onEdit: (item: TripListItem) => void;
  onDelete: (item: TripListItem) => void;
}) => {
  const { t } = useTranslation();
  // The same words for everyone are said once
  const notes = [...new Set(row.items.map((item) => item.notes?.trim()).filter(Boolean))];
  const forAll = notes.length === 1 && row.items.every((item) => item.notes?.trim() === notes[0]);

  return (
    <li className={classes.row} data-shared data-done={isPacked(row) || undefined}>
      <div className={classes.main}>
        <div className={classes.name}>{row.name}</div>
        {forAll ? (
          <div className={classes.notes}>{notes[0]}</div>
        ) : (
          row.items
            .filter((item) => item.notes?.trim())
            .map((item) => (
              <div key={item.id} className={classes.notes}>
                {personName(item)}: {item.notes}
              </div>
            ))
        )}
        <div className={classes.chips} role="group" aria-label={row.name}>
          {row.items.map((item) => (
            <Fragment key={item.id}>
              <PersonChip
                item={item}
                person={personName(item)}
                disabled={!canTick(item)}
                onToggle={(done) => onToggle(item, done)}
              />
              <NotSyncedBadge tripId={tripId} recordId={item.id} />
            </Fragment>
          ))}
        </div>
      </div>
      {canEdit && (
        <div className={classes.actions}>
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                size="lg"
                aria-label={t('list_change_entry', 'Change {{name}}', { name: row.name })}
              >
                <IconDots size={18} stroke={1.6} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {row.items.map((item) => (
                <Menu.Item key={item.id} leftSection={<IconPencil size={16} />} onClick={() => onEdit(item)}>
                  {t('list_edit_for', 'Edit for {{person}}', { person: personName(item) })}
                </Menu.Item>
              ))}
              <Menu.Divider />
              {row.items.map((item) => (
                <Menu.Item
                  key={item.id}
                  color="red"
                  leftSection={<IconTrash size={16} />}
                  onClick={() => onDelete(item)}
                >
                  {t('list_delete_for', 'Delete for {{person}}', { person: personName(item) })}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        </div>
      )}
    </li>
  );
};
