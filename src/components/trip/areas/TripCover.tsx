import { Kbd, UnstyledButton } from '@mantine/core';
import { IconAlertTriangle, IconCircleCheck, IconPencil } from '@tabler/icons-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/trip/areas/TripCover.module.css';
import { coverUrl } from '@src/components/trip/areas/useTripColors.ts';
import { canSaveFiles, useSavedTrip } from '@src/lib/offline/savedData.ts';
import { singleKeyShortcutsOn } from '@src/lib/singleKeyShortcuts.ts';
import { placeholderGradient } from '@src/lib/tripCover.ts';
import { formatTripDates, tripDays } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

/** The cover photo with the name of the trip, and whether it is on this device. */
export const TripCover = ({
  trip,
  wide,
  tall,
  children,
  onOutOfSight,
  onEdit,
}: {
  trip: Trip;
  wide: boolean;
  /** Leaves room for the strip of days, which stands on it */
  tall?: boolean;
  /** Beside the name, where there is room */
  children?: ReactNode;
  onOutOfSight: (out: boolean) => void;
  onEdit?: () => void;
}) => {
  const { t } = useTranslation();
  const { offline } = useSurmaiContext();
  const saved = useSavedTrip(trip.id);
  const nights = tripDays(trip).length - 1;
  const band = useRef<HTMLElement>(null);
  const url = coverUrl(trip, wide && !offline ? '1920x800' : undefined);
  const complete = saved && saved.missingFiles === 0 && canSaveFiles();

  useEffect(() => {
    if (!band.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => onOutOfSight(!entry.isIntersecting), {
      rootMargin: '-56px 0px 0px',
    });
    observer.observe(band.current);
    return () => observer.disconnect();
  }, [onOutOfSight]);

  return (
    <header
      ref={band}
      className={classes.band}
      style={{ background: url ? undefined : placeholderGradient(trip.id) }}
      data-wide={wide || undefined}
      data-tall={tall || undefined}
    >
      {url && <img src={url} alt="" />}
      <div className={classes.name}>
        <h1>{trip.name}</h1>
        {wide && (
          <p className="surmai-numbers">
            {[
              formatTripDates(trip),
              nights > 0 && t('trip_nights', '{{count}} nights', { count: nights }),
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
        )}
        {!offline && saved && (
          <p>
            {complete ? <IconCircleCheck size={18} aria-hidden /> : <IconAlertTriangle size={18} aria-hidden />}
            {complete
              ? t('trip_saved_offline', 'Saved for offline')
              : t('trip_saved_without_files', 'Saved for offline, without its files')}
          </p>
        )}
      </div>
      {children}
      {wide && onEdit && (
        <UnstyledButton className={classes.edit} onClick={onEdit}>
          <IconPencil size={20} stroke={1.75} aria-hidden />
          {t('edit_trip', 'Edit Trip')}
          {singleKeyShortcutsOn() && <Kbd aria-hidden>E</Kbd>}
        </UnstyledButton>
      )}
    </header>
  );
};
