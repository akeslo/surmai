import { Loader, Menu, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  IconBed,
  IconBedFlat,
  IconHome,
  IconMap2,
  IconMapPinPlus,
  IconNote,
  IconPlus,
  IconTent,
  IconTicket,
  IconToolsKitchen2,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import { ActivityExplorerModal } from '@src/components/trip/activities/ActivityExplorerModal.tsx';
import classes from '@src/components/trip/areas/BookingsView.module.css';
import { Section } from '@src/components/trip/areas/DaysView.tsx';
import { entryCode, entryIcon, isWaiting, nightsText, useEntryText } from '@src/components/trip/areas/entryText.ts';
import { WaitingLabel } from '@src/components/trip/areas/MomentRow.tsx';
import rows from '@src/components/trip/areas/Rows.module.css';
import { NeedRow } from '@src/components/trip/areas/StillMissing.tsx';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { transportationAddTypes } from '@src/components/trip/transportation/addTypes.ts';
import { useAddFromLink } from '@src/lib/hooks/useAddFromLink.ts';
import { nightCount, sleepRuns } from '@src/lib/sleepStrip.ts';
import { formatTime } from '@src/lib/time.ts';
import { isUntimed } from '@src/lib/untimed.ts';

import type { DayEntry } from '@src/lib/dayOrder.ts';

/** One booking, with the days it spans. */
const BookingRow = ({ item }: { item: DayEntry }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { openEntry, openId, stayColor, trip, wide } = useTripScreen();
  const { ofEntry } = useEntryText();
  const { kind, entry } = item;
  const Icon = entryIcon(item);
  const code = entryCode(item);

  const [start, end] =
    kind === 'transportation' ? [entry.departureTime, entry.arrivalTime] : [entry.startDate, entry.endDate];
  const from = isUntimed(entry, 'start') ? undefined : formatTime(start, user);
  const to = end && !isUntimed(entry, 'end') ? formatTime(end, user) : undefined;
  const sameDay = !end || dayjs(start).isSame(end, 'day');
  const day = (date: string) => dayjs(date).format('ddd, MMM D');
  // A line may end between a day and a time, not within one
  const whole = (text?: string | false) => text && text.replace(/ /g, '\u00a0');
  const first = [whole(day(start)), whole(from)].filter(Boolean).join(', ');
  const last = [whole(!sameDay && !!end && day(end)), whole(to)].filter(Boolean).join(', ');
  const when = last && last !== whole(from) ? t('trip_from_to', '{{from}} to {{to}}', { from: first, to: last }) : first;

  const { title, subtitle } = ofEntry(item);

  return (
    <li id={`trip-entry-${entry.id}`}>
      <UnstyledButton
        className={rows.booking}
        data-table={wide || undefined}
        aria-current={openId === entry.id || undefined}
        onClick={() => openEntry({ kind, id: entry.id })}>
        {kind === 'lodging' ? (
          <span className={rows.swatch} style={{ background: stayColor(entry) }} aria-hidden />
        ) : (
          <Icon size={24} stroke={1.75} aria-hidden />
        )}
        <span className={rows.main}>
          <b>{title}</b>
          <span className={`${rows.sub} surmai-numbers`}>{wide ? subtitle : when}</span>
          {code && !wide && (
            <span className={rows.code}>
              {t('trip_code', 'Code')} <b>{code}</b>
            </span>
          )}
          <NotSyncedBadge tripId={trip.id} recordId={entry.id} />
        </span>
        {wide && <span className={`${rows.when} surmai-numbers`}>{when}</span>}
        {wide && <span className={rows.when}>{code && <b>{code}</b>}</span>}
        <span>{isWaiting(item) && <WaitingLabel />}</span>
      </UnstyledButton>
    </li>
  );
};

const AddMenu = ({ onExplore }: { onExplore?: () => void }) => {
  const { t } = useTranslation();
  const { addEntry, findPlace, openNote } = useTripScreen();
  const { placeSearchEnabled, offline } = useSurmaiContext();
  const stays = [
    { type: 'hotel', label: t('lodging_hotel', 'Hotel'), Icon: IconBed },
    { type: 'vacation_rental', label: t('lodging_vacation_rental', 'Rental'), Icon: IconBedFlat },
    { type: 'home', label: t('lodging_home', 'Home'), Icon: IconHome },
    { type: 'camp_site', label: t('lodging_camp_site', 'Camp Site'), Icon: IconTent },
  ];
  return (
    <Menu position="bottom-end" width={240} withinPortal>
      <Menu.Target>
        <UnstyledButton className={classes.add} data-testid="add-booking-button">
          <IconPlus size={22} aria-hidden /> {t('add', 'Add')}
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown className={classes.menu}>
        <Menu.Label>{t('transportation_section_name', 'Transportation')}</Menu.Label>
        {transportationAddTypes(t).map(({ type, label, icon }) => (
          <Menu.Item key={type} leftSection={icon} onClick={() => addEntry({ kind: 'transportation', type })}>
            {label}
          </Menu.Item>
        ))}
        <Menu.Label>{t('trip_places_to_sleep', 'Places to sleep')}</Menu.Label>
        {stays.map(({ type, label, Icon }) => (
          <Menu.Item key={type} leftSection={<Icon size={16} />} onClick={() => addEntry({ kind: 'lodging', type })}>
            {label}
          </Menu.Item>
        ))}
        <Menu.Label>{t('trip_things_to_do', 'Things to do')}</Menu.Label>
        <Menu.Item leftSection={<IconTicket size={16} />} onClick={() => addEntry({ kind: 'activity' })}>
          {t('activity_label', 'Activity')}
        </Menu.Item>
        <Menu.Item
          leftSection={<IconToolsKitchen2 size={16} />}
          onClick={() => addEntry({ kind: 'activity', type: 'restaurant' })}
        >
          {t('restaurant_label', 'Restaurant')}
        </Menu.Item>
        {placeSearchEnabled && !offline && (
          <Menu.Item leftSection={<IconMapPinPlus size={16} />} onClick={() => findPlace()}>
            {t('place_add_to_day', 'Find a place to add')}
          </Menu.Item>
        )}
        {onExplore && (
          <Menu.Item leftSection={<IconMap2 size={16} />} onClick={onExplore}>
            {t('activity_explore', 'Explore things to do')}
          </Menu.Item>
        )}
        <Menu.Divider />
        <Menu.Item leftSection={<IconNote size={16} />} onClick={() => openNote({})}>
          {t('trip_note_for_day', 'Note for a day')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
};

/** Every booking of the trip by kind, the nights without a place, and one button to add anything. */
export const BookingsView = () => {
  const { t } = useTranslation();
  const { trip, timeline, wide, canEdit, addEntry, openEntry, refetch } = useTripScreen();
  const { placesExplorerEnabled, offline } = useSurmaiContext();
  const [explorerOpened, explorer] = useDisclosure(false);
  const { transportations = [], lodgings = [], activities = [], moments, loaded, nights, today } = timeline;

  // Links from the home page open a form, already filled in
  useAddFromLink('transportation', loaded, canEdit, ({ type, from, to }) =>
    addEntry({ kind: 'transportation', type, from, to })
  );
  useAddFromLink('lodging', loaded, canEdit, ({ type, from, to }) => addEntry({ kind: 'lodging', type, from, to }));
  useAddFromLink('activity', loaded, canEdit, ({ type, from }) => addEntry({ kind: 'activity', type, from }));

  // As they stand in the days, where one without a time is beside its flight and not at midnight
  const place = (item: DayEntry) => moments.findIndex(({ entry }) => entry.entry.id === item.entry.id);
  const inOrder = (items: DayEntry[]) => [...items].sort((a, b) => place(a) - place(b));
  const rides: DayEntry[] = inOrder(transportations.map((entry) => ({ kind: 'transportation', entry })));
  const stays: DayEntry[] = inOrder(lodgings.map((entry) => ({ kind: 'lodging', entry })));
  const plans: DayEntry[] = inOrder(activities.map((entry) => ({ kind: 'activity', entry })));
  const all = [...rides, ...stays, ...plans];

  // A link from the map or the home page opens its booking
  const [params, setParams] = useSearchParams();
  const wanted = params.get('entry');
  useEffect(() => {
    if (!loaded || !wanted) return;
    const found = all.find(({ entry }) => entry.id === wanted);
    if (found) {
      document.getElementById(`trip-entry-${wanted}`)?.scrollIntoView({ block: 'center' });
      openEntry({ kind: found.kind, id: wanted });
    }
    // Once, so that a reload or going back does not open it again
    setParams(
      (current) => {
        current.delete('entry');
        current.delete('section');
        return current;
      },
      { replace: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, wanted]);

  if (!loaded) return <Loader type="dots" size="sm" m="md" aria-label={t('loading', 'Loading')} />;

  const waiting = all.filter(isWaiting).length;
  const { covered, needed } = nightCount(nights);
  // With room for it, what is missing stands beside the list
  const gaps = wide ? [] : sleepRuns(nights).filter((run) => run.kind === 'gap' && run.to >= today);
  const canExplore = placesExplorerEnabled && canEdit && !offline;

  return (
    <>
      <header className={classes.head}>
        <div>
          <h2>{t('trip_bookings', 'Bookings')}</h2>
          <p>
            {all.length === 0
              ? t('trip_no_bookings', 'Nothing booked yet')
              : [
                  t('trip_in_all', '{{number}} in all', { number: all.length }),
                  waiting > 0 && t('trip_number_pending', '{{number}} pending', { number: waiting }),
                ]
                  .filter(Boolean)
                  .join(', ')}
          </p>
        </div>
        {canEdit && <AddMenu onExplore={canExplore ? explorer.open : undefined} />}
      </header>
      {canExplore && (
        <ActivityExplorerModal trip={trip} opened={explorerOpened} onClose={explorer.close} onSuccess={refetch} />
      )}

      {rides.length > 0 && (
        <Section title={t('trip_rides', 'Flights, cars, parking')}>
          {rides.map((item) => (
            <BookingRow key={item.entry.id} item={item} />
          ))}
        </Section>
      )}
      {(stays.length > 0 || gaps.length > 0) && (
        <Section
          title={t('trip_places_to_sleep', 'Places to sleep')}
          sub={
            needed > 0
              ? t('trip_nights_have_place', '{{covered}} of {{nights}} nights have a place', {
                  covered,
                  nights: needed,
                })
              : undefined
          }
        >
          {stays.map((item) => (
            <BookingRow key={item.entry.id} item={item} />
          ))}
          {gaps.map((run) => {
            const from = run.from < today ? today : run.from;
            const count = dayjs(run.to).diff(dayjs(from), 'day') + 1;
            return (
              <NeedRow
                key={run.from}
                title={t('trip_nothing_for', 'Nothing for {{dates}}', {
                  dates: nightsText(from, run.to, (first, last) =>
                    t('trip_from_to', '{{from}} to {{to}}', { from: first, to: last })
                  ),
                })}
                sub={t('trip_nights_without', '{{count}} nights without a place', { count })}
                onClick={
                  canEdit
                    ? () => addEntry({ kind: 'lodging', from, to: dayjs(run.to).add(1, 'day').format('YYYY-MM-DD') })
                    : undefined
                }
              />
            );
          })}
        </Section>
      )}
      {plans.length > 0 && (
        <Section title={t('trip_things_to_do', 'Things to do')}>
          {plans.map((item) => (
            <BookingRow key={item.entry.id} item={item} />
          ))}
        </Section>
      )}
    </>
  );
};
