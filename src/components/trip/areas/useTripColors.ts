import { useComputedColorScheme } from '@mantine/core';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { getAttachmentUrl } from '@src/lib/api';
import { seedFromColor, seedFromPixels, tripPalettes } from '@src/lib/tripColors.ts';
import { placeholderColors } from '@src/lib/tripCover.ts';

import type { TripSeed } from '@src/lib/tripColors.ts';
import type { Trip } from '@src/types/trips.ts';

const SIDE = 48;
// Numbered, so that what an earlier version read from a pale photo is read again
const keyFor = (tripId: string) => `surmai-cover-colors-2-${tripId}`;

/** The size of the cover that is saved for offline use as well */
export const coverUrl = (trip: Trip, thumb = '300x125') =>
  trip.coverImage ? getAttachmentUrl(trip, trip.coverImage, { thumb }) : undefined;

/** What was read from this cover before, so the colours are there at once and without a connection. */
const remembered = (trip: Trip): TripSeed | null | undefined => {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(trip.id)) || 'null');
    return saved?.cover === trip.coverImage ? saved.seed : undefined;
  } catch {
    return undefined; // storage is blocked, or holds something else
  }
};

const remember = (trip: Trip, seed: TripSeed | null) => {
  try {
    localStorage.setItem(keyFor(trip.id), JSON.stringify({ cover: trip.coverImage, seed }));
  } catch {
    // Storage is blocked: the photo is read again next time
  }
};

const readPhoto = async (url: string): Promise<TripSeed | null> => {
  const image = new Image();
  // Without this a photo from another address cannot be read
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, SIDE, SIDE);
  return seedFromPixels(context.getImageData(0, 0, SIDE, SIDE).data) || null;
};

/** What the cover gives: undefined while it is read, null for one in greys or none at all. */
const useCoverSeed = (trip?: Trip) => {
  const url = trip && coverUrl(trip);
  const [read, setRead] = useState<{ url: string; seed: TripSeed | null }>();
  const seed = trip && url ? (read?.url === url ? read.seed : remembered(trip)) : null;

  useEffect(() => {
    if (!trip || !url || seed !== undefined) return;
    let gone = false;
    readPhoto(url).then(
      (found) => {
        remember(trip, found);
        if (!gone) setRead({ url, seed: found });
      },
      // It could not be loaded now, so it is tried again on the next visit
      () => !gone && setRead({ url, seed: null })
    );
    return () => {
      gone = true;
    };
  }, [trip, url, seed]);

  return seed;
};

/** A trip without a photo, or with one in greys, uses the colours that already stand in for its cover. */
const placeholderSeed = (tripId: string) => {
  const [light, deep] = placeholderColors(tripId);
  return seedFromColor(deep, light);
};

const hues = ({ block, page }: TripSeed) => [block.h, block.c, page.h, page.c].join();

/** The whole app takes the colours of a trip while it is open. Gives those of its places to sleep. */
export const useTripColors = (trip: Trip) => {
  const scheme = useComputedColorScheme('light');
  const { showColors } = useSurmaiContext();
  const cover = useCoverSeed(trip);
  const found = cover || placeholderSeed(trip.id);
  // Its numbers and not the object, which is a new one on every render
  const key = hues(found);
  const seed = useMemo(() => found, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    showColors?.(seed);
    return () => showColors?.(undefined);
  }, [seed, showColors]);

  return useMemo(() => ({ stays: tripPalettes(seed)[scheme].stays }), [seed, scheme]);
};

/** The pages outside of trips take the colours of the current or next one. */
export const useFollowTrip = (trip: Trip | undefined, loaded: boolean) => {
  const { followColors } = useSurmaiContext();
  const cover = useCoverSeed(trip);
  const seed = trip ? cover || (cover === null ? placeholderSeed(trip.id) : undefined) : undefined;
  const key = seed && hues(seed);
  useEffect(() => {
    if (key ? !!seed : loaded && !trip) followColors?.(seed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, loaded, !trip, followColors]);
};
