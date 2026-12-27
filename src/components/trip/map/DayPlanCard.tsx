import { Alert, Button, Card, Group, Loader, SegmentedControl, Text, Title } from '@mantine/core';
import { IconBike, IconCar, IconRoute, IconWalk } from '@tabler/icons-react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/trip/map/DayPlan.module.css';
import { formatDistance, splitDuration } from '@src/lib/dayStops.ts';

import type { DayPlan } from '@src/components/trip/map/useDayPlan.ts';
import type { TravelMode } from '@src/lib/api';

const MODE_ICONS = { car: IconCar, foot: IconWalk, bike: IconBike };

/** The stops of the chosen day in order, with how long it takes from each to the next once asked for. */
export const DayPlanCard = ({ plan }: { plan: DayPlan }) => {
  const { t } = useTranslation();
  const { offline, dayRoutesEnabled } = useSurmaiContext();
  const { chosen, mode, routes, asked } = plan;
  if (!chosen) return null;

  const modeLabels: Record<TravelMode, string> = {
    car: t('route_by_car', 'Car'),
    foot: t('route_on_foot', 'Walk'),
    bike: t('route_by_bike', 'Bike'),
  };
  const ModeIcon = MODE_ICONS[mode];
  const duration = (seconds: number) => {
    const { hours, minutes } = splitDuration(seconds);
    return hours > 0
      ? t('route_hours_minutes', '{{hours}} h {{minutes}} min', { hours, minutes })
      : t('route_minutes', '{{minutes}} min', { minutes });
  };
  const canAsk = dayRoutesEnabled && !offline && plan.canAsk;
  let number = 0;

  return (
    <Card withBorder data-testid="trip-map-day">
      <Group justify="space-between" gap="xs" mb="xs">
        <Title order={3} size="h5">
          {chosen.day.format('dddd, LL')}
        </Title>
        {canAsk && (
          <Group gap="xs">
            <SegmentedControl
              size="xs"
              aria-label={t('route_mode', 'How to get around')}
              value={mode}
              onChange={(value) => plan.setMode(value as TravelMode)}
              data={(Object.keys(modeLabels) as TravelMode[]).map((value) => ({ value, label: modeLabels[value] }))}
            />
            {!asked && (
              <Button size="compact-md" variant="light" leftSection={<IconRoute size={16} />} onClick={plan.ask}>
                {t('route_show', 'Show travel times')}
              </Button>
            )}
          </Group>
        )}
      </Group>

      <ol className={classes.stops}>
        {chosen.parts.map((stops, part) => {
          const route = routes[part];
          return (
            <Fragment key={stops[0].key}>
              {part > 0 && <li className={classes.gap} aria-hidden />}
              {stops.map((stop, index) => {
                const leg = asked ? route?.data?.legs[index] : undefined;
                number += 1;
                return (
                  <li key={stop.key} className={classes.stop}>
                    <span className={classes.number} aria-hidden>
                      {number}
                    </span>
                    <div>
                      <Text size="sm" fw={600}>
                        {stop.name}
                      </Text>
                      {leg && index < stops.length - 1 && (
                        <Text size="xs" c="dimmed" className={`${classes.leg} surmai-numbers`}>
                          <ModeIcon size={14} stroke={1.6} aria-label={modeLabels[mode]} role="img" />
                          {duration(leg.seconds)} · {formatDistance(leg.meters, navigator.language)}
                        </Text>
                      )}
                    </div>
                  </li>
                );
              })}
            </Fragment>
          );
        })}
      </ol>

      {asked && routes.some((route) => route.isFetching) && <Loader type="dots" size="sm" />}
      {asked && routes.some((route) => route.isError) && (
        <Alert color="red" variant="light" mt="xs">
          <Group gap="xs">
            {t('route_failed', 'The travel times could not be loaded.')}
            <Button
              size="compact-xs"
              variant="light"
              color="red"
              onClick={() => routes.filter((route) => route.isError).forEach((route) => void route.refetch())}
            >
              {t('try_again', 'Try again')}
            </Button>
          </Group>
        </Alert>
      )}
      {chosen.unknown.length > 0 && (
        <Text size="xs" c="dimmed" mt="xs">
          {t('route_left_out', 'Left out, because where it is is not known exactly: {{names}}', {
            names: chosen.unknown.map((entry) => entry.name).join(', '),
          })}
        </Text>
      )}
      {canAsk && (
        <Text size="xs" c="dimmed" mt="xs">
          {asked
            ? t('route_credit', 'Without traffic. Routes by OSRM, © OpenStreetMap contributors.')
            : t(
                'route_privacy',
                'Sends the coordinates of these stops to a route server on the internet, without names or dates.'
              )}
        </Text>
      )}
    </Card>
  );
};
