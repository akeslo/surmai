/*
  Where a link into a trip leads. The trip has four areas, and what used to be
  a tab of its own is a page of "More". The old names after the # keep working.
*/

export type TripArea = 'days' | 'bookings' | 'map' | 'more';
export type MorePage = 'about' | 'attachments' | 'expenses' | 'notes' | 'todo' | 'packing' | 'ideas' | 'journal';
export type TripView = { area: TripArea; page?: MorePage };

export const TRIP_AREAS: TripArea[] = ['days', 'bookings', 'map', 'more'];

const VIEWS: Record<string, TripView> = {
  days: { area: 'days' },
  itinerary: { area: 'days' },
  bookings: { area: 'bookings' },
  organization: { area: 'bookings' },
  map: { area: 'map' },
  more: { area: 'more' },
  about: { area: 'more', page: 'about' },
  attachments: { area: 'more', page: 'attachments' },
  expenses: { area: 'more', page: 'expenses' },
  notes: { area: 'more', page: 'notes' },
  todo: { area: 'more', page: 'todo' },
  packing: { area: 'more', page: 'packing' },
  ideas: { area: 'more', page: 'ideas' },
  journal: { area: 'more', page: 'journal' },
};

const named = <T>(map: Record<string, T>, name: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(map, name) ? map[name] : undefined;

/** What an address opens. A link to a booking, or to a form for one, opens the bookings. */
export const readTripView = (hash: string, search = ''): TripView => {
  const view = named(VIEWS, hash.replace(/^#/, ''));
  if (view) return view;
  const params = new URLSearchParams(search);
  return { area: params.has('entry') || params.has('add') ? 'bookings' : 'days' };
};
