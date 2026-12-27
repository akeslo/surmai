import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { LatLng } from '@src/components/trip/map/tripMapData.ts';

export type TravelMode = 'car' | 'foot' | 'bike';
export type DayRoute = { legs: { meters: number; seconds: number }[]; line: LatLng[] };

/** The way along the stops. The route server is sent these coordinates and nothing about the trip. */
export const findDayRoute = (tripId: string, mode: TravelMode, stops: LatLng[]): Promise<DayRoute> =>
  pb.send<DayRoute>(`/api/surmai/trip/${tripId}/day-route`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode, stops }),
  });
