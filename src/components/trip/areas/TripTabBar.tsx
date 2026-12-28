import { Kbd } from '@mantine/core';
import { IconCalendar, IconMap, IconMenu2, IconTicket } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import classes from '@src/components/trip/areas/TripTabBar.module.css';
import { singleKeyShortcutsOn } from '@src/lib/singleKeyShortcuts.ts';
import { TRIP_AREAS } from '@src/lib/tripAreas.ts';

import type { TripArea } from '@src/lib/tripAreas.ts';

const ICONS = { days: IconCalendar, bookings: IconTicket, map: IconMap, more: IconMenu2 };

/** The four areas of a trip: at the thumb on a phone, else as tabs. A tap on the open one goes back to its start. */
export const TripTabBar = ({
  area,
  wide,
  onAgain,
}: {
  area: TripArea;
  wide: boolean;
  onAgain: () => void;
}) => {
  const { t } = useTranslation();
  const labels = {
    days: t('itinerary_days', 'Days'),
    bookings: t('trip_bookings', 'Bookings'),
    map: t('trip_map', 'Map'),
    more: t('more', 'More'),
  };
  return (
    <nav className={classes.bar} data-wide={wide || undefined} aria-label={t('trip_areas', 'Parts of the trip')}>
      {TRIP_AREAS.map((name, index) => {
        const Icon = ICONS[name];
        return (
          <Link
            key={name}
            to={{ hash: name }}
            replace
            aria-current={name === area ? 'page' : undefined}
            onClick={() => name === area && onAgain()}
          >
            <Icon size={wide ? 20 : 26} stroke={name === area ? 2.2 : 1.75} aria-hidden />
            {labels[name]}
            {wide && singleKeyShortcutsOn() && <Kbd aria-hidden>{index + 1}</Kbd>}
          </Link>
        );
      })}
    </nav>
  );
};
