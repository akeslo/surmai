import { useQuery } from '@tanstack/react-query';

import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { storeDelete, storeGet, storeSet } from '@src/lib/offline/store.ts';

/** The map of a trip's area on this device. It goes with everything else when the person signs out. */
export type SavedMap = { file: Blob; maxZoom: number; madeAt?: string; savedAt: number };

const mapKey = (tripId: string) => `${pb.authStore.record?.id}/map/${tripId}`;

export const getSavedMap = async (tripId: string): Promise<SavedMap | null> =>
  (pb.authStore.record && (await storeGet<SavedMap>(mapKey(tripId)))) || null;

export const putSavedMap = async (tripId: string, map: Omit<SavedMap, 'savedAt'>) => {
  // Asks the browser not to clear it when space runs short; it may say no
  await globalThis.navigator?.storage?.persist?.().catch(() => false);
  await storeSet(mapKey(tripId), { ...map, savedAt: Date.now() });
};

export const removeSavedMap = (tripId: string) => storeDelete(mapKey(tripId));

export const savedMapQuery = (tripId: string) => ({
  queryKey: ['savedMap', tripId],
  queryFn: () => getSavedMap(tripId),
  // It is on this device, so there is nothing to wait for a connection for
  networkMode: 'always' as const,
  staleTime: Infinity,
});

export const useSavedMap = (tripId: string) => useQuery<SavedMap | null>(savedMapQuery(tripId)).data;

/** "23 MB", with a decimal below ten. */
export const formatMegabytes = (bytes: number, locale?: string) => {
  const megabytes = bytes / 1e6;
  return `${megabytes.toLocaleString(locale, { maximumFractionDigits: megabytes < 10 ? 1 : 0 })} MB`;
};
