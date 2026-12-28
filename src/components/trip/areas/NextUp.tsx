import { UnstyledButton } from '@mantine/core';
import { IconDirections, IconInfoCircle, IconPlane } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { CodeCopy } from '@src/components/trip/areas/CodeCopy.tsx';
import {
  entryCode,
  entryNotes,
  howFar,
  isWaiting,
  journeyEnds,
  placeOf,
  useEntryText,
} from '@src/components/trip/areas/entryText.ts';
import { WaitingLabel } from '@src/components/trip/areas/MomentRow.tsx';
import classes from '@src/components/trip/areas/NextUp.module.css';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { FlightStatusLine } from '@src/components/trip/transportation/FlightStatusLine.tsx';
import { getWayTo } from '@src/lib/places.ts';
import { formatTime } from '@src/lib/time.ts';

import type { Moment } from '@src/lib/tripMoments.ts';

/** What is next, large enough to read at arm's length, with its code and the way there. */
export const NextUp = ({ moment, running = false }: { moment: Moment; running?: boolean }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { openEntry, timeline } = useTripScreen();
  const { ofMoment } = useEntryText();
  const { now, today } = timeline;
  const { entry } = moment;
  const text = ofMoment(moment);
  const flight = entry.kind === 'transportation' && entry.entry.type === 'flight' ? entry.entry : undefined;
  const ends = flight && journeyEnds(entry);
  const live = flight && timeline.live[flight.id];
  const code = entryCode(entry);
  // The first lines of the notes; all of them are a tap away
  const notes = entryNotes(entry);
  // In the air the way to the airport is no use any more: the way from the other one is
  const place = placeOf(flight && running ? { ...moment, kind: 'arrive' } : moment);

  const starts = live?.departure || moment.at;
  const lands = live?.arrival || moment.endsAt;
  const until = running && moment.endTime && dayjs(moment.endTime).isSame(moment.time, 'day') ? moment.endTime : undefined;
  const far = !moment.time
    ? moment.day === today
      ? undefined
      : howFar(t, moment.at, now, moment.day, today)
    : running
      ? until
        ? t('itinerary_until', 'until {{time}}', { time: formatTime(until, user) })
        : t('trip_now', 'now')
      : flight && !starts.isAfter(now)
        ? t('trip_not_left', 'not left yet')
        : howFar(t, starts, now, moment.day, today);
  const wrongDay = moment.day !== today && !running;

  return (
    <section className={classes.block} aria-label={t('trip_next', 'What is next')}>
      {ends ? (
        <>
          <div className={classes.when}>
            <h3>
              {running && live?.state !== 'cancelled'
                ? t('flight_status_departed', 'In the air')
                : t('trip_your_flight', 'Your flight')}
            </h3>
            <span>
              {running
                ? lands?.isAfter(now)
                  ? t('trip_lands_far', 'lands {{far}}', { far: howFar(t, lands, now, today, today) })
                  : t('trip_landing', 'landing now')
                : far}
            </span>
          </div>
          <div className={`${classes.pass} surmai-numbers`}>
            <div>
              <b>{ends.from.code}</b>
              {moment.time && <span>{formatTime(moment.time, user)}</span>}
              {ends.from.name && ends.from.name !== ends.from.code && <small>{ends.from.name}</small>}
            </div>
            <IconPlane size={30} stroke={1.75} aria-label={t('trip_to', 'to')} role="img" />
            <div>
              <b>{ends.to.code}</b>
              {moment.endTime && <span>{formatTime(moment.endTime, user)}</span>}
              {ends.to.name && ends.to.name !== ends.to.code && <small>{ends.to.name}</small>}
            </div>
          </div>
          <p>
            {[text.subtitle, wrongDay && dayjs(moment.day).format('ddd, MMM D')].filter(Boolean).join(', ')}{' '}
            {isWaiting(entry) && <WaitingLabel />}
          </p>
          <div className={classes.status}>
            <FlightStatusLine transportation={flight} onDark />
          </div>
        </>
      ) : (
        <>
          <div className={`${classes.when} surmai-numbers`}>
            <b>
              {moment.time ? (
                <>
                  {moment.by && <small>{t('trip_by', 'by')} </small>}
                  {formatTime(moment.time, user)}
                </>
              ) : (
                <small>{t('trip_no_time', 'No time saved')}</small>
              )}
            </b>
            {far && <span>{far}</span>}
          </div>
          <h3>
            {text.title} {isWaiting(entry) && <WaitingLabel />}
          </h3>
          {(text.subtitle || wrongDay) && (
            <p>{[wrongDay && dayjs(moment.day).format('ddd, MMM D'), text.subtitle].filter(Boolean).join(', ')}</p>
          )}
        </>
      )}

      {code && <CodeCopy code={code} label={t('trip_confirmation', 'Confirmation')} className={classes.code} />}

      {notes && (
        <div className={classes.tip}>
          <IconInfoCircle size={20} stroke={1.75} aria-hidden />
          <span>{notes}</span>
        </div>
      )}

      <div className={classes.actions}>
        {place && (
          <a className={classes.main} href={getWayTo(user, place)} target="_blank" rel="noopener noreferrer">
            <IconDirections size={24} stroke={1.75} aria-hidden />
            {ends
              ? t('trip_directions_to', 'Directions to {{place}}', {
                  place: running ? ends.to.code : ends.from.code,
                })
              : t('directions', 'Directions')}
          </a>
        )}
        <UnstyledButton
          className={place ? classes.other : classes.main}
          onClick={() => openEntry({ kind: entry.kind, id: entry.entry.id })}
        >
          {t('trip_details', 'Details')}
        </UnstyledButton>
      </div>
    </section>
  );
};
