import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/trip/areas/Rows.module.css';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { dueState } from '@src/lib/tripLists.ts';

import type { TripListItem } from '@src/types/trips.ts';

/** A to-do to tick off. Its own day says nothing on that day. */
export const TodoRow = ({ item, day }: { item: TripListItem; day?: string }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { trip, timeline, tripTravellers } = useTripScreen();
  const done = !!item.done;
  // Ticked in the same moment it is tapped; the lists follow a moment later
  const [ticked, setTicked] = useState(done);
  const [lastDone, setLastDone] = useState(done);
  if (lastDone !== done) {
    setLastDone(done);
    setTicked(done);
  }
  // Someone who may only read the trip can tick what is theirs, which the server checks as well
  const mine =
    !!user?.email &&
    tripTravellers.some(
      ({ id, email }) => id === item.traveller && email?.toLowerCase() === user.email.toLowerCase()
    );
  const person = tripTravellers.find(({ id }) => id === item.traveller)?.legalName;
  const due = dueState(item, timeline.now);
  const when =
    due && due.day.format('YYYY-MM-DD') !== day
      ? due.overdue
        ? t('list_due_overdue', 'Overdue: {{day}}', { day: due.day.format('MMM D') })
        : due.day.format('ddd, MMM D')
      : undefined;

  return (
    <li>
      <label className={classes.todo}>
        <input
          type="checkbox"
          checked={ticked}
          disabled={!trip.canUpdate && !mine}
          // Saved as it is ticked, so it does not hold back an app update
          data-saves-itself
          onChange={(event) => {
            setTicked(event.currentTarget.checked);
            void timeline.lists.update(item.id, { done: event.currentTarget.checked });
          }}
        />
        <span>
          {item.name}
          {(when || person || item.notes) && !ticked && (
            <small>{[when, person, item.notes].filter(Boolean).join(', ')}</small>
          )}
        </span>
      </label>
    </li>
  );
};
