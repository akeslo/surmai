import { Checkbox } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { DatePickerInput, DateTimePicker } from '@src/components/util/DateFields.tsx';

import type { DateTimePickerProps } from '@mantine/dates';
import type { BookingEnd } from '@src/lib/untimed.ts';

/**
 * When a booking starts or ends: a day and a time, or only the day once "No
 * set time" is ticked.
 */
export const BookingTimeField = ({
  end,
  untimed,
  onUntimedChange,
  ...picker
}: DateTimePickerProps & {
  end: BookingEnd;
  /** The ends of the booking without a time */
  untimed: BookingEnd[];
  onUntimedChange: (untimed: BookingEnd[]) => void;
}) => {
  const { t } = useTranslation();
  const dayOnly = untimed.includes(end);
  const { valueFormat: _format, timePickerProps: _time, submitButtonProps: _submit, ...common } = picker;
  return (
    <>
      {dayOnly ? (
        // The two fields share these props, though their types say otherwise
        <DatePickerInput {...(common as object)} valueFormat="ll" key={`${end}-day`} />
      ) : (
        <DateTimePicker {...picker} key={`${end}-time`} />
      )}
      <Checkbox
        size="xs"
        mt={6}
        checked={dayOnly}
        onChange={(event) =>
          onUntimedChange(
            event.currentTarget.checked ? [...untimed, end] : untimed.filter((untimedEnd) => untimedEnd !== end)
          )
        }
        label={t('no_set_time', 'No set time')}
        aria-label={typeof picker.label === 'string' ? `${picker.label}: ${t('no_set_time', 'No set time')}` : undefined}
      />
    </>
  );
};
