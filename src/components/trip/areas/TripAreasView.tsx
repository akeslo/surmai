import { Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { Header } from '@src/components/nav/Header.tsx';
import { refreshTrips } from '@src/components/offline/refreshTrips.ts';
import { TripOfflineStatus } from '@src/components/offline/TripOfflineStatus.tsx';
import { BookingsView } from '@src/components/trip/areas/BookingsView.tsx';
import { NoteForm, NoteSheet, PlaceForm, PlaceSheet } from '@src/components/trip/areas/DaySheets.tsx';
import { DayStrip } from '@src/components/trip/areas/DayStrip.tsx';
import { DaysView } from '@src/components/trip/areas/DaysView.tsx';
import { EntryFields, EntryForm } from '@src/components/trip/areas/EntryForm.tsx';
import { useEntryFormTitle } from '@src/components/trip/areas/entryForms.ts';
import { EntryDetails, EntrySheet } from '@src/components/trip/areas/EntrySheet.tsx';
import { useEntryText } from '@src/components/trip/areas/entryText.ts';
import { MoreView } from '@src/components/trip/areas/MoreView.tsx';
import { SideMap } from '@src/components/trip/areas/SideMap.tsx';
import { OpenPanel, SideInfo } from '@src/components/trip/areas/SidePanel.tsx';
import classes from '@src/components/trip/areas/TripAreasView.module.css';
import { TripCover } from '@src/components/trip/areas/TripCover.tsx';
import { TripScreenContext } from '@src/components/trip/areas/tripScreen.ts';
import { TripTabBar } from '@src/components/trip/areas/TripTabBar.tsx';
import { useTripColors } from '@src/components/trip/areas/useTripColors.ts';
import { useTripDays } from '@src/components/trip/areas/useTripDays.ts';
import { useTripTimeline } from '@src/components/trip/areas/useTripTimeline.ts';
import { openEditTrip } from '@src/components/trip/basic/tripActions.ts';
import { TripMap } from '@src/components/trip/map/TripMap.tsx';
import { duplicateOf } from '@src/lib/duplicate.ts';
import { atTime } from '@src/lib/hooks/useAddFromLink.ts';
import { useShortcuts } from '@src/lib/hooks/useShortcuts.ts';
import { dayString } from '@src/lib/localTime.ts';
import { stayKey } from '@src/lib/sleepStrip.ts';
import { readTripView, TRIP_AREAS } from '@src/lib/tripAreas.ts';

import type { EntryFormRequest } from '@src/components/trip/areas/entryForms.ts';
import type { AddRequest, TripScreen } from '@src/components/trip/areas/tripScreen.ts';
import type { DayEntry } from '@src/lib/dayOrder.ts';
import type {
  Activity,
  Attachment,
  Expense,
  Lodging,
  Transportation,
  TravellerProfile,
  Trip,
  TripListItem,
} from '@src/types/trips.ts';

/** What a new booking starts from: the days it was asked for, at usual times. */
const startFrom = ({ kind, type, from, to }: AddRequest): EntryFormRequest => {
  if (kind === 'transportation') {
    const name = !type ? 'flight' : type === 'car_rental' ? 'rental_car' : type;
    const entry = from
      ? ({ departureTime: atTime(from, '09:00'), arrivalTime: atTime(to || from, '12:00') } as Transportation)
      : undefined;
    return { kind, type: name, entry, edit: false };
  }
  if (kind === 'lodging') {
    const entry = from
      ? ({ startDate: atTime(from, '15:00'), endDate: atTime(to, '11:00') } as Lodging)
      : undefined;
    return { kind, type: type || 'hotel', entry, edit: false };
  }
  const entry = {
    ...(type === 'restaurant' && { type }),
    ...(from && { startDate: atTime(from, '10:00'), endDate: atTime(from, '12:00') }),
  } as Activity;
  return { kind, type: type || '', entry, edit: false };
};

const formFor = (item: DayEntry, edit: boolean): EntryFormRequest => {
  const type = item.entry.type || '';
  if (item.kind === 'transportation') {
    return { kind: item.kind, type, entry: edit ? item.entry : duplicateOf(item.entry), edit };
  }
  if (item.kind === 'lodging') {
    return { kind: item.kind, type, entry: edit ? item.entry : duplicateOf(item.entry), edit };
  }
  return { kind: item.kind, type, entry: edit ? item.entry : duplicateOf(item.entry), edit };
};

/** Which area each number key opens; 5 and 6 are what they were when these were tabs. */
const NUMBER_KEYS = [...TRIP_AREAS, 'expenses', 'notes'];

/**
 * A trip: its cover, and one of four areas. On a phone the area has the screen
 * and the rest opens over it; with more room a panel and the map stand beside
 * it. The address after the # says which area, so links and the Back button
 * work; the names from before keep working.
 */
export const TripAreasView = ({
  trip,
  attachments,
  expenseMap,
  tripTravellers,
  refetchTrip,
  wide: roomNow,
}: {
  trip: Trip;
  attachments: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers: TravellerProfile[];
  refetchTrip: () => void;
  wide: boolean;
}) => {
  const { t } = useTranslation();
  const { offline } = useSurmaiContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { hash, search } = useLocation();
  const { area, page } = readTripView(hash, search);
  const timeline = useTripTimeline(trip);
  const days = useTripDays(trip, timeline);
  const { stays } = useTripColors(trip);
  const { ofEntry } = useEntryText();
  const formTitle = useEntryFormTitle();
  const canEdit = !!trip.canUpdate;

  const [scrolled, setScrolled] = useState(false);
  const [again, setAgain] = useState(0);
  const [opened, setOpened] = useState<{ kind: DayEntry['kind']; id: string }>();
  const [form, setForm] = useState<EntryFormRequest>();
  const [note, setNote] = useState<{ day: string; note?: TripListItem }>();
  const [placeDay, setPlaceDay] = useState<string>();
  /** Each form that opens is a new one, also after another of its kind */
  const [formNumber, setFormNumber] = useState(0);

  // Turning a tablet does not take a half-filled form away
  const writing = !!form || !!note || !!placeDay;
  const [wide, setWide] = useState(roomNow);
  if (wide !== roomNow && !writing) setWide(roomNow);

  // Another area starts at its top
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [area, page, again]);

  // A link to a day, from the search
  const [params, setParams] = useSearchParams();
  const linked = params.get('day');
  useEffect(() => {
    if (!linked || !timeline.loaded) return;
    if (days.all.includes(linked)) days.select(linked);
    setParams(
      (current) => {
        current.delete('day');
        return current;
      },
      { replace: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, timeline.loaded]);

  const touched = useRef(false);
  const cameFrom = useRef<Element | null>(null);
  const clear = () => {
    touched.current = false;
    setOpened(undefined);
    setForm(undefined);
    setNote(undefined);
    setPlaceDay(undefined);
  };
  /** Opens something else beside the list, but asks before a filled-in form goes. */
  const change = (run: () => void) => {
    const go = () => {
      if (wide && !opened && !writing) cameFrom.current = document.activeElement;
      clear();
      setFormNumber((number) => number + 1);
      run();
    };
    if (!wide || !writing || !touched.current) return go();
    openConfirmModal({
      title: t('trip_leave_form', 'Leave this form?'),
      children: <Text size="sm">{t('trip_leave_form_hint', 'What you filled in is not saved.')}</Text>,
      confirmProps: { color: 'red' },
      labels: { confirm: t('trip_leave', 'Leave'), cancel: t('trip_keep_writing', 'Keep writing') },
      onConfirm: go,
    });
  };
  const back = () => {
    if (cameFrom.current instanceof HTMLElement && cameFrom.current.isConnected) {
      cameFrom.current.focus({ preventScroll: true });
    }
  };
  const close = () => change(back);
  /** Saved or cancelled on purpose */
  const finish = () => {
    clear();
    back();
  };

  const edit =
    canEdit && !offline ? () => openEditTrip({ trip, t, isMobile: !wide, refetch: refetchTrip }) : undefined;
  useShortcuts({
    e: () => edit?.(),
    ...(wide && (opened || writing) && { escape: close }),
    ...Object.fromEntries(
      NUMBER_KEYS.map((name, index) => [String(index + 1), () => navigate({ hash: name }, { replace: true })])
    ),
  });

  const { transportations, lodgings, activities, today, phase, colors } = timeline;
  const item = useMemo((): DayEntry | undefined => {
    if (!opened) return undefined;
    if (opened.kind === 'transportation') {
      const entry = transportations?.find(({ id }) => id === opened.id);
      return entry && { kind: opened.kind, entry };
    }
    if (opened.kind === 'lodging') {
      const entry = lodgings?.find(({ id }) => id === opened.id);
      return entry && { kind: opened.kind, entry };
    }
    const entry = activities?.find(({ id }) => id === opened.id);
    return entry && { kind: opened.kind, entry };
  }, [opened, transportations, lodgings, activities]);

  const refetch = () => {
    void refreshTrips(queryClient, [trip.id]);
  };
  const firstDay = days.day || (phase === 'during' ? today : dayjs(trip.startDate).format('YYYY-MM-DD'));

  const screen: TripScreen = {
    trip,
    timeline,
    days,
    wide,
    openId: wide ? (item?.entry.id ?? (form?.edit ? form.entry?.id : undefined)) : undefined,
    attachments,
    expenseMap,
    tripTravellers,
    canEdit,
    stayColor: (stay) => stays[(colors.get(stayKey(stay)) || 0) % stays.length],
    openEntry: (request) => change(() => setOpened(request)),
    addEntry: (request) => change(() => setForm(startFrom(request))),
    openNote: ({ day, note: existing }) =>
      change(() => setNote({ day: day || (existing?.due && dayString(existing.due)) || firstDay, note: existing })),
    findPlace: (day) => change(() => setPlaceDay(day || firstDay)),
    refetch,
  };

  const editItem = (as: 'edit' | 'copy') => {
    if (item) change(() => setForm(formFor(item, as === 'edit')));
  };
  const saved = () => {
    finish();
    refetch();
  };
  const shared = { trip, attachments, expenseMap, tripTravellers };

  const content = (
    <div className={classes.area} key={`${area}-${page || ''}-${again}`}>
      {area === 'days' && <DaysView />}
      {area === 'bookings' && <BookingsView />}
      {area === 'map' && (
        <div className={classes.map}>
          <TripMap trip={trip} />
        </div>
      )}
      {area === 'more' && <MoreView page={page} />}
    </div>
  );
  const tabs = (
    <TripTabBar
      area={area}
      wide={wide}
      onAgain={() => {
        days.reset();
        setAgain((count) => count + 1);
      }}
    />
  );
  const strip = days.all.length > 1 && (
    <DayStrip days={days.all} selected={days.day} onSelect={(day) => days.select(day)} />
  );

  const touch = () => {
    touched.current = true;
  };
  const beside = !wide ? null : form ? (
    <OpenPanel key={formNumber} title={formTitle(form)} form onClose={close} onTouched={touch}>
      <EntryFields request={form} {...shared} onSuccess={saved} onCancel={finish} />
    </OpenPanel>
  ) : note ? (
    <OpenPanel
      key={formNumber}
      title={note.note ? t('day_note_edit', 'Edit note') : t('day_note_add', 'Add a note')}
      form
      onClose={close}
      onTouched={touch}
    >
      <NoteForm {...note} onClose={finish} />
    </OpenPanel>
  ) : placeDay ? (
    // What is picked here is saved at once, so there is nothing to lose
    <OpenPanel key={formNumber} title={t('place_add_to_day', 'Find a place to add')} form onClose={close}>
      <PlaceForm day={placeDay} />
    </OpenPanel>
  ) : item ? (
    <OpenPanel key={formNumber} title={ofEntry(item).title} onClose={close}>
      <EntryDetails item={item} onClose={finish} onEdit={() => editItem('edit')} onDuplicate={() => editItem('copy')} />
    </OpenPanel>
  ) : null;
  // The table of the bookings takes the whole width until one is open; a form needs the height
  const withMap = area === 'days' || (area === 'bookings' && !!item && !writing);

  return (
    <TripScreenContext.Provider value={screen}>
      <Header>
        {/* The cover says the name until it is scrolled away */}
        <Text size="md" fw={650} lineClamp={1} className={classes.name} data-shown={scrolled || undefined}>
          {trip.name}
        </Text>
      </Header>
      <div className={classes.screen} data-full-width data-wide={wide || undefined} data-cover-shows={(!wide && !scrolled) || undefined}>
        <TripCover trip={trip} wide={wide} tall={area === 'days'} onOutOfSight={setScrolled} onEdit={edit}>
          {wide && tabs}
        </TripCover>
        <div className={classes.banner}>
          <TripOfflineStatus tripId={trip.id} banner />
        </div>
        {wide ? (
          <>
            {area === 'days' && strip}
            <div
              className={classes.work}
              data-map={area === 'days' || undefined}
              data-alone={(!withMap && !beside) || undefined}
            >
              {content}
              {(withMap || beside) && (
                <div className={classes.aside}>
                  <aside className={classes.panel} aria-label={t('trip_details', 'Details')}>
                    {beside || <SideInfo />}
                  </aside>
                  {withMap && (
                    <aside className={classes.sideMap} aria-label={t('trip_map', 'Map')}>
                      <SideMap day={area === 'days' ? days.day : undefined} />
                    </aside>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            {area === 'days' && strip}
            {content}
            {tabs}
          </>
        )}
      </div>

      {!wide && (
        <>
          <EntrySheet
            item={item}
            onClose={() => setOpened(undefined)}
            onEdit={() => editItem('edit')}
            onDuplicate={() => editItem('copy')}
          />
          <EntryForm request={form} {...shared} onClose={() => setForm(undefined)} onSaved={saved} />
          <NoteSheet request={note} onClose={() => setNote(undefined)} />
          <PlaceSheet day={placeDay} onClose={() => setPlaceDay(undefined)} />
        </>
      )}
    </TripScreenContext.Provider>
  );
};
