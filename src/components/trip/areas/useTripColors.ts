import { useComputedColorScheme } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';

import { getAttachmentUrl } from '@src/lib/api';
import { seedFromColor, seedFromPixels, tripPalettes } from '@src/lib/tripColors.ts';
import { placeholderColors } from '@src/lib/tripCover.ts';

import type { TripPalette, TripSeed } from '@src/lib/tripColors.ts';
import type { Trip } from '@src/types/trips.ts';
import type { CSSProperties } from 'react';

const SIDE = 48;
const keyFor = (tripId: string) => `surmai-cover-colors-${tripId}`;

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

const variables = (colors: TripPalette) =>
  ({
    '--trip-page': colors.page,
    '--trip-raise': colors.raise,
    '--trip-ink': colors.ink,
    '--trip-muted': colors.muted,
    '--trip-line': colors.line,
    '--trip-block': colors.block,
    '--trip-block-text': colors.blockText,
    '--trip-block-line': colors.blockLine,
    '--trip-link': colors.link,
    '--trip-selected': colors.selected,
    '--trip-on-selected': colors.onSelected,
    '--trip-waiting': colors.waiting,
    '--trip-waiting-back': colors.waitingBack,
    '--trip-missing': colors.missing,
    '--trip-missing-back': colors.missingBack,
  }) as CSSProperties;

/**
 * The colours of a trip from its cover photo, as CSS variables, in the light
 * or dark the person chose. A trip without a photo, or with one in greys, uses
 * the colours that already stand in for its cover.
 */
export const useTripColors = (trip: Trip) => {
  const scheme = useComputedColorScheme('light');
  const url = coverUrl(trip);
  const [read, setRead] = useState<{ url: string; seed: TripSeed | null }>();
  const seed = url ? (read?.url === url ? read.seed : remembered(trip)) : null;

  useEffect(() => {
    if (!url || seed !== undefined) return;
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

  return useMemo(() => {
    const [light, deep] = placeholderColors(trip.id);
    const colors = tripPalettes(seed || seedFromColor(deep, light))[scheme];
    return { style: variables(colors), stays: colors.stays };
  }, [seed, scheme, trip.id]);
};
