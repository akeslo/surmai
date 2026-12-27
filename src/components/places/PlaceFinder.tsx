import { Alert, Button, Group, Loader, Select, Stack, Text, TextInput } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/places/PlaceFinder.module.css';
import { explorableDestinations, humanizeKind } from '@src/components/trip/activities/explorer/explorerHelpers.ts';
import { findPlaces } from '@src/lib/api';

import type { FoundPlace } from '@src/lib/api';
import type { Trip } from '@src/types/trips.ts';

/**
 * Finds a place by name or address, to pick one. It searches when asked to and
 * not while typing: the public server does not allow that.
 */
export const PlaceFinder = ({
  trip,
  initialQuery = '',
  pickLabel,
  pickedLabel,
  onPick,
}: {
  trip: Trip;
  initialQuery?: string;
  pickLabel: string;
  /** What the button of a picked place says, when more can be picked */
  pickedLabel?: string;
  onPick: (place: FoundPlace) => Promise<unknown>;
}) => {
  const { t, i18n } = useTranslation();
  const destinations = explorableDestinations(trip);
  const [query, setQuery] = useState(initialQuery);
  const [destinationId, setDestinationId] = useState(destinations[0]?.id);
  const [saving, setSaving] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]);

  const search = useMutation({
    mutationFn: () => findPlaces(trip.id, { query, destinationId, language: i18n?.language }),
  });

  const pick = async (place: FoundPlace) => {
    setSaving(place.id);
    try {
      await onPick(place);
      setPicked((current) => [...current, place.id]);
    } finally {
      setSaving(undefined);
    }
  };

  return (
    <Stack gap="sm">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (query.trim().length > 1) search.mutate();
        }}
      >
        <Group gap="xs" align="flex-end">
          <TextInput
            className={classes.query}
            label={t('place_finder_query', 'Name or address')}
            placeholder={t('place_finder_example', 'City museum, or 1 Shore Road')}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            maxLength={200}
            enterKeyHint="search"
            autoComplete="off"
            data-autofocus
          />
          {destinations.length > 1 && (
            <Select
              label={t('place_finder_near', 'Near')}
              data={destinations.map(({ id, name }) => ({ value: id, label: name }))}
              value={destinationId}
              onChange={(value) => setDestinationId(value || undefined)}
              allowDeselect={false}
            />
          )}
          <Button
            type="submit"
            variant="light"
            leftSection={<IconSearch size={16} />}
            loading={search.isPending}
            disabled={query.trim().length < 2}
          >
            {t('search', 'Search')}
          </Button>
        </Group>
      </form>

      <div aria-live="polite">
        {search.isPending && <Loader type="dots" size="sm" />}
        {search.isError && (
          <Alert color="red" variant="light">
            {t('place_finder_failed', 'The place search did not answer. Try again in a moment.')}
          </Alert>
        )}
        {search.data?.length === 0 && (
          <Text size="sm" c="dimmed">
            {t('place_finder_nothing', 'Nothing found. Try fewer words, or add the town.')}
          </Text>
        )}
        {!search.isPending && !!search.data?.length && (
          <ul className={classes.results}>
            {search.data.map((place) => {
              const done = picked.includes(place.id);
              return (
                <li key={place.id} className={classes.result}>
                  <div className={classes.text}>
                    <Text size="sm" fw={600}>
                      {place.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {[place.kind && place.kind !== 'yes' && humanizeKind(place.kind), place.address]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </div>
                  <Button
                    size="compact-sm"
                    variant={done ? 'subtle' : 'light'}
                    flex="none"
                    disabled={done || (!!saving && saving !== place.id)}
                    loading={saving === place.id}
                    onClick={() => void pick(place)}
                    aria-label={`${done && pickedLabel ? pickedLabel : pickLabel}: ${place.name}`}
                  >
                    {done && pickedLabel ? pickedLabel : pickLabel}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Text size="xs" c="dimmed">
        {t(
          'place_finder_privacy',
          'What you type is sent to a search server on the internet, without your name or trip. Leave out private addresses. Places © OpenStreetMap contributors.'
        )}
      </Text>
    </Stack>
  );
};
