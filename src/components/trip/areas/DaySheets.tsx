import { Button, Group, Modal, NativeSelect, Stack, Text, Textarea } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { PlaceFinder } from '@src/components/places/PlaceFinder.tsx';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { saveActivity } from '@src/lib/api';
import { DAY_NOTE_LENGTH, dayNoteText, dayNoteValues } from '@src/lib/dayNotes.ts';
import { entryFromFound } from '@src/lib/foundPlaces.ts';
import { showSaveErrorNotification } from '@src/lib/notifications.tsx';
import { tripDays } from '@src/lib/tripPhase.ts';

import type { Trip, TripListItem } from '@src/types/trips.ts';

const KEY = 'YYYY-MM-DD';

/** Which day of the trip something is for. */
const DaySelect = ({ trip, value, onChange }: { trip: Trip; value: string; onChange: (day: string) => void }) => {
  const { t } = useTranslation();
  const days = tripDays(trip).map((day) => day.format(KEY));
  return (
    <NativeSelect
      size="md"
      label={t('trip_day', 'Day')}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      data={(days.includes(value) ? days : [value, ...days]).map((day) => ({
        value: day,
        label: dayjs(day).format('ddd, LL'),
      }))}
    />
  );
};

export const NoteForm = ({ day: first, note, onClose }: { day: string; note?: TripListItem; onClose: () => void }) => {
  const { t } = useTranslation();
  const { trip, timeline } = useTripScreen();
  const [day, setDay] = useState(first);
  const [text, setText] = useState(note ? dayNoteText(note) : '');
  const { lists } = timeline;

  const save = () => {
    const values = dayNoteValues(text, dayjs(day));
    if (!values) return;
    if (note) void lists.update(note.id, { name: values.name, notes: values.notes, due: values.due });
    else void lists.add(values);
    onClose();
  };
  const remove = () =>
    openConfirmModal({
      title: t('trip_delete_note', 'Delete this note'),
      confirmProps: { color: 'red' },
      children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
      labels: { confirm: t('delete', 'Delete'), cancel: t('cancel', 'Cancel') },
      onConfirm: () => {
        if (note) void lists.remove(note.id);
        onClose();
      },
    });

  return (
    <Stack>
      <DaySelect trip={trip} value={day} onChange={setDay} />
      <Textarea
        size="md"
        label={t('day_note', 'Note')}
        placeholder={t('day_note_placeholder', 'Something to remember on this day')}
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
        maxLength={DAY_NOTE_LENGTH}
        rows={6}
        data-autofocus
      />
      <Group grow>
        <Button size="md" onClick={save} disabled={!text.trim()}>
          {t('save', 'Save')}
        </Button>
        <Button size="md" variant="default" onClick={onClose}>
          {t('cancel', 'Cancel')}
        </Button>
      </Group>
      {note && (
        <Button size="md" variant="subtle" color="red" onClick={remove}>
          {t('trip_delete_note', 'Delete this note')}
        </Button>
      )}
    </Stack>
  );
};

/** Writes a note about a day, or changes one. */
export const NoteSheet = ({
  request,
  onClose,
}: {
  request?: { day: string; note?: TripListItem };
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Modal
      opened={!!request}
      onClose={onClose}
      title={request?.note ? t('day_note_edit', 'Edit note') : t('day_note_add', 'Add a note')}
    >
      {request && <NoteForm {...request} onClose={onClose} />}
    </Modal>
  );
};

export const PlaceForm = ({ day: first }: { day: string }) => {
  const { t } = useTranslation();
  const { trip, refetch } = useTripScreen();
  const [day, setDay] = useState(first);
  return (
    <Stack>
      <DaySelect trip={trip} value={day} onChange={setDay} />
      <PlaceFinder
        trip={trip}
        pickLabel={t('add', 'Add')}
        pickedLabel={t('added', 'Added')}
        onPick={async (place) => {
          try {
            await saveActivity(trip.id, { entityData: entryFromFound(place, trip, dayjs(day)) }, []);
            refetch();
          } catch (error) {
            showSaveErrorNotification({ error, title: t('activity_save_failed', 'Unable to save Activity') });
            throw error;
          }
        }}
      />
    </Stack>
  );
};

/** Looks a place up and puts it on a day. */
export const PlaceSheet = ({ day, onClose }: { day?: string; onClose: () => void }) => {
  const { t } = useTranslation();
  return (
    <Modal opened={!!day} onClose={onClose} fullScreen title={t('place_add_to_day', 'Find a place to add')}>
      {day && <PlaceForm day={day} />}
    </Modal>
  );
};
