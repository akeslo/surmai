import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { TripMapEntryType } from '@src/components/trip/map/tripMapData.ts';

/** A place found by its name or address, as the server trimmed it. */
export type FoundPlace = {
  /** The OpenStreetMap element, such as node/123 */
  id: string;
  name: string;
  /** Such as museum, restaurant or house */
  kind?: string;
  address?: string;
  latitude: number;
  longitude: number;
  /** People go there to eat or drink */
  food?: boolean;
};

/** Looks a place up, preferring what is near one of the trip's destinations. */
export const findPlaces = async (
  tripId: string,
  search: { query: string; destinationId?: string; language?: string }
): Promise<FoundPlace[]> => {
  const response = await pb.send<{ places: FoundPlace[] }>(`/api/surmai/trip/${tripId}/place-search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(search),
  });
  return response.places || [];
};

const COLLECTIONS: Record<TripMapEntryType, string> = {
  transportation: 'transportations',
  lodging: 'lodgings',
  activity: 'activities',
};

/** Puts a booking on the map where it is, beside the town that its place names. */
export const saveLocation = async (type: TripMapEntryType, id: string, place: FoundPlace): Promise<void> => {
  const collection = pb.collection(COLLECTIONS[type]);
  // Read first, because the metadata is saved as a whole
  const { metadata } = await collection.getOne(id, { fields: 'metadata' });
  await collection.update(id, { metadata: { ...metadata, location: toLocation(place) } });
};

/** What a booking keeps of a place that was found for it. */
export const toLocation = ({ id, latitude, longitude }: FoundPlace) => ({ osmId: id, latitude, longitude });
