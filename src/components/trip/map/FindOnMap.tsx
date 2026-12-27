import { Button, Modal } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { refreshTrips } from '@src/components/offline/refreshTrips.ts';
import { PlaceFinder } from '@src/components/places/PlaceFinder.tsx';
import { saveLocation } from '@src/lib/api';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';

import type { TripMapEntry } from '@src/components/trip/map/tripMapData.ts';
import type { Trip } from '@src/types/trips.ts';

/** Looks up where an entry is, for one that has no position or only that of its town. */
export const FindOnMap = ({ trip, entry }: { trip: Trip; entry: TripMapEntry }) => {
  const { t } = useTranslation();
  const { isMobile, offline, placeSearchEnabled } = useSurmaiContext();
  const queryClient = useQueryClient();
  const [opened, { open, close }] = useDisclosure(false);
  if (!placeSearchEnabled || offline || !trip.canUpdate) return null;

  return (
    <>
      <Button
        size="compact-sm"
        variant="light"
        flex="none"
        onClick={open}
        aria-label={t('place_find_entry', 'Find {{name}} on the map', { name: entry.name })}
      >
        {t('place_find', 'Find')}
      </Button>
      <Modal
        opened={opened}
        onClose={close}
        fullScreen={isMobile}
        size="lg"
        title={t('place_find_entry', 'Find {{name}} on the map', { name: entry.name })}
      >
        <PlaceFinder
          trip={trip}
          // The name only: an address may be a private one, which is for the person to type
          initialQuery={entry.name}
          pickLabel={t('place_use', 'Use')}
          onPick={async (place) => {
            try {
              await saveLocation(entry.entryType, entry.id, place);
              await refreshTrips(queryClient, [trip.id]);
              close();
            } catch (error) {
              showSaveErrorNotification({ error, title: t('place_find_failed', 'Unable to save where it is') });
              throw error;
            }
          }}
        />
      </Modal>
    </>
  );
};
