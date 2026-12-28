import { Anchor, Stack, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import L from 'leaflet';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Marker, Popup } from 'react-leaflet';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/trip/map/LiveFlights.module.css';
import { transportationName } from '@src/components/trip/map/tripMapData.ts';
import { listTransportations } from '@src/lib/api';
import { positionSource, statusBadge } from '@src/lib/flightStatus.ts';
import { mayBeFlightDay, useFlightStatus } from '@src/lib/hooks/useFlightStatus.ts';
import { formatTime } from '@src/lib/time.ts';

import type { Transportation } from '@src/types/trips.ts';

// A plane seen from above, pointing north
const PLANE =
  'M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z';

/** An aircraft that points where it flies. */
const planeIcon = (heading: number) => {
  const svg = `<svg viewBox="0 0 24 24" width="30" height="30" style="transform: rotate(${Math.round(heading)}deg)" aria-hidden="true"><path d="${PLANE}"/></svg>`;
  return L.divIcon({ className: classes.plane, html: svg, iconSize: [30, 30], iconAnchor: [15, 15], popupAnchor: [0, -12] });
};

const LiveFlight = ({ flight }: { flight: Transportation }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const status = useFlightStatus(flight);
  const position = status?.position;
  const name = [flight.metadata?.flightNumber, transportationName(flight)].filter(Boolean).join(' · ');
  const icon = useMemo(() => planeIcon(position?.heading || 0), [position?.heading]);
  if (!status || !position || status.status === 'landed') return null;
  const source = positionSource(status);

  return (
    <Marker position={[position.latitude, position.longitude]} icon={icon} title={name} alt={name} zIndexOffset={1000}>
      <Popup>
        <Stack gap={4} miw={200}>
          <Text size="xs" c="dimmed" tt="uppercase" fw={700} lts="0.06em" component="div">
            {statusBadge(t, status).label}
          </Text>
          <Text fw={600} size="sm" component="div">
            {name}
          </Text>
          {!position.onGround && (
            <Text size="xs" component="div" className="surmai-numbers">
              {t('flight_position', '{{altitude}} ft · {{speed}} kn', {
                altitude: position.altitudeFeet.toLocaleString(),
                speed: position.speedKnots,
              })}
            </Text>
          )}
          <Text size="xs" c="dimmed" component="div">
            {position.projected
              ? t('flight_position_projected', 'Estimated position at {{time}}', {
                  time: formatTime(position.seenAt, user),
                })
              : t('flight_position_seen', 'Heard at {{time}}', { time: formatTime(position.seenAt, user) })}
          </Text>
          {source && (
            <Text size="xs" c="dimmed" component="div">
              {t('flight_position_source', 'Position:')}{' '}
              <Anchor href={source.url} target="_blank" rel="noopener noreferrer" size="xs">
                {source.name}
              </Anchor>
            </Text>
          )}
        </Stack>
      </Popup>
    </Marker>
  );
};

/** The trip's flights that are under way, where they are now. For use inside a MapContainer. */
export const LiveFlights = ({ tripId }: { tripId: string }) => {
  const { data } = useQuery<Transportation[]>({
    queryKey: ['listTransportations', tripId],
    queryFn: () => listTransportations(tripId),
  });
  return (data || [])
    .filter((entry) => entry.type === 'flight' && mayBeFlightDay(entry))
    .map((flight) => <LiveFlight key={flight.id} flight={flight} />);
};
