import { UnstyledButton } from '@mantine/core';
import { IconAlertTriangle, IconChevronRight, IconPlus } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { nightsText, useEntryText } from '@src/components/trip/areas/entryText.ts';
import rows from '@src/components/trip/areas/Rows.module.css';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { nightCount } from '@src/lib/sleepStrip.ts';
import { travellerLink } from '@src/lib/tripLinks.ts';
import { tripNeeds } from '@src/lib/tripNeeds.ts';

import type { TripNeed } from '@src/lib/tripNeeds.ts';
import type { ReactNode } from 'react';

type Need = { title: ReactNode; sub?: ReactNode; onClick?: () => void };

/** Something missing. The whole row is the button on a phone; beside a list it has one. */
export const NeedRow = ({ title, sub, onClick, action }: Need & { action?: ReactNode }) => (
  <li>
    {action ? (
      <div className={rows.need}>
        <span className={rows.tile}>
          <IconAlertTriangle size={22} stroke={1.75} aria-hidden />
        </span>
        <span>
          {title}
          {sub && <small>{sub}</small>}
          {onClick && (
            <UnstyledButton className={rows.fix} onClick={onClick}>
              {action}
            </UnstyledButton>
          )}
        </span>
      </div>
    ) : (
    <UnstyledButton className={rows.need} component={onClick ? 'button' : 'div'} onClick={onClick}>
      <span className={rows.tile}>
          <IconAlertTriangle size={22} stroke={1.75} aria-hidden />
        </span>
      <span>
        {title}
        {sub && <small>{sub}</small>}
      </span>
      {onClick && <IconChevronRight size={20} stroke={1.75} aria-hidden />}
    </UnstyledButton>
    )}
  </li>
);

/** What a trip still misses before it starts; a tap adds it or opens the booking. */
export const StillMissing = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const { trip, timeline, tripTravellers, wide, canEdit, addEntry, openEntry } = useTripScreen();
  const { ofEntry, ofMoment } = useEntryText();
  const { transportations, lodgings, activities, moments, nights, now, lists } = timeline;
  const needs = tripNeeds(
    { trip, transportations, lodgings, activities, listItems: lists.items },
    moments,
    tripTravellers,
    now
  );
  const { covered, needed } = nightCount(nights);
  const add = (request: Parameters<typeof addEntry>[0]) => (canEdit ? () => addEntry(request) : undefined);

  const label = (text: string, adds = false) =>
    wide ? (
      <>
        {adds && <IconPlus size={18} aria-hidden />}
        {text}
      </>
    ) : undefined;
  const open = label(t('trip_open_it', 'Open it'));

  const row = (need: TripNeed) => {
    switch (need.kind) {
      case 'nights_without_lodging': {
        const from = need.from.format('YYYY-MM-DD');
        const dates = nightsText(from, need.to.format('YYYY-MM-DD'), (first, last) =>
          t('trip_from_to', '{{from}} to {{to}}', { from: first, to: last })
        );
        return (
          <NeedRow
            key={from}
            title={
              wide
                ? t('trip_no_place_for', 'No place to sleep, {{dates}}', { dates })
                : t('trip_add_stay_for', 'Add a place to stay, {{dates}}', { dates })
            }
            action={label(t('trip_add_stay', 'Add a place to stay'), true)}
            sub={t('trip_nights_without', '{{count}} nights without a place', { count: need.nights })}
            onClick={add({ kind: 'lodging', from, to: need.to.add(1, 'day').format('YYYY-MM-DD') })}
          />
        );
      }
      case 'no_transportation':
        return (
          <NeedRow
            key={need.kind}
            title={wide ? t('todo_no_transportation', 'No travel booked yet') : t('trip_add_travel', 'Add a flight or a ride')}
            sub={wide ? undefined : t('todo_no_transportation', 'No travel booked yet')}
            action={label(t('trip_add_travel', 'Add a flight or a ride'), true)}
            onClick={add({ kind: 'transportation', type: 'flight', from: dayjs(trip.startDate).format('YYYY-MM-DD') })}
          />
        );
      case 'no_ride_time': {
        const ride = { kind: 'transportation', entry: need.transportation } as const;
        return (
          <NeedRow
            key={`time-${need.transportation.id}`}
            title={t('trip_need_time', 'Set a pickup time')}
            action={open}
            sub={[ofEntry(ride).title, dayjs(need.transportation.departureTime).format('ddd, MMM D')].join(', ')}
            onClick={() => openEntry({ kind: 'transportation', id: need.transportation.id })}
          />
        );
      }
      case 'missing_confirmation': {
        const flight = { kind: 'transportation', entry: need.transportation } as const;
        return (
          <NeedRow
            key={`code-${need.transportation.id}`}
            title={t('trip_need_code', 'Add the confirmation code')}
            action={open}
            sub={[ofEntry(flight).title, dayjs(need.transportation.departureTime).format('ddd, MMM D')].join(', ')}
            onClick={() => openEntry({ kind: 'transportation', id: need.transportation.id })}
          />
        );
      }
      case 'pending': {
        const { entry, day } = need.moment;
        return (
          <NeedRow
            key={need.moment.id}
            title={t('trip_need_confirm', 'Confirm: {{name}}', { name: ofMoment(need.moment).title })}
            action={open}
            sub={dayjs(day).format('ddd, MMM D')}
            onClick={() => openEntry({ kind: entry.kind, id: entry.entry.id })}
          />
        );
      }
      case 'many_pending':
        return (
          <NeedRow
            key={need.kind}
            title={t('trip_need_confirm_many', '{{count}} bookings are pending', { count: need.count })}
            sub={t('trip_need_confirm_many_hint', 'See them in Bookings')}
            onClick={() => navigate({ hash: 'bookings' })}
          />
        );
      default:
        return (
          <NeedRow
            key={`${need.kind}-${need.traveller.id}`}
            title={t('todo_passport_expired', "{{name}}'s passport expires {{date}}", {
              name: need.traveller.legalName,
              date: need.expiry.format('ll'),
            })}
            onClick={() => navigate(travellerLink(need.traveller, user?.email))}
          />
        );
    }
  };

  return (
    <section className={rows.sheet}>
      <h3 className={rows.heading}>
        {needs.length > 0 ? t('trip_still_missing', 'Still missing') : t('trip_nothing_missing', 'Nothing is missing')}
        {needed > 0 && (
          <small>
            {t('trip_nights_have_place', '{{covered}} of {{nights}} nights have a place', { covered, nights: needed })}
          </small>
        )}
      </h3>
      <ul className={rows.list}>{needs.map(row)}</ul>
    </section>
  );
};
