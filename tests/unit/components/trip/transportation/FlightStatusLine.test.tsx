import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import dayjs from 'dayjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FlightStatusLine } from '@src/components/trip/transportation/FlightStatusLine';
import * as api from '@src/lib/api';
import { mayBeFlightDay } from '@src/lib/hooks/useFlightStatus';

import { withQueryClient } from '@tests/unit/helpers/queryClient';

import type { FlightStatus } from '@src/lib/api';
import type { Transportation } from '@src/types/trips';

vi.mock('@src/lib/api', () => ({ getFlightStatus: vi.fn() }));
vi.mock('@src/auth/useCurrentUser', () => ({ useCurrentUser: () => ({ user: { timeFormat: '24' } }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, options: Record<string, unknown> = {}) =>
      fallback.replace(/{{\s*(\w+)\s*}}/g, (_match, name: string) => String(options[name] ?? '')),
  }),
}));

const today = dayjs().format('YYYY-MM-DD');

const flight = (fields: Partial<Transportation> = {}) =>
  ({
    id: 'tr-1',
    type: 'flight',
    origin: 'JFK',
    destination: 'LHR',
    departureTime: `${today}T18:00:00Z`,
    arrivalTime: `${dayjs().add(1, 'day').format('YYYY-MM-DD')}T06:00:00Z`,
    metadata: {
      flightNumber: 'AA100',
      origin: { timezone: 'UTC' },
      destination: { timezone: 'UTC' },
    },
    ...fields,
  }) as unknown as Transportation;

const status = (fields: Partial<FlightStatus> = {}): FlightStatus => ({
  status: 'scheduled',
  departureDelayMinutes: 0,
  arrivalDelayMinutes: 0,
  checkedAt: `${today}T12:04:00Z`,
  ...fields,
});

const renderLine = (transportation: Transportation) => {
  const Wrapper = withQueryClient();
  return render(
    <MantineProvider>
      <Wrapper>
        <FlightStatusLine transportation={transportation} />
      </Wrapper>
    </MantineProvider>
  );
};

describe('FlightStatusLine', () => {
  beforeEach(() => {
    vi.mocked(api.getFlightStatus).mockReset();
  });

  it('marks what is worked out from the aircraft as estimated and credits the source', async () => {
    vi.mocked(api.getFlightStatus).mockResolvedValue(
      status({
        status: 'departed',
        estimated: true,
        source: 'adsb.lol',
        arrivalDelayMinutes: 5,
        estimatedArrival: `${today}T20:10:00Z`,
      })
    );
    renderLine(flight());

    expect(await screen.findByText('In the air')).toBeInTheDocument();
    expect(screen.getByText('Arrives about 20:10')).toBeInTheDocument();
    expect(screen.getByText(/estimated from adsb.lol/)).toBeInTheDocument();
  });

  it('does not call a flight on time that is only heard on the ground, nor one that is not heard', async () => {
    vi.mocked(api.getFlightStatus).mockResolvedValue(status({ estimated: true, source: 'adsb.lol' }));
    const { unmount } = renderLine(flight());
    expect(await screen.findByText('Not left yet')).toBeInTheDocument();
    unmount();

    vi.mocked(api.getFlightStatus).mockResolvedValue(status({ estimated: true, status: 'unknown' }));
    renderLine(flight());
    expect(await screen.findByText('No live signal')).toBeInTheDocument();
    expect(screen.queryByText('On time')).not.toBeInTheDocument();
  });

  it('shows the departure gate and terminal of a flight on time', async () => {
    vi.mocked(api.getFlightStatus).mockResolvedValue(status({ departureGate: 'B12', departureTerminal: '8' }));
    renderLine(flight());

    expect(await screen.findByText('On time')).toBeInTheDocument();
    expect(screen.getByText('Gate B12')).toBeInTheDocument();
    expect(screen.getByText('Terminal 8')).toBeInTheDocument();
    expect(api.getFlightStatus).toHaveBeenCalledWith('tr-1');
  });

  it('says how late a flight is and when it now leaves, on the clock at the airport', async () => {
    vi.mocked(api.getFlightStatus).mockResolvedValue(
      status({
        status: 'delayed',
        departureDelayMinutes: 85,
        estimatedDeparture: `${today}T19:25:00Z`,
        departureGate: 'B12',
      })
    );
    renderLine(
      flight({
        metadata: { flightNumber: 'AA100', origin: { timezone: 'America/New_York' } },
      } as Partial<Transportation>)
    );

    expect(await screen.findByText('Delayed 1 h 25 min')).toBeInTheDocument();
    const newYork = dayjs.utc(`${today}T19:25:00Z`).tz('America/New_York').format('HH:mm');
    expect(screen.getByText(`Leaves ${newYork}`)).toBeInTheDocument();
  });

  it('switches to the arrival gate and baggage claim once the flight has landed', async () => {
    vi.mocked(api.getFlightStatus).mockResolvedValue(
      status({ status: 'landed', departureGate: 'B12', arrivalGate: 'C7', arrivalTerminal: '3', baggageClaim: '5' })
    );
    renderLine(flight());

    expect(await screen.findByText('Landed')).toBeInTheDocument();
    expect(screen.getByText('Gate C7')).toBeInTheDocument();
    expect(screen.getByText('Bags at 5')).toBeInTheDocument();
    expect(screen.queryByText('Gate B12')).not.toBeInTheDocument();
  });

  it('credits FlightAware for its data', async () => {
    vi.mocked(api.getFlightStatus).mockResolvedValue(status({ source: 'FlightAware' }));
    renderLine(flight());

    expect(await screen.findByText('On time')).toBeInTheDocument();
    expect(screen.getByText(/as of .* · FlightAware/)).toBeInTheDocument();
    expect(screen.queryByText(/estimated from/)).not.toBeInTheDocument();
  });

  it('keeps the last known status with its time when there is no live data', async () => {
    vi.mocked(api.getFlightStatus).mockResolvedValue(status({ departureGate: 'B12', noLiveData: true }));
    const { unmount } = renderLine(flight());
    const at = dayjs(`${today}T12:04:00Z`).format('HH:mm');
    expect(await screen.findByText(`No live data, last known at ${at}`)).toBeInTheDocument();
    expect(screen.getByText('Gate B12')).toBeInTheDocument();
    unmount();

    vi.mocked(api.getFlightStatus).mockResolvedValue(status({ status: 'unknown', noLiveData: true }));
    renderLine(flight());
    expect(await screen.findByText('No live data')).toBeInTheDocument();
    expect(screen.queryByText(/last known|as of/)).not.toBeInTheDocument();
  });

  it('shows nothing when there is no status', async () => {
    vi.mocked(api.getFlightStatus).mockResolvedValue(null);
    renderLine(flight());

    await vi.waitFor(() => expect(api.getFlightStatus).toHaveBeenCalled());
    expect(screen.queryByTestId('flight-status')).not.toBeInTheDocument();
  });

  it('does not ask on other days, or for a flight without a number', () => {
    renderLine(flight({ departureTime: '2020-01-01T10:00:00Z', arrivalTime: '2020-01-01T14:00:00Z' }));
    renderLine(flight({ id: 'tr-2', metadata: {} } as Partial<Transportation>));

    expect(api.getFlightStatus).not.toHaveBeenCalled();
  });
});

describe('mayBeFlightDay', () => {
  const now = dayjs('2026-06-01T12:00:00');
  const at = (departureTime: string, arrivalTime: string) => mayBeFlightDay({ departureTime, arrivalTime }, now);

  it('takes the day it leaves through the day it lands, a day either side', () => {
    expect(at('2026-06-01T18:00:00Z', '2026-06-02T06:00:00Z')).toBe(true);
    expect(at('2026-05-30T22:00:00Z', '2026-05-31T06:00:00Z')).toBe(true);
    expect(at('2026-06-02T08:00:00Z', '2026-06-02T09:00:00Z')).toBe(true);
    expect(at('2026-06-04T08:00:00Z', '2026-06-04T09:00:00Z')).toBe(false);
    expect(at('2026-05-28T08:00:00Z', '2026-05-28T09:00:00Z')).toBe(false);
  });

  // The server gives a status from the start of the day at the airport. Seen
  // from Los Angeles, 17:00 in Tokyo on 10 January is midnight of the 10th,
  // and that day begins in Tokyo at 07:00 on the 9th.
  it('is open by the time the day begins at an airport far to the east', () => {
    const tokyo = { departureTime: '2027-01-10T17:00:00', arrivalTime: '2027-01-10T10:00:00' };
    expect(mayBeFlightDay(tokyo, dayjs('2027-01-09T07:00:00'))).toBe(true);
    expect(mayBeFlightDay(tokyo, dayjs('2027-01-08T23:00:00'))).toBe(false);
  });
});
