import { ActionIcon, Modal, Tooltip } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconMapPinPlus } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { refreshTrips } from '@src/components/offline/refreshTrips.ts';
import { PlaceFinder } from '@src/components/places/PlaceFinder.tsx';
import { saveActivity } from '@src/lib/api';
import { entryFromFound } from '@src/lib/foundPlaces.ts';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';

import type { Trip } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

/** The button in a day's heading that looks a place up and puts it on that day. */
export const AddPlaceToDay = ({ trip, day }: { trip: Trip; day: Dayjs }) => {
  const { t } = useTranslation();
  const { isMobile, offline, placeSearchEnabled } = useSurmaiContext();
  const queryClient = useQueryClient();
  const [opened, { open, close }] = useDisclosure(false);
  if (!placeSearchEnabled || offline || !trip.canUpdate) return null;

  const label = t('place_add_to_day', 'Find a place to add');
  return (
    <>
      <Tooltip label={label} openDelay={400}>
        <ActionIcon variant="subtle" color="gray" onClick={open} aria-label={`${label}: ${day.format('LL')}`}>
          <IconMapPinPlus size={17} stroke={1.6} />
        </ActionIcon>
      </Tooltip>
      <Modal
        opened={opened}
        onClose={close}
        fullScreen={isMobile}
        size="lg"
        title={t('place_add_to', 'Add a place to {{day}}', { day: day.format('dddd, LL') })}
      >
        <PlaceFinder
          trip={trip}
          pickLabel={t('add', 'Add')}
          pickedLabel={t('added', 'Added')}
          onPick={async (place) => {
            try {
              await saveActivity(trip.id, { entityData: entryFromFound(place, trip, day) }, []);
              await refreshTrips(queryClient, [trip.id]);
            } catch (error) {
              showSaveErrorNotification({ error, title: t('activity_save_failed', 'Unable to save Activity') });
              throw error;
            }
          }}
        />
      </Modal>
    </>
  );
};
