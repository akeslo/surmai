import { Alert, Button, Card, Group, Progress, Switch, Text, Title } from '@mantine/core';
import { IconCloudDownload, IconRuler2, IconTrash } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { downloadOfflineMap, getOfflineMap, makeOfflineMap, measureOfflineMap } from '@src/lib/api';
import { formatMegabytes, putSavedMap, removeSavedMap, savedMapQuery, useSavedMap } from '@src/lib/offline/savedMap.ts';

import type { OfflineMapInfo, OfflineMapProblem, OfflineMapSize } from '@src/lib/api';
import type { Trip } from '@src/types/trips.ts';

const CHECK_EVERY = 1500;
const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

type Step = { doing: 'measuring' | 'making' | 'loading'; done?: number; bytes?: number };

/**
 * The map of the trip's area for when there is no connection. It says how
 * large it is before anything is loaded, and shows what is on this device.
 */
export const OfflineMapCard = ({
  trip,
  shown,
  onShow,
}: {
  trip: Trip;
  /** The saved map is on screen, though there is a connection */
  shown: boolean;
  onShow: (shown: boolean) => void;
}) => {
  const { t, i18n } = useTranslation();
  const { offline, offlineMapsEnabled } = useSurmaiContext();
  const queryClient = useQueryClient();
  const saved = useSavedMap(trip.id);
  const [size, setSize] = useState<OfflineMapSize>();
  const [ready, setReady] = useState<OfflineMapInfo>();
  const [step, setStep] = useState<Step>();
  const [problem, setProblem] = useState<OfflineMapProblem | 'device'>();

  const canLoad = !!offlineMapsEnabled && !offline;
  if (!saved && !canLoad) return null;

  const megabytes = (bytes = 0) => formatMegabytes(bytes, i18n?.language);
  const refresh = () => queryClient.invalidateQueries({ queryKey: savedMapQuery(trip.id).queryKey });

  const attempt = async (work: () => Promise<OfflineMapProblem | undefined>) => {
    setProblem(undefined);
    try {
      setProblem(await work());
    } catch (error) {
      console.log('The offline map failed', error);
      setProblem('unreachable');
    } finally {
      setStep(undefined);
    }
  };

  const measure = () =>
    attempt(async () => {
      setStep({ doing: 'measuring' });
      // One that somebody else on the trip had made can be used as it is
      const there = await getOfflineMap(trip.id);
      if (there.state === 'ready') setReady(there);
      if (there.state === 'ready' && !trip.canUpdate) return undefined;
      const measured = await measureOfflineMap(trip.id);
      if (!measured.problem) setSize(measured);
      return measured.problem;
    });

  const load = async (info: OfflineMapInfo): Promise<OfflineMapProblem | undefined> => {
    setStep({ doing: 'loading', done: 0, bytes: info.bytes });
    const file = await downloadOfflineMap(trip.id, (done) => setStep({ doing: 'loading', done, bytes: info.bytes }));
    try {
      await putSavedMap(trip.id, { file, maxZoom: info.maxZoom || 14, madeAt: info.madeAt });
    } catch (error) {
      console.log('The offline map could not be kept', error);
      setProblem('device');
      return undefined;
    }
    setSize(undefined);
    setReady(undefined);
    await refresh();
    return undefined;
  };

  const make = () =>
    attempt(async () => {
      setStep({ doing: 'making', done: 0, bytes: size?.bytes });
      let info = await makeOfflineMap(trip.id);
      while (info.state === 'working') {
        await wait(CHECK_EVERY);
        info = await getOfflineMap(trip.id);
        if (info.state === 'working') setStep({ doing: 'making', done: info.done, bytes: info.bytes || size?.bytes });
      }
      return info.state === 'ready' ? load(info) : info.problem || 'unreachable';
    });

  const problems: Record<OfflineMapProblem | 'device', string> = {
    too_big: t('offline_map_too_big', 'The area of this trip is too large for a map of at most {{size}}.', {
      size: megabytes(60e6),
    }),
    no_places: t('offline_map_no_places', 'Nothing on this trip has a position yet. Add a destination first.'),
    unreachable: t('offline_map_unreachable', 'The map could not be loaded. Try again in a moment.'),
    device: t('offline_map_device', 'This device has no room for the map, or does not let the page keep it.'),
  };
  const doing = step && {
    measuring: t('offline_map_measuring', 'Working out how large it is…'),
    making: t('offline_map_making', 'Putting the map together…'),
    loading: t('offline_map_loading', 'Saving it on this device…'),
  }[step.doing];

  return (
    <Card withBorder data-testid="offline-map">
      <Title order={3} size="h5" mb={4}>
        {t('offline_map', 'Map without a connection')}
      </Title>
      {saved ? (
        <Text size="sm" c="dimmed">
          {t('offline_map_saved', 'On this device: {{size}}, saved {{date}}.', {
            size: megabytes(saved.file.size),
            date: dayjs(saved.savedAt).format('LL'),
          })}
        </Text>
      ) : (
        <Text size="sm" c="dimmed">
          {t(
            'offline_map_desc',
            'Keeps the streets around the places of this trip on this device. The map server on the internet is asked for that area, without names or dates.'
          )}
        </Text>
      )}

      <div aria-live="polite">
        {problem && (
          <Alert color="red" variant="light" mt="xs">
            {problems[problem]}
          </Alert>
        )}
        {step && (
          <div style={{ marginTop: 'var(--mantine-spacing-xs)' }}>
            <Text size="sm">
              {doing}
              {!!step.bytes && ` ${t('offline_map_progress', '{{done}} of {{size}}', { done: megabytes(step.done), size: megabytes(step.bytes) })}`}
            </Text>
            <Progress
              value={step.bytes ? Math.min(100, ((step.done || 0) / step.bytes) * 100) : 100}
              animated={!step.bytes}
              mt={6}
              aria-label={doing}
            />
          </div>
        )}
      </div>

      {!step && (
        <Group gap="xs" mt="sm">
          {canLoad && !size && !ready && (trip.canUpdate || !saved) && (
            <Button
              size="compact-md"
              variant="light"
              leftSection={<IconRuler2 size={16} />}
              onClick={() => void measure()}
            >
              {saved ? t('offline_map_update', 'Update') : t('offline_map_measure', 'See how large it is')}
            </Button>
          )}
          {canLoad && ready && (
            <Button
              size="compact-md"
              leftSection={<IconCloudDownload size={16} />}
              onClick={() => void attempt(() => load(ready))}
            >
              {t('offline_map_load_ready', 'Save the one from {{date}} ({{size}})', {
                date: dayjs(ready.madeAt).format('ll'),
                size: megabytes(ready.bytes),
              })}
            </Button>
          )}
          {canLoad && size && (
            <Button
              size="compact-md"
              variant={ready ? 'light' : 'filled'}
              leftSection={<IconCloudDownload size={16} />}
              onClick={() => void make()}
            >
              {ready || saved
                ? t('offline_map_make', 'Save a new one ({{size}})', { size: megabytes(size.bytes) })
                : t('offline_map_make_first', 'Save on this device ({{size}})', { size: megabytes(size.bytes) })}
            </Button>
          )}
          {saved && (
            <Button
              size="compact-md"
              variant="subtle"
              color="red"
              leftSection={<IconTrash size={16} />}
              onClick={() => void removeSavedMap(trip.id).then(refresh)}
            >
              {t('offline_map_remove', 'Remove from this device')}
            </Button>
          )}
          {saved && !offline && (
            <Switch
              label={t('offline_map_show', 'Show it now')}
              checked={shown}
              onChange={(event) => onShow(event.currentTarget.checked)}
            />
          )}
        </Group>
      )}
    </Card>
  );
};
