import { getAttachmentUrl } from '@src/lib/api';

import type { Trip } from '@src/types/trips.ts';

// Earthy pairs that sit well under white text in light and dark
const gradients = [
  ['#d4a373', '#b5653c'],
  ['#7b9484', '#4a6354'],
  ['#8792a9', '#41506c'],
  ['#66b7b0', '#1d7d78'],
  ['#b9a5a5', '#765252'],
  ['#c8a26a', '#7d5b2a'],
];

/** The two colours of a trip without a cover, the same on every visit. */
export const placeholderColors = (seed: string) => {
  const sum = [...seed].reduce((total, char) => total + char.charCodeAt(0), 0);
  return gradients[sum % gradients.length];
};

/** A colour of its own for a trip without a cover. */
export const placeholderGradient = (seed: string) => {
  const [from, to] = placeholderColors(seed);
  return `linear-gradient(135deg, ${from}, ${to})`;
};

/** The background for a trip's swatch: its cover if it has one. */
export const tripSwatch = (trip: Trip, thumb = '100x100') =>
  trip.coverImage
    ? `center / cover no-repeat url("${getAttachmentUrl(trip, trip.coverImage, { thumb })}")`
    : placeholderGradient(trip.id);
