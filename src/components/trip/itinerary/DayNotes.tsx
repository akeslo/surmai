import { ActionIcon, Button, Group, Text, Textarea, Tooltip } from '@mantine/core';
import { IconNote, IconNotes, IconPencil, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/itinerary/DayNotes.module.css';
import { DAY_NOTE_LENGTH, dayNoteText, dayNoteValues } from '@src/lib/dayNotes.ts';

import type { TripLists } from '@src/components/trip/notes/useTripLists.ts';
import type { TripListItem } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

const NoteEditor = ({
  text = '',
  label,
  onSave,
  onClose,
}: {
  text?: string;
  label: string;
  onSave: (text: string) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(text);
  const save = () => {
    if (draft.trim() && draft.trim() !== text) onSave(draft);
    onClose();
  };
  return (
    <div className={classes.editor}>
      <Textarea
        aria-label={label}
        placeholder={t('day_note_placeholder', 'Something to remember on this day')}
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) save();
        }}
        maxLength={DAY_NOTE_LENGTH}
        autosize
        minRows={2}
        maxRows={12}
        data-autofocus
        autoFocus
      />
      <Group gap="xs" mt="xs">
        <Button size="compact-sm" onClick={save} disabled={!draft.trim()}>
          {t('save', 'Save')}
        </Button>
        <Button size="compact-sm" variant="default" onClick={onClose}>
          {t('cancel', 'Cancel')}
        </Button>
      </Group>
    </div>
  );
};

/** The button in a day's heading that starts a note about it. */
export const AddDayNote = ({ day, onAdd }: { day: Dayjs; onAdd: () => void }) => {
  const { t } = useTranslation();
  const label = t('day_note_add', 'Add a note');
  return (
    <Tooltip label={label} openDelay={400}>
      <ActionIcon
        variant="subtle"
        color="gray"
        className={classes.add}
        onClick={onAdd}
        aria-label={`${label}: ${day.format('LL')}`}
      >
        <IconNotes size={17} stroke={1.6} />
      </ActionIcon>
    </Tooltip>
  );
};

/** What is worth remembering about a day, above what is planned on it. */
export const DayNotes = ({
  day,
  notes,
  lists,
  canEdit,
  adding,
  onAdded,
}: {
  day: Dayjs;
  notes: TripListItem[];
  lists: Pick<TripLists, 'add' | 'update' | 'remove'>;
  canEdit: boolean;
  /** Whether a new note is being written */
  adding: boolean;
  onAdded: () => void;
}) => {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string>();
  if (notes.length === 0 && !adding) return null;

  return (
    <div className={classes.notes}>
      {notes.map((note) =>
        editing === note.id ? (
          <NoteEditor
            key={note.id}
            text={dayNoteText(note)}
            label={t('day_note_edit', 'Edit note')}
            onSave={(text) => {
              const values = dayNoteValues(text, day);
              if (values) void lists.update(note.id, { name: values.name, notes: values.notes });
            }}
            onClose={() => setEditing(undefined)}
          />
        ) : (
          <div key={note.id} className={classes.note}>
            <IconNote size={16} stroke={1.6} className={classes.icon} aria-label={t('day_note', 'Note')} role="img" />
            <Text size="sm" className={classes.text}>
              {dayNoteText(note)}
            </Text>
            {canEdit && (
              <Group gap={2} wrap="nowrap">
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  onClick={() => setEditing(note.id)}
                  aria-label={`${t('edit', 'Edit')}: ${note.name}`}
                >
                  <IconPencil size={16} stroke={1.6} />
                </ActionIcon>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  onClick={() => void lists.remove(note.id)}
                  aria-label={`${t('delete', 'Delete')}: ${note.name}`}
                >
                  <IconTrash size={16} stroke={1.6} />
                </ActionIcon>
              </Group>
            )}
          </div>
        )
      )}
      {adding && (
        <NoteEditor
          label={t('day_note_add', 'Add a note')}
          onSave={(text) => {
            const values = dayNoteValues(text, day);
            if (values) void lists.add(values);
          }}
          onClose={onAdded}
        />
      )}
    </div>
  );
};
