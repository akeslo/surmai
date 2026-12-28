import { Anchor, Button, Drawer, Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconCopyPlus, IconDirections, IconExternalLink, IconPencil, IconTrash } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import { CodeCopy } from '@src/components/trip/areas/CodeCopy.tsx';
import { entryCode, entryNotes, isWaiting, journeyEnds, placeOf, useEntryText } from '@src/components/trip/areas/entryText.ts';
import classes from '@src/components/trip/areas/Sheet.module.css';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { Attachments } from '@src/components/trip/attachments/Attachments.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { FlightStatusLine } from '@src/components/trip/transportation/FlightStatusLine.tsx';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import {
  deleteActivity,
  deleteActivityAttachments,
  deleteLodging,
  deleteLodgingAttachments,
  deleteTransportation,
  deleteTransportationAttachment,
} from '@src/lib/api';
import { showDeleteNotification, showErrorNotification } from '@src/lib/notifications.tsx';
import { getDirectionsLink, getWayTo } from '@src/lib/places.ts';
import { countNights, formatSpan } from '@src/lib/time.ts';
import { webLink } from '@src/lib/tripLists.ts';

import type { DayEntry } from '@src/lib/dayOrder.ts';
import type { CSSProperties, ReactNode } from 'react';

const Field = ({ label, children }: { label: string; children?: ReactNode }) =>
  children ? (
    <div className={classes.field}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  ) : null;

const removeEntry = ({ kind, entry }: DayEntry, tripId: string) =>
  kind === 'transportation'
    ? deleteTransportation(entry.id, tripId)
    : kind === 'lodging'
      ? deleteLodging(entry.id, tripId)
      : deleteActivity(entry.id, tripId);

const removeFile = ({ kind, entry }: DayEntry, attachmentId: string): Promise<unknown> =>
  kind === 'transportation'
    ? deleteTransportationAttachment(entry.id, attachmentId)
    : kind === 'lodging'
      ? deleteLodgingAttachments(entry.id, attachmentId)
      : deleteActivityAttachments(entry.id, attachmentId);

/** Everything saved about a booking, with its actions; in a sheet on a phone, else in the panel. */
export const EntryDetails = ({
  item,
  onEdit,
  onDuplicate,
  onClose,
}: {
  item: DayEntry;
  onEdit: () => void;
  onDuplicate: () => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { trip, attachments, expenseMap, tripTravellers, canEdit, refetch } = useTripScreen();
  const { ofEntry } = useEntryText();
  const { kind, entry } = item;
  const text = ofEntry(item);
  const code = entryCode(item);
  const expense = entry.expenseId ? expenseMap.get(entry.expenseId) : undefined;
  const files = attachments.filter(({ id }) => entry.attachmentReferences?.includes(id));
  const ride = kind === 'transportation' ? entry : undefined;
  const ends = journeyEnds(item);
  const metadata = entry.metadata || {};
  const link = webLink(entry.link);

  const [start, end] =
    kind === 'transportation' ? [entry.departureTime, entry.arrivalTime] : [entry.startDate, entry.endDate];
  const span = formatSpan(start, end, user, entry.untimed);

  const firstMoment = {
    transportation: ride?.type === 'rental_car' ? 'pick_up' : ride?.type === 'parking' ? 'park' : 'depart',
    lodging: 'check_in',
    activity: 'activity',
  } as const;
  const place = placeOf({ kind: firstMoment[kind], entry: item });
  // A drive goes from one place to the other
  const drive =
    ride?.type === 'car' || ride?.type === 'bike'
      ? getDirectionsLink(
          user,
          metadata.originAddress || ride.origin,
          metadata.destinationAddress || ride.destination,
          ride.type
        )
      : undefined;
  const way = drive || (place && getWayTo(user, place));

  const where = ride
    ? ride.type === 'parking'
      ? ride.origin
      : [ends?.from, ends?.to]
          .map((side, index) => side?.name || (index ? ride.destination : ride.origin))
          .filter((name, index, names) => name && names.indexOf(name) === index)
          .join(' → ')
    : kind !== 'transportation'
      ? entry.address
      : undefined;
  const addresses = [metadata.originAddress, metadata.destinationAddress].filter(Boolean).join(' → ');

  const confirmDelete = () =>
    openConfirmModal({
      title: t('trip_delete_booking', 'Delete this booking'),
      confirmProps: { color: 'red' },
      children: (
        <Text size="sm">
          {text.title}. {t('deletion_confirmation', 'This action cannot be undone.')}
        </Text>
      ),
      labels: { confirm: t('delete', 'Delete'), cancel: t('cancel', 'Cancel') },
      onConfirm: () =>
        removeEntry(item, trip.id).then(
          () => {
            onClose();
            showDeleteNotification({
              title: t('trip_bookings', 'Bookings'),
              message: t('trip_booking_deleted', '{{name}} has been deleted', { name: text.title }),
            });
            refetch();
          },
          (error) =>
            showErrorNotification({
              error,
              title: t('trip_bookings', 'Bookings'),
              message: t('trip_booking_not_deleted', '{{name}} could not be deleted', { name: text.title }),
            })
        ),
    });

  return (
    <>
      <dl className={`${classes.fields} surmai-numbers`}>
        <Field label={t('trip_when', 'When')}>
          {span.when && (
            <>
              {span.when}
              <br />
              {span.whenMeta || t('trip_no_time', 'No time saved')}
              {kind === 'lodging' &&
                `, ${t('trip_nights', '{{count}} nights', { count: countNights(entry.startDate, entry.endDate) })}`}
            </>
          )}
        </Field>
        <Field label={t('trip_where', 'Where')}>{where}</Field>
        <Field label={t('address', 'Address')}>{addresses}</Field>
        {ride?.type === 'flight' && <FlightStatusLine transportation={ride} />}
        <Field label={t('flight_number', 'Flight Number')}>{metadata.flightNumber}</Field>
        <Field label={t('transportation_provider', 'Provider')}>
          {metadata.rentalCompany || metadata.provider?.name || metadata.provider}
        </Field>
        <Field label={t('seats', 'Seats')}>{metadata.seats}</Field>
        <Field label={t('parking_spot_number', 'Spot Number')}>{metadata.spotNumber}</Field>
        <Field label={t('restaurant_party_size', 'Table for')}>{metadata.partySize}</Field>
        <Field label={t('transportation_distance', 'Distance')}>{metadata.distance}</Field>
        <Field label={t('transportation_elevation_gain', 'Elevation Gain')}>{metadata.elevationGain}</Field>
        {code && (
          <div className={classes.field}>
            <dt aria-hidden>{t('trip_code', 'Code')}</dt>
            <dd>
              <CodeCopy code={code} label="" className={classes.code} />
            </dd>
          </div>
        )}
        <Field label={t('booking_status', 'Status')}>
          {isWaiting(item)
            ? kind === 'activity' && metadata.isDraft
              ? t('activity_draft', 'Draft')
              : t('booking_pending', 'Pending')
            : entry.status === 'confirmed' && t('booking_confirmed', 'Confirmed')}
        </Field>
        <Field label={t('cost', 'Cost')}>{expense?.cost?.value ? formatCost(expense.cost) : undefined}</Field>
        <Field label={t('trip_travellers', 'Travelers')}>
          {tripTravellers.some(({ id }) => entry.travellers?.includes(id)) && (
            <TravellerBadges travellerIds={entry.travellers} tripTravellers={tripTravellers} />
          )}
        </Field>
        <Field label={t('trip_files', 'Files')}>
          {files.length > 0 && (
            <Attachments attachments={files} onDelete={(id) => removeFile(item, id).then(() => refetch())} />
          )}
        </Field>
        <Field label={t('notes', 'Notes')}>{entryNotes(item)}</Field>
        <Field label={t('link', 'Link')}>
          {link && (
            <Anchor href={link.href} target="_blank" rel="noopener noreferrer" inherit>
              {link.hostname.replace(/^www\./, '')} <IconExternalLink size={16} aria-hidden />
            </Anchor>
          )}
        </Field>
      </dl>
      <NotSyncedBadge tripId={trip.id} recordId={entry.id} />

      <div className={classes.actions}>
        {way && (
          <a className={classes.main} href={way} target="_blank" rel="noopener noreferrer">
            <IconDirections size={24} stroke={1.75} aria-hidden />
            {t('directions', 'Directions')}
          </a>
        )}
        {canEdit && (
          <Button variant="default" className={classes.other} onClick={onEdit} leftSection={<IconPencil size={22} />}>
            {t('edit', 'Edit')}
          </Button>
        )}
      </div>
      {canEdit && (
        <div className={classes.quiet}>
          <button type="button" onClick={onDuplicate}>
            <IconCopyPlus size={20} aria-hidden /> {t('duplicate', 'Duplicate')}
          </button>
          <button type="button" data-danger onClick={confirmDelete}>
            <IconTrash size={20} aria-hidden /> {t('trip_delete_booking', 'Delete this booking')}
          </button>
        </div>
      )}
    </>
  );
};

/** All there is to know about a booking, from the bottom of the screen; its form and deleting it are in here. */
export const EntrySheet = ({
  item,
  colors,
  onClose,
  ...actions
}: {
  item?: DayEntry;
  colors: CSSProperties;
  onClose: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
}) => {
  const { t } = useTranslation();
  const { ofEntry } = useEntryText();
  return (
    <Drawer
      opened={!!item}
      onClose={onClose}
      position="bottom"
      title={item && ofEntry(item).title}
      closeButtonProps={{ 'aria-label': t('close', 'Close'), size: 44, iconSize: 24 }}
      style={colors}
      classNames={{ content: classes.content, header: classes.header, title: classes.title, body: classes.body }}
    >
      {item && <EntryDetails item={item} onClose={onClose} {...actions} />}
    </Drawer>
  );
};
