import { UnstyledButton } from '@mantine/core';
import { Children, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/trip/areas/Timeline.module.css';
import { formatTime } from '@src/lib/time.ts';
import { clockIn } from '@src/lib/tripMoments.ts';

import type { Dayjs } from 'dayjs';
import type { ReactNode } from 'react';

/** How much of what is over stands above the present without asking */
const LAST = 2;

/** What happens on a day along one line, first things first. */
export const Timeline = ({ label, children }: { label: string; children: ReactNode }) => (
  <ul className={classes.line} aria-label={label}>
    {children}
  </ul>
);

/** What is over: the last things of it, and the others after a tap. */
export const Earlier = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const rows = Children.toArray(children);
  // One more takes no more room than the button would
  const hidden = all || rows.length <= LAST + 1 ? 0 : rows.length - LAST;
  return (
    <>
      {hidden > 0 && (
        <li className={classes.earlier}>
          <UnstyledButton onClick={() => setAll(true)}>
            {t('trip_show_earlier', 'Show {{number}} earlier', { number: hidden })}
          </UnstyledButton>
        </li>
      )}
      {rows.slice(hidden)}
    </>
  );
};

/** The present, between what is over and what is to come. */
export const NowRow = ({ now, zone, children }: { now: Dayjs; zone?: string; children?: ReactNode }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  return (
    <li className={classes.now} aria-current="time">
      <span className="surmai-numbers">{formatTime(clockIn(now, zone), user)}</span>
      <i aria-hidden />
      <b>{t('trip_now_marker', 'Now')}</b>
      {children && <p>{children}</p>}
    </li>
  );
};

/** What is next: the coloured block, which the line runs into and out of. */
export const NextRow = ({ children }: { children: ReactNode }) => <li className={classes.next}>{children}</li>;
