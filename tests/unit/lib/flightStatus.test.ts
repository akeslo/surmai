import { describe, expect, it } from 'vitest';

import { liveFlight } from '@src/lib/flightStatus';

import type { FlightStatus } from '@src/lib/api';
import type { Transportation } from '@src/types/trips';

const flight = {
  id: 'f',
  type: 'flight',
  departureTime: '2027-03-01 10:00:00',
  arrivalTime: '2027-03-01 12:00:00',
  departureTimezone: 'America/New_York',
  arrivalTimezone: 'America/New_York',
  metadata: {},
} as unknown as Transportation;
const status = (values: object) =>
  ({ departureDelayMinutes: 0, arrivalDelayMinutes: 0, ...values }) as unknown as FlightStatus;

describe('liveFlight', () => {
  it('knows nothing without a status', () => {
    expect(liveFlight(flight, undefined)).toBeUndefined();
    expect(liveFlight(flight, status({ status: 'no such state' }))).toBeUndefined();
  });

  it('counts a delay from the time at the airport', () => {
    const live = liveFlight(flight, status({ status: 'scheduled', departureDelayMinutes: 45 }));
    expect(live?.departure?.toISOString()).toBe('2027-03-01T15:45:00.000Z');
    expect(live?.arrival).toBeUndefined();
  });

  it('takes the times of the provider as UTC, and the real one before the estimate', () => {
    const live = liveFlight(
      flight,
      status({ status: 'landed', estimatedArrival: '2027-03-01T17:20:00', actualArrival: '2027-03-01T17:11:00' })
    );
    expect(live?.arrival?.toISOString()).toBe('2027-03-01T17:11:00.000Z');
  });
});
