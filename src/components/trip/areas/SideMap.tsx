import { lazy, Suspense, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, useMap } from 'react-leaflet';

import 'leaflet/dist/leaflet.css';
import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { SurmaiTileLayer } from '@src/components/maps/SurmaiTileLayer.tsx';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { DayPlanLayer } from '@src/components/trip/map/DayPlanLayer.tsx';
import { LiveFlights } from '@src/components/trip/map/LiveFlights.tsx';
import { FitToPoints, TripEntryLayers } from '@src/components/trip/map/TripEntryLayers.tsx';
import { boundsOf, destinationPositions } from '@src/components/trip/map/tripMapData.ts';
import { useDayPlan } from '@src/components/trip/map/useDayPlan.ts';
import { useTripMapData } from '@src/components/trip/map/useTripMapData.ts';
import { useSavedMap } from '@src/lib/offline/savedMap.ts';

const SavedMapLayer = lazy(() => import('@src/components/maps/SavedMapLayer.tsx'));

/** Leaflet only follows the size of the window, and a panel beside it changes the map's as well. */
const FollowSize = () => {
  const map = useMap();
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
};

/** The map beside a day or the bookings: the open booking, else the stops of the day, else the whole trip. */
export const SideMap = ({ day }: { day?: string }) => {
  const { t } = useTranslation();
  const { trip, openId } = useTripScreen();
  const { offline } = useSurmaiContext();
  const { mapData, entries } = useTripMapData(trip.id);
  const plan = useDayPlan(trip, entries, day);
  const savedMap = useSavedMap(trip.id);

  const { points, ofDay } = useMemo(() => {
    const all = mapData.markers.map((marker) => marker.position);
    const open = mapData.markers.filter((marker) => marker.id === openId).map((marker) => marker.position);
    const stops = plan.chosen?.parts.flat().map((stop) => stop.position) || [];
    const near = open.length > 0 ? open : stops.length > 0 ? stops : all;
    return {
      points: near.length > 0 ? near : destinationPositions(trip.destinations),
      ofDay: stops.length > 0 && (open.length === 0 || open.every((at) => stops.some((stop) => stop[0] === at[0] && stop[1] === at[1]))),
    };
  }, [mapData, plan.chosen, openId, trip.destinations]);
  const start = boundsOf(points);

  return (
    <MapContainer
      center={start ? start[0] : [20, 0]}
      zoom={start ? 10 : 2}
      style={{ height: '100%', width: '100%' }}
      aria-label={t('trip_map', 'Map')}
    >
      {savedMap && offline ? (
        <Suspense fallback={null}>
          <SavedMapLayer map={savedMap} tripId={trip.id} />
        </Suspense>
      ) : (
        <SurmaiTileLayer />
      )}
      <FollowSize />
      <FitToPoints points={points} />
      {ofDay ? <DayPlanLayer plan={plan} /> : <TripEntryLayers tripId={trip.id} data={mapData} showLinks />}
      <LiveFlights tripId={trip.id} />
    </MapContainer>
  );
};
