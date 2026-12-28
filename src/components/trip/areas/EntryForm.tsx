import { Modal } from '@mantine/core';

import { GenericActivityForm } from '@src/components/trip/activities/GenericActivityForm.tsx';
import { useEntryFormTitle } from '@src/components/trip/areas/entryForms.ts';
import { GenericLodgingForm } from '@src/components/trip/lodging/GenericLodgingForm.tsx';
import { BikeForm } from '@src/components/trip/transportation/BikeForm.tsx';
import { CarRentalForm } from '@src/components/trip/transportation/CarRentalForm.tsx';
import { FlightForm } from '@src/components/trip/transportation/FlightForm.tsx';
import { GenericTransportationModeForm } from '@src/components/trip/transportation/GenericTransportationModeForm.tsx';
import { ParkingForm } from '@src/components/trip/transportation/ParkingForm.tsx';

import type { EntryFormRequest } from '@src/components/trip/areas/entryForms.ts';
import type { Attachment, Expense, TravellerProfile, Trip } from '@src/types/trips.ts';

/** The right form for a booking. */
export const EntryFields = ({
  request,
  attachments,
  ...props
}: {
  request: EntryFormRequest;
  attachments: Attachment[];
  trip: Trip;
  expenseMap: Map<string, Expense>;
  tripTravellers: TravellerProfile[];
  onSuccess: () => void;
  onCancel: () => void;
}) => {
  const files = request.edit
    ? attachments.filter(({ id }) => request.entry?.attachmentReferences?.includes(id))
    : undefined;
  const shared = { ...props, exitingAttachments: files };
  if (request.kind === 'lodging') return <GenericLodgingForm {...shared} type={request.type} lodging={request.entry} />;
  if (request.kind === 'activity') return <GenericActivityForm {...shared} activity={request.entry} />;
  switch (request.type) {
    case 'flight':
      return <FlightForm {...shared} transportation={request.entry} />;
    case 'rental_car':
      return <CarRentalForm {...shared} carRental={request.entry} />;
    case 'parking':
      return <ParkingForm {...shared} parking={request.entry} />;
    case 'bike':
      return <BikeForm {...shared} transportationType="bike" transportation={request.entry} />;
    default:
      return (
        <GenericTransportationModeForm {...shared} transportationType={request.type} transportation={request.entry} />
      );
  }
};

/** The form for any booking, the same ones the wide layout has. */
export const EntryForm = ({
  request,
  onClose,
  onSaved,
  ...props
}: {
  request?: EntryFormRequest;
  onClose: () => void;
  onSaved: () => void;
  attachments: Attachment[];
  trip: Trip;
  expenseMap: Map<string, Expense>;
  tripTravellers: TravellerProfile[];
}) => {
  const title = useEntryFormTitle();
  return (
    <Modal opened={!!request} fullScreen size="xl" title={request && title(request)} onClose={onClose}>
      {request && <EntryFields request={request} {...props} onSuccess={onSaved} onCancel={onClose} />}
    </Modal>
  );
};
