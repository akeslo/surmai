import { Alert, Button, Skeleton, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconDeviceFloppy, IconShieldLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

type MapService = { enabled: boolean; url: string };

const isHttpUrl = (value: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

/** Turns a service on another server on, and says which server that is. */
export const MapServiceCard = ({
  settingKey,
  defaultUrl,
  title,
  description,
  privacy,
  urlLabel,
  urlDescription,
}: {
  settingKey: string;
  defaultUrl: string;
  title: string;
  description: string;
  /** What the service is sent, and by whom */
  privacy: string;
  urlLabel: string;
  urlDescription: string;
}) => {
  const { t } = useTranslation();
  const { data: service, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingKey],
    queryFn: async () => (await getSettingsForKey<MapService>(settingKey)) || null,
  });

  const form = useForm<MapService>({
    mode: 'uncontrolled',
    initialValues: { enabled: false, url: defaultUrl },
    validate: {
      url: (value) => (isHttpUrl(value.trim()) ? null : t('map_service_url_invalid', 'Use an http(s) address')),
    },
  });

  useEffect(() => {
    if (service) {
      form.setValues({ enabled: !!service.enabled, url: service.url || defaultUrl });
      form.resetDirty();
    }
    // `form` is rebuilt on every render, so depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service]);

  const save = (values: MapService) =>
    setSettingsForKey(settingKey, { enabled: values.enabled, url: values.url.trim() })
      .then(() => {
        showSaveSuccessNotification({
          title,
          message: t('map_service_saved', 'Saved. Users see the change the next time Surmai is opened.'),
        });
      })
      .then(() => refetch())
      .catch((error) => {
        showErrorNotification({
          title: t('failed', 'Failed'),
          message: t('map_service_failed', 'Could not save the settings'),
          error,
        });
      });

  if (service === undefined) {
    return <Skeleton h={160} />;
  }

  return (
    <form onSubmit={form.onSubmit(save)} data-testid={`${settingKey}-settings`}>
      <SettingCard
        title={title}
        description={description}
        toggleKey={form.key('enabled')}
        toggle={form.getInputProps('enabled', { type: 'checkbox' })}
        actions={
          <Button type="submit" leftSection={<IconDeviceFloppy size={14} />}>
            {t('save', 'Save')}
          </Button>
        }
      >
        <Alert variant="light" color="yellow" icon={<IconShieldLock />}>
          {privacy}
        </Alert>
        <TextInput
          mt="sm"
          label={urlLabel}
          description={urlDescription}
          required
          key={form.key('url')}
          {...form.getInputProps('url')}
        />
      </SettingCard>
    </form>
  );
};
