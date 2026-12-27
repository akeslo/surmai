import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

export type OfflineMapProblem = 'too_big' | 'no_places' | 'unreachable';

/** How the map of a trip's area stands on the server. */
export type OfflineMapInfo = {
  state: 'none' | 'working' | 'ready' | 'failed';
  bytes?: number;
  done?: number;
  maxZoom?: number;
  madeAt?: string;
  problem?: OfflineMapProblem;
};

export type OfflineMapSize = { bytes?: number; maxZoom?: number; limit: number; problem?: OfflineMapProblem };

const path = (tripId: string) => `/api/surmai/trip/${tripId}/offline-map`;

export const getOfflineMap = (tripId: string) => pb.send<OfflineMapInfo>(path(tripId), { requestKey: null });

/** How large it would be, without making it. */
export const measureOfflineMap = (tripId: string) =>
  pb.send<OfflineMapSize>(`${path(tripId)}/measure`, { method: 'POST' });

export const makeOfflineMap = (tripId: string) => pb.send<OfflineMapInfo>(path(tripId), { method: 'POST' });

/** The whole map, telling how much of it is in as it comes. */
export const downloadOfflineMap = async (tripId: string, onProgress: (done: number) => void): Promise<Blob> => {
  const response = await fetch(pb.buildURL(`${path(tripId)}/file`), {
    headers: { Authorization: pb.authStore.token },
    cache: 'no-store',
  });
  if (!response.ok || !response.body) throw new Error(`The map could not be loaded: ${response.status}`);
  const expected = Number(response.headers.get('Content-Length')) || 0;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let done = 0;
  const reader = response.body.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    parts.push(next.value);
    done += next.value.length;
    onProgress(done);
  }
  if (expected && done < expected) throw new Error('The connection ended before the map was in');
  return new Blob(parts);
};
