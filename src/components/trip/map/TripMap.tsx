import { Anchor, Box, Button, Card, Group, LoadingOverlay, Select, Stack, Text, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconCalendar, IconMap2, IconMapPinOff } from '@tabler/icons-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer } from 'react-leaflet';
import { Link } from 'react-router-dom';

import 'leaflet/dist/leaflet.css';
import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { SurmaiTileLayer } from '@src/components/maps/SurmaiTileLayer.tsx';
import { ActivityExplorerModal } from '@src/components/trip/activities/ActivityExplorerModal.tsx';
import { DayPlanCard } from '@src/components/trip/map/DayPlanCard.tsx';
import { DayPlanLayer } from '@src/components/trip/map/DayPlanLayer.tsx';
import { FindOnMap } from '@src/components/trip/map/FindOnMap.tsx';
import { LiveFlights } from '@src/components/trip/map/LiveFlights.tsx';
import { OfflineMapCard } from '@src/components/trip/map/OfflineMapCard.tsx';
import { FitToPoints, TripEntryLayers } from '@src/components/trip/map/TripEntryLayers.tsx';
import classes from '@src/components/trip/map/TripMap.module.css';
import { boundsOf, destinationPositions, entryLink } from '@src/components/trip/map/tripMapData.ts';
import { kindLabel, missingLabel } from '@src/components/trip/map/tripMapLabels.ts';
import { ENTRY_COLORS, iconForEntry } from '@src/components/trip/map/tripMarkerIcons.ts';
import { useDayPlan } from '@src/components/trip/map/useDayPlan.ts';
import { useTripMapData } from '@src/components/trip/map/useTripMapData.ts';
import { useSavedMap } from '@src/lib/offline/savedMap.ts';

import type { UnplacedEntry } from '@src/components/trip/map/tripMapData.ts';
import type { Trip } from '@src/types/trips.ts';

// Draws streets itself, which takes code that nobody needs while the tile server is there
const SavedMapLayer = lazy(() => import('@src/components/maps/SavedMapLayer.tsx'));

/** A journey is between two places, which its form asks for; one place cannot be looked up for it. */
const hasOnePlace = ({ entryType, kind, missing }: UnplacedEntry) =>
  (missing === 'place' || missing === 'exact') &&
  (entryType !== 'transportation' || kind === 'rental_car' || kind === 'parking');

export const TripMap = ({ trip }: { trip: Trip }) => {
  const { t } = useTranslation();
  const tripId = trip.id;

  const { mapData, entries, loading } = useTripMapData(tripId);
  const plan = useDayPlan(trip, entries);
  const savedMap = useSavedMap(tripId);
  const [showSaved, setShowSaved] = useState(false);
  const { placesExplorerEnabled, placeSearchEnabled, offline } = useSurmaiContext();
  const canExplore = placesExplorerEnabled && trip.canUpdate && !offline;
  const [explorerOpened, { open: openExplorer, close: closeExplorer }] = useDisclosure(false);

  const points = useMemo(() => {
    const dayPoints = plan.chosen?.parts.flat().map((stop) => stop.position) || [];
    if (dayPoints.length > 0) return dayPoints;
    const entryPoints = mapData.markers.map((marker) => marker.position);
    return entryPoints.length > 0 ? entryPoints : destinationPositions(trip.destinations);
  }, [mapData, plan.chosen, trip.destinations]);

  const initialBounds = boundsOf(points);

  // What stands in the middle of its town is worth naming only to someone who can look it up
  const canFind = placeSearchEnabled && trip.canUpdate && !offline;
  const toFind: UnplacedEntry[] = [
    ...mapData.unplaced,
    ...(canFind
      ? mapData.markers
          .filter((marker) => marker.approximate)
          .map((marker): UnplacedEntry => ({ ...marker, missing: 'exact' }))
      : []),
  ];

  const inTown = toFind.some((entry) => entry.missing === 'exact');

  const legend = (['transportation', 'lodging', 'activity'] as const).map((type) => (
    <span key={type} className={classes.chip}>
      <span className={classes.dot} style={{ background: ENTRY_COLORS[type] }} />
      {type === 'transportation'
        ? t('transportation_section_name', 'Transportation')
        : type === 'lodging'
          ? t('lodging_section_name', 'Lodging')
          : t('activities', 'Activities')}
    </span>
  ));

  return (
    <Stack mt="sm" gap="sm">
      {canExplore && (
        <ActivityExplorerModal trip={trip} opened={explorerOpened} onClose={closeExplorer} onSuccess={() => {}} />
      )}
      <div className={classes.bar}>
        {!plan.chosen && <div className={classes.legend}>{legend}</div>}
        {plan.days.length > 0 && (
          <Select
            className={classes.daySelect}
            aria-label={t('trip_map_day', 'Day to show')}
            placeholder={t('trip_map_whole_trip', 'Whole trip')}
            data={plan.days.map(({ key, day }) => ({ value: key, label: day.format('ddd, MMM D') }))}
            value={plan.chosen?.key || null}
            onChange={plan.choose}
            leftSection={<IconCalendar size={16} />}
            clearable
          />
        )}
        {canExplore && (
          <Button variant="light" leftSection={<IconMap2 size={16} />} onClick={openExplorer}>
            {t('activity_explore', 'Explore things to do')}
          </Button>
        )}
      </div>
      <Card withBorder p={0} className={classes.frame}>
        <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ blur: 2 }} />
        <Box className={classes.map} data-testid="trip-map">
          <MapContainer
            center={initialBounds ? initialBounds[0] : [20, 0]}
            zoom={initialBounds ? 10 : 2}
            scrollWheelZoom={true}
            style={{ height: '100%', width: '100%' }}
          >
            {savedMap && (offline || showSaved) ? (
              <Suspense fallback={null}>
                <SavedMapLayer map={savedMap} tripId={tripId} />
              </Suspense>
            ) : (
              <SurmaiTileLayer />
            )}
            <FitToPoints points={points} />

            {plan.chosen ? (
              <DayPlanLayer plan={plan} />
            ) : (
              <TripEntryLayers tripId={tripId} data={mapData} showLinks />
            )}
            <LiveFlights tripId={tripId} />
          </MapContainer>
        </Box>
      </Card>

      <DayPlanCard plan={plan} />
      <OfflineMapCard trip={trip} shown={showSaved} onShow={setShowSaved} />

      {!loading && toFind.length > 0 && (
        <Card withBorder data-testid="trip-map-unplaced">
          <Group gap={6} mb={2}>
            <IconMapPinOff size={14} color="var(--mantine-color-dimmed)" />
            <Title order={3} className={classes.cardTitle}>
              {inTown
                ? t('trip_map_not_exact', 'Without an exact place')
                : t('trip_map_not_on_map', 'Not on the map')}
            </Title>
          </Group>
          <Text size="xs" c="dimmed" mb="xs">
            {inTown
              ? t(
                  'trip_map_not_exact_desc',
                  'With their exact place, these entries stand where they are on the map and count in the way through a day.'
                )
              : t(
                  'trip_map_not_on_map_desc',
                  'These entries have no place with coordinates. Pick a place, airport or destination when editing them to show them here.'
                )}
          </Text>
          <div role="list">
            {toFind.map((entry) => {
              const EntryIcon = iconForEntry(entry);
              const color = ENTRY_COLORS[entry.entryType];
              return (
                <div role="listitem" key={`${entry.id}-${entry.missing}`} className={classes.row}>
                  <div
                    className={classes.icon}
                    style={{ color, background: `color-mix(in srgb, ${color} 13%, transparent)` }}
                  >
                    <EntryIcon size={17} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <Anchor component={Link} to={entryLink(tripId, entry)} size="sm" fw={600} c="var(--mantine-color-text)" className={classes.name}>
                      {entry.name}
                    </Anchor>
                    <Text size="xs" c="dimmed">
                      {kindLabel(t, entry)} · {missingLabel(t, entry)}
                    </Text>
                  </div>
                  {hasOnePlace(entry) && (
                    <div className={classes.find}>
                      <FindOnMap trip={trip} entry={entry} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {!loading && mapData.markers.length === 0 && mapData.unplaced.length === 0 && (
        <Text size="sm" c="dimmed">
          {t('trip_map_empty', 'Add transportation, lodging or activities to see them on the map.')}
        </Text>
      )}
    </Stack>
  );
};
