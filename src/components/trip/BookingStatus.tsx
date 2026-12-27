import { Badge, Select } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import type { BookingState } from '@src/types/trips.ts';

/** Whether a booking is pending or confirmed; nothing when nobody has said. */
export const BookingStatusBadge = ({ status }: { status?: BookingState | '' }) => {
  const { t } = useTranslation();
  if (!status) return null;
  return status === 'pending' ? (
    <Badge color="orange" size="sm" variant="light">
      {t('booking_pending', 'Pending')}
    </Badge>
  ) : (
    <Badge color="teal" size="sm" variant="light">
      {t('booking_confirmed', 'Confirmed')}
    </Badge>
  );
};

export const BookingStatusSelect = ({
  value,
  onChange,
}: {
  value: BookingState | '';
  onChange: (status: BookingState | '') => void;
}) => {
  const { t } = useTranslation();
  return (
    <Select
      name="status"
      label={t('booking_status', 'Status')}
      description={t('booking_status_desc', 'Whether the booking is confirmed')}
      placeholder={t('not_set', 'Not set')}
      data={[
        { value: 'pending', label: t('booking_pending', 'Pending') },
        { value: 'confirmed', label: t('booking_confirmed', 'Confirmed') },
      ]}
      value={value || null}
      onChange={(status) => onChange((status || '') as BookingState | '')}
      clearable
    />
  );
};
