import { describe, expect, it } from 'vitest';

import { readTripView } from '@src/lib/tripAreas';

describe('links into a trip', () => {
  it('opens the days without anything after the address', () => {
    expect(readTripView('')).toEqual({ area: 'days' });
  });

  it.each([
    ['#organization', { area: 'bookings' }],
    ['#itinerary', { area: 'days' }],
    ['#map', { area: 'map' }],
    ['#attachments', { area: 'more', page: 'attachments' }],
    ['#expenses', { area: 'more', page: 'expenses' }],
    ['#notes', { area: 'more', page: 'notes' }],
  ])('keeps the old link %s working', (hash, view) => {
    expect(readTripView(hash)).toEqual(view);
  });

  it('opens the bookings for a link to a booking or a form', () => {
    expect(readTripView('', '?entry=abc')).toEqual({ area: 'bookings' });
    expect(readTripView('', '?add=lodging&from=2027-01-01')).toEqual({ area: 'bookings' });
    expect(readTripView('#days', '?entry=abc')).toEqual({ area: 'days' });
  });

  it('ignores a name it does not know', () => {
    expect(readTripView('#constructor')).toEqual({ area: 'days' });
  });
});
