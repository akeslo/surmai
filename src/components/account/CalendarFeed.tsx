import { ActionIcon, Button, Code, CopyButton, Group, Skeleton, Stack, Text, Tooltip } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconCalendarPlus, IconCheck, IconCopy, IconRefresh, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/account/McpTokens.module.css';
import { getCalendarFeed, renewCalendarFeed, turnOffCalendarFeed } from '@src/lib/api/pocketbase/calendarFeed.ts';
import { pocketBaseUrl } from '@src/lib/api/pocketbase/pocketbase.ts';
import { feedAddresses } from '@src/lib/calendarFeed.ts';
import { showErrorNotification } from '@src/lib/notifications.tsx';

import type { CalendarFeed as Feed } from '@src/lib/api/pocketbase/calendarFeed.ts';

const KEY = ['calendarFeed'];

/** The secret address at which a calendar app finds the user's trips. */
export const CalendarFeed = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: feed } = useQuery<Feed>({ queryKey: KEY, queryFn: getCalendarFeed });
  const onError = (error: unknown) =>
    showErrorNotification({
      error,
      title: t('calendar_feed', 'Calendar'),
      message: t('calendar_feed_failed', 'The calendar address could not be changed'),
    });
  const renew = useMutation({
    mutationFn: renewCalendarFeed,
    onSuccess: (changed) => queryClient.setQueryData<Feed>(KEY, changed),
    onError,
  });
  const turnOff = useMutation({
    mutationFn: turnOffCalendarFeed,
    onSuccess: () => queryClient.setQueryData<Feed>(KEY, { path: '' }),
    onError,
  });

  if (!feed) return <Skeleton h={80} />;

  const about = (
    <Text size="sm" c="dimmed">
      {t(
        'calendar_feed_desc',
        'Subscribe to this address in Apple Calendar, Google Calendar or another calendar app to see all your trips there. Changes in Surmai show up by themselves, as often as the app looks for them. The app has to be able to reach this server.'
      )}
    </Text>
  );
  if (!feed.path) {
    return (
      <Stack align="flex-start">
        {about}
        <Button leftSection={<IconCalendarPlus size={16} />} onClick={() => renew.mutate()} loading={renew.isPending}>
          {t('calendar_feed_create', 'Create an address')}
        </Button>
      </Stack>
    );
  }

  const { url, subscribe } = feedAddresses(feed.path, pocketBaseUrl || window.location.origin);
  const confirm = (title: string, label: string, action: () => void) =>
    openConfirmModal({
      title,
      children: (
        <Text size="sm">
          {t('calendar_feed_ends', 'The address stops working at once and calendars that use it no longer update.')}
        </Text>
      ),
      labels: { confirm: label, cancel: t('cancel', 'Cancel') },
      confirmProps: { color: 'red' },
      onConfirm: action,
    });

  return (
    <Stack>
      {about}
      <Group gap="xs" wrap="nowrap" className={classes.endpoint}>
        <Code className={classes.endpointValue} data-testid="calendar-feed-address">
          {url}
        </Code>
        <CopyButton value={url} timeout={2000}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? t('copied', 'Copied') : t('copy', 'Copy')} withArrow>
              <ActionIcon color={copied ? 'teal' : 'gray'} variant="subtle" onClick={copy} aria-label={t('copy', 'Copy')}>
                {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      </Group>
      <Text size="sm">
        {t(
          'calendar_feed_secret',
          'Anyone with this address can see your trips, with addresses and confirmation codes. Do not share it. Changing your password ends it.'
        )}
      </Text>
      <Group gap="xs">
        <Button component="a" href={subscribe} leftSection={<IconCalendarPlus size={16} />}>
          {t('calendar_feed_subscribe', 'Subscribe on this device')}
        </Button>
        <Button
          variant="default"
          leftSection={<IconRefresh size={16} />}
          loading={renew.isPending}
          onClick={() =>
            confirm(t('calendar_feed_renew', 'New address'), t('calendar_feed_renew', 'New address'), () => renew.mutate())
          }
        >
          {t('calendar_feed_renew', 'New address')}
        </Button>
        <Button
          variant="subtle"
          color="red"
          leftSection={<IconTrash size={16} />}
          loading={turnOff.isPending}
          onClick={() =>
            confirm(t('calendar_feed_off', 'Turn off'), t('calendar_feed_off', 'Turn off'), () => turnOff.mutate())
          }
        >
          {t('calendar_feed_off', 'Turn off')}
        </Button>
      </Group>
    </Stack>
  );
};
