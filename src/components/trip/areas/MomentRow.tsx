import { UnstyledButton } from '@mantine/core';
import { IconPlane } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import { entryCode, isWaiting, journeyEnds, useEntryText } from '@src/components/trip/areas/entryText.ts';
import classes from '@src/components/trip/areas/Rows.module.css';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { FlightStatusLine } from '@src/components/trip/transportation/FlightStatusLine.tsx';
import { townOf } from '@src/lib/sleepStrip.ts';
import { countNights, formatTime } from '@src/lib/time.ts';

import type { Moment } from '@src/lib/tripMoments.ts';
import type { Lodging } from '@src/types/trips.ts';

export const WaitingLabel = () => {
  const { t } = useTranslation();
  return <span className={classes.waiting}>{t('booking_pending', 'Pending')}</span>;
};

/** One thing on a day. A tap opens it. */
export const MomentRow = ({ moment, over }: { moment: Moment; over?: boolean }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { openEntry, openId, trip } = useTripScreen();
  const { ofMoment } = useEntryText();
  const { entry, kind } = moment;
  const text = ofMoment(moment);
  const code = entryCode(entry);
  const flight = entry.kind === 'transportation' && entry.entry.type === 'flight' && kind === 'depart';
  const ends = flight ? journeyEnds(entry) : undefined;
  const lands =
    flight && moment.endTime
      ? t('trip_lands', 'lands {{time}}', { time: formatTime(moment.endTime, user) })
      : kind === 'activity' && moment.endTime && dayjs(moment.endTime).isSame(moment.time, 'day')
        ? t('itinerary_until', 'until {{time}}', { time: formatTime(moment.endTime, user) })
        : undefined;

  return (
    <li>
      <UnstyledButton
        className={classes.row}
        data-over={over || undefined}
        aria-current={openId === entry.entry.id || undefined}
        onClick={() => openEntry({ kind: entry.kind, id: entry.entry.id })}
      >
        <span className={`${classes.time} surmai-numbers`}>
          {moment.time ? (
            <>
              {moment.by && <small>{t('trip_by', 'by')}</small>}
              {formatTime(moment.time, user)}
            </>
          ) : (
            <small>{t('trip_no_time', 'No time saved')}</small>
          )}
        </span>
        <span className={classes.dot} aria-hidden />
        <span className={classes.main}>
          {ends ? (
            <b className={classes.flight} aria-label={text.title}>
              {ends.from.code} <IconPlane size={20} stroke={1.75} aria-hidden /> {ends.to.code}
            </b>
          ) : (
            <b>{text.title}</b>
          )}
          {(text.subtitle || lands) && (
            <span className={classes.sub}>{[text.subtitle, lands].filter(Boolean).join(', ')}</span>
          )}
          {code && !over && kind !== 'check_out' && kind !== 'arrive' && (
            <span className={classes.code}>
              {t('trip_code', 'Code')} <b>{code}</b>
            </span>
          )}
          {flight && !over && <FlightStatusLine transportation={entry.entry} />}
          <NotSyncedBadge tripId={trip.id} recordId={entry.entry.id} />
        </span>
        {isWaiting(entry) && !over && <WaitingLabel />}
      </UnstyledButton>
    </li>
  );
};

/** Where a night is spent, in the colour it has in the strip. */
export const SleepRow = ({ stay, day }: { stay: Lodging; day: string }) => {
  const { t } = useTranslation();
  const { openEntry, openId, stayColor, trip } = useTripScreen();
  const night = dayjs(day).diff(dayjs(stay.startDate).startOf('day'), 'day') + 1;
  const nights = countNights(stay.startDate, stay.endDate);
  return (
    <li>
      <UnstyledButton
        className={classes.row}
        aria-current={openId === stay.id || undefined}
        onClick={() => openEntry({ kind: 'lodging', id: stay.id })}
      >
        <span className={classes.time}>{t('trip_night', 'Night')}</span>
        <span className={classes.dot} style={{ borderColor: stayColor(stay), background: stayColor(stay) }} aria-hidden />
        <span className={classes.main}>
          <b>{t('trip_sleep_at', 'Sleep at {{name}}', { name: stay.name })}</b>
          <span className={classes.sub}>
            {[
              townOf(stay, trip) || stay.address,
              nights > 1 && t('trip_night_of', 'night {{night}} of {{nights}}', { night, nights }),
            ]
              .filter(Boolean)
              .join(', ')}
          </span>
        </span>
      </UnstyledButton>
    </li>
  );
};
