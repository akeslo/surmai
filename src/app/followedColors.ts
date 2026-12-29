import type { TripSeed } from '@src/lib/tripColors.ts';

const KEY = 'surmai-app-colors';

/** The colours the pages outside of trips had last, so that they are there at once. */
export const followedColors = (): TripSeed | undefined => {
  try {
    const seed = JSON.parse(localStorage.getItem(KEY) || 'null');
    return [seed?.block, seed?.page].every((hue) => Number.isFinite(hue?.h) && Number.isFinite(hue?.c))
      ? seed
      : undefined;
  } catch {
    return undefined; // storage is blocked, or holds something else
  }
};

export const keepFollowedColors = (seed: TripSeed | undefined) => {
  try {
    if (seed) localStorage.setItem(KEY, JSON.stringify(seed));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: the home page works them out again
  }
};
