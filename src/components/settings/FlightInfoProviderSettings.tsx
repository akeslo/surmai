import { Button, Group, NumberInput, PasswordInput, Select, Skeleton, Stack, Switch, Text } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDisclosure } from '@mantine/hooks';
import { openConfirmModal } from '@mantine/modals';
import { IconDeviceFloppy } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { SettingCard } from '@src/components/settings/SettingCard.tsx';
import { getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

export type FlightInfoProviderSettings = {
  enabled: boolean;
  provider?: 'adsbdb' | 'adsb' | 'flightaware';
  /** Only ever sent to the server, which keeps it: null removes it */
  apiKey?: string | null;
  /** Whether the server has a key */
  apiKeySet?: boolean;
  /** Tells people about changes to their flights */
  alerts?: boolean;
  /** US dollars a month after which nothing more is looked up; the server has a default */
  monthlyBudget?: number | string;
  /** The same as a number of status lookups, from before there was a budget */
  monthlyLookups?: number;
};

/** This month's paid lookups; mills are thousandths of a dollar */
type FlightLookups = { month: string; count: number; mills?: number };

const settingsKey = 'flight_info_provider';

/** As in backend/settings/flight_budget.go and backend/flights/paid.go */
const DEFAULT_MONTHLY_BUDGET = 4;
const STATUS_PRICE = 0.005;

const budgetOf = ({ monthlyBudget, monthlyLookups }: FlightInfoProviderSettings) =>
  monthlyBudget ?? (monthlyLookups ? monthlyLookups * STATUS_PRICE : DEFAULT_MONTHLY_BUDGET);

export const FlightInfoProviderSettings = () => {
  const { t } = useTranslation();
  const { data: flightInfo, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: () => getSettingsForKey<FlightInfoProviderSettings>(settingsKey),
  });

  const { data: lookups } = useQuery({
    queryKey: ['getSettingsForKey', 'flight_lookups'],
    queryFn: async () => (await getSettingsForKey<FlightLookups>('flight_lookups')) || null,
  });
  // Counted by the month in UTC
  const spentThisMonth =
    lookups?.month === new Date().toISOString().slice(0, 7)
      ? lookups.mills !== undefined
        ? lookups.mills / 1000
        : lookups.count * STATUS_PRICE
      : 0;

  const [opened, { open: openForm, close: closeForm }] = useDisclosure(flightInfo?.enabled);
  const [apiKeyRequired, setApiKeyRequired] = useState(flightInfo?.provider === 'flightaware');
  const [follows, setFollows] = useState(flightInfo?.provider === 'adsb');

  const form = useForm<FlightInfoProviderSettings>({
    mode: 'uncontrolled',
    initialValues: {
      enabled: !!flightInfo?.enabled,
      provider: flightInfo?.provider,
      apiKey: '',
      alerts: !!flightInfo?.alerts,
      monthlyBudget: budgetOf(flightInfo || { enabled: false }),
    },
  });

  useEffect(() => {
    if (!flightInfo) {
      return;
    }

    // Fill the form in whether or not the integration is enabled: the values
    // are still stored, and saving a form that was never filled in would
    // write blanks over them.
    form.setValues({
      enabled: !!flightInfo.enabled,
      provider: flightInfo.provider,
      apiKey: '',
      alerts: !!flightInfo.alerts,
      monthlyBudget: budgetOf(flightInfo),
    });
    setApiKeyRequired(flightInfo.provider === 'flightaware');
    setFollows(flightInfo.provider === 'adsb');

    if (flightInfo.enabled) {
      openForm();
    } else {
      closeForm();
    }
    // `form` is rebuilt on every render, so depending on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flightInfo, openForm, closeForm]);

  form.watch('enabled', ({ value }) => {
    if (value) {
      openForm();
    } else {
      closeForm();
    }
  });

  form.watch('provider', ({ value }) => {
    setApiKeyRequired(value === 'flightaware');
    setFollows(value === 'adsb');
  });

  const handleSubmission = (values: FlightInfoProviderSettings) => {
    // The server keeps the key it has when none is sent
    const { apiKeySet: _, monthlyLookups, ...stored } = flightInfo || {};
    return save({
      // What is not in this form stays, such as an address set by hand
      ...stored,
      enabled: values.enabled,
      provider: values.provider,
      ...(values.apiKey && { apiKey: values.apiKey }),
      // What it tells of depends on the provider, so it does not carry over to one without live data
      alerts: (values.provider !== 'adsbdb' && values.alerts) || undefined,
      ...(values.provider === 'flightaware'
        ? {
            monthlyBudget: values.monthlyBudget === '' ? DEFAULT_MONTHLY_BUDGET : Number(values.monthlyBudget),
          }
        : { monthlyLookups }),
    });
  };

  const removeKey = () => {
    const { apiKeySet: _, ...stored } = flightInfo || {};
    openConfirmModal({
      title: t('flight_key_remove', 'Remove the saved key'),
      confirmProps: { color: 'red' },
      children: <Text size="sm">{t('deletion_confirmation', 'This action cannot be undone.')}</Text>,
      labels: { confirm: t('delete', 'Delete'), cancel: t('cancel', 'Cancel') },
      onConfirm: () => save({ ...stored, apiKey: null }),
    });
  };

  const save = (payload: object) =>
    setSettingsForKey(settingsKey, payload)
      .then(() => {
        showSaveSuccessNotification({
          title: t('flight_info_provider', 'Flight Info Provider'),
          message: t('flight_info_provider_success', 'Updated flight information provider configuration'),
        });
      })
      .then(() => refetch())
      .catch((error) => {
        showErrorNotification({
          title: t('failed', 'Failed'),
          message: t('flight_info_provider_failed', 'Error occurred while saving flight info provider'),
          error,
        });
      });

  if (!flightInfo) {
    return <Skeleton></Skeleton>;
  }

  return (
    <form onSubmit={form.onSubmit(handleSubmission)}>
      <SettingCard
        title={t('enable_flight_info', 'Enable Flight Information Integration')}
        description={t(
          'enable_flight_info_description',
          'Allow loading of flight information from third party services'
        )}
        toggleKey={form.key('enabled')}
        toggle={form.getInputProps('enabled', { type: 'checkbox' })}
        expanded={opened}
        actions={
          <>
            <Button
              type={'submit'}
              w={'min-content'}
              leftSection={<IconDeviceFloppy size={14} />}
              disabled={!form.isDirty()}
            >
              {t('save', 'Save')}
            </Button>
          </>
        }
      >
        <Group>
          <Select
            label={t('flight_info_provider', 'Flight Info Provider')}
            description={t('flight_info_provider_desc', 'Select Flight Info Provider')}
            miw={'200px'}
            required
            data={[
              { value: 'adsbdb', label: 'adsbdb.com' },
              { value: 'adsb', label: t('flight_provider_adsb', 'adsb.lol (live position)') },
              { value: 'flightaware', label: 'flightaware.com' },
            ]}
            key={form.key('provider')}
            {...form.getInputProps('provider')}
          />

          <PasswordInput
            name={'apiKey'}
            label={t('api_key', 'API Key')}
            description={
              flightInfo.apiKeySet
                ? t('flight_key_saved', 'A key is saved on the server. Leave this empty to keep it.')
                : t('api_key_desc', 'API Key for the integration')
            }
            required={apiKeyRequired && !flightInfo.apiKeySet}
            withAsterisk={apiKeyRequired && !flightInfo.apiKeySet}
            autoComplete="off"
            miw="min(300px, 100%)"
            key={form.key('apiKey')}
            {...form.getInputProps('apiKey')}
          />
        </Group>
        {flightInfo.apiKeySet && (
          <Button variant="subtle" color="red" size="compact-sm" mt="xs" onClick={removeKey}>
            {t('flight_key_remove', 'Remove the saved key')}
          </Button>
        )}
        <Text size="sm" c="dimmed" mt="sm" data-testid="flight-status-note">
          {apiKeyRequired
            ? t(
                'flight_status_flightaware_note',
                'FlightAware also gives the status of a flight on the day it flies: on time or late, gate, terminal and, in the air, its position. Surmai asks for the status at most every 10 minutes and for the position at most every 5, only while someone has the trip open or alerts are on. A status costs $0.005 and a position $0.01 of your FlightAware account.'
              )
            : follows
              ? t(
                  'flight_status_adsb_note',
                  'Shows where the aircraft is on the day it flies, and estimates a delay or the landing from that. No key is needed. Surmai asks adsb.lol and then adsb.fi, from an hour before a flight leaves until it has landed, and sends them the call sign only. They do not know about cancellations or gates. Routes come from adsbdb.com.'
                )
              : t(
                'flight_status_adsbdb_note',
                'adsbdb.com has routes only, so flights show no gate or delay on the day they fly. FlightAware does.'
              )}
        </Text>
        {follows && (
          <Switch
            mt="md"
            label={t('flight_alerts_adsb', 'Tell people when their flight takes off and lands')}
            description={t(
              'flight_alerts_adsb_desc',
              'Worked out from the signal of the aircraft, so it can come a few minutes late, or not at all where nobody receives it. It says nothing about delays, gates or cancellations. For a phone or computer to get it, notifications have to be on as well, under Notifications.'
            )}
            key={form.key('alerts')}
            {...form.getInputProps('alerts', { type: 'checkbox' })}
          />
        )}
        {apiKeyRequired && (
          <Stack gap="sm" mt="md">
            <Switch
              label={t('flight_alerts', 'Tell people when their flight changes')}
              description={t(
                'flight_alerts_desc',
                'Gate, delays, cancellations and baggage claim, from 24 hours before a flight leaves until it lands. Flights are only followed for people who get notifications on a phone or computer, so those have to be on as well, under Notifications.'
              )}
              key={form.key('alerts')}
              {...form.getInputProps('alerts', { type: 'checkbox' })}
            />
            <NumberInput
              label={t('flight_budget', 'Budget a month, in US dollars')}
              description={t(
                'flight_budget_desc',
                'When the month reaches it, Surmai asks FlightAware nothing more until the next, for trip pages and alerts alike. {{spent}} used this month.',
                { spent: `$${spentThisMonth.toFixed(2)}` }
              )}
              prefix="$"
              min={0}
              max={100000}
              decimalScale={2}
              allowNegative={false}
              required
              maw={400}
              key={form.key('monthlyBudget')}
              {...form.getInputProps('monthlyBudget')}
            />
          </Stack>
        )}
      </SettingCard>
    </form>
  );
};
