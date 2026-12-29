import { Center, Container, Loader } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { TripOfflineStatus } from '@src/components/offline/TripOfflineStatus.tsx';
import { TripAreasView } from '@src/components/trip/areas/TripAreasView.tsx';
import { defaultCurrency } from '@src/components/trip/expenses/helper.ts';
import { getTrip, getTripAttachments, listExpenses, listTripTravellerProfiles } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { NotSavedError } from '@src/lib/offline/readWithFallback.ts';
import { saveTrip } from '@src/lib/offline/sync.ts';

import type { Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips.ts';

import '@src/pages/trips/ViewTrip.module.css';

// Also a phone on its side, which is wider than a small window
const PHONE = '(max-width: 50em), (pointer: coarse) and (max-height: 30em)';

export const ViewTrip = () => {
  const [docTitle, setDocTitle] = useState('Trip Details');
  usePageTitle(docTitle);

  const { offline } = useSurmaiContext();
  const onPhone = useMediaQuery(PHONE, false, { getInitialValueInEffect: false });
  const { user } = useCurrentUser();
  const { tripId } = useParams();
  const {
    isPending,
    data: liveTrip,
    dataUpdatedAt: tripUpdatedAt,
    error,
    refetch: refetchTrip,
  } = useQuery<Trip>({
    queryKey: ['trip', tripId],
    queryFn: () => getTrip(tripId || ''),
  });

  const {
    data: tripAttachments,
    refetch: refetchAttachments,
    isPending: attachmentsPending,
    dataUpdatedAt: attachmentsUpdatedAt,
  } = useQuery<Attachment[]>({
    queryKey: ['getTripAttachments', tripId],
    queryFn: () => getTripAttachments(tripId || ''),
  });

  const {
    data: expenses,
    isPending: expensesPending,
    refetch: refetchExpenses,
    dataUpdatedAt: expensesUpdatedAt,
  } = useQuery<Expense[]>({
    queryKey: ['listExpenses', tripId],
    queryFn: () => listExpenses(tripId || ''),
  });

  // Offline, changes to bookings, expenses and notes wait on this device, and
  // actions that need the server say so themselves
  const trip = liveTrip;

  // Refresh the saved copy whenever the data on screen was fetched again
  useEffect(() => {
    if (!offline && tripId && tripUpdatedAt) {
      saveTrip(tripId).catch((err) => console.log('Could not save trip for offline use', err));
    }
  }, [offline, tripId, tripUpdatedAt, attachmentsUpdatedAt, expensesUpdatedAt]);

  // Bookings show and edit their expense from here, so a cost saved without a
  // currency gets the one the totals take it to be in
  const currency = defaultCurrency(trip, user);
  const expenseMap = useMemo(() => {
    const map = new Map<string, Expense>();
    expenses?.forEach((expense) => {
      const { cost } = expense;
      map.set(expense.id, cost && !cost.currency ? { ...expense, cost: { ...cost, currency } } : expense);
    });
    return map;
  }, [expenses, currency]);

  const { data: tripTravellers = [] } = useQuery<TravellerProfile[]>({
    queryKey: ['listTripTravellerProfiles', tripId],
    queryFn: () => listTripTravellerProfiles(trip?.travellers || []),
    enabled: !!trip,
  });

  useEffect(() => {
    if (trip) {
      setDocTitle(trip.name);
    }
  }, [trip]);

  if (isPending || (trip && (attachmentsPending || expensesPending))) {
    return (
      <Center mih="60vh">
        <Loader aria-label="Loading" />
      </Center>
    );
  }

  if (!trip) {
    if (error instanceof NotSavedError) {
      return (
        <Container py={'sm'} size="xl" px={0}>
          <TripOfflineStatus tripId={tripId || ''} />
        </Container>
      );
    }
    throw error;
  }

  const refetchAll = async () => {
    await refetchTrip();
    await refetchAttachments();
    await refetchExpenses();
  };

  return (
    <TripAreasView
      // Another trip, from the search, starts afresh
      key={trip.id}
      trip={trip}
      attachments={tripAttachments || []}
      expenseMap={expenseMap}
      tripTravellers={tripTravellers}
      refetchTrip={refetchAll}
      wide={!onPhone}
    />
  );
};
