import { useTranslation } from 'react-i18next';

import type { Activity, Lodging, Transportation } from '@src/types/trips.ts';

/** What to put in a form: a booking to change, or what a new one starts from. */
export type EntryFormRequest = { edit: boolean } & (
  | { kind: 'transportation'; type: string; entry?: Transportation }
  | { kind: 'lodging'; type: string; entry?: Lodging }
  | { kind: 'activity'; type: string; entry?: Activity }
);

/** What the form for a booking is called. */
export const useEntryFormTitle = () => {
  const { t } = useTranslation();
  return (request: EntryFormRequest): string => {
    if (request.kind === 'lodging') {
      return request.edit
        ? t(`lodging_edit_${request.type}`, 'Edit Lodging')
        : t(`lodging_add_${request.type}`, 'Add Lodging');
    }
    if (request.kind === 'activity') {
      if (request.type === 'restaurant') {
        return request.edit ? t('restaurant_edit', 'Edit Restaurant') : t('restaurant_add_new', 'Add Restaurant');
      }
      return request.edit ? t('activity_edit', 'Edit Activity') : t('activity_add_new', 'Add Activity');
    }
    switch (request.type) {
      case 'flight':
        return request.edit
          ? t('transportation_edit_flight', 'Edit Flight')
          : t('transportation_add_new_flight', 'Add new flight');
      case 'rental_car':
        return request.edit
          ? t('transportation_edit_rental_car', 'Edit Rental Car')
          : t('transportation_add_rental_car', 'Add Rental Car');
      case 'parking':
        return request.edit
          ? t('transportation_edit_parking', 'Edit Parking')
          : t('transportation_add_parking', 'Add Parking');
      case 'bike':
        return request.edit
          ? t('transportation_edit_bike', 'Edit Transportation')
          : t('transportation_add_bike', 'Add bike ride');
      default:
        return request.edit
          ? t(`transportation_edit_${request.type}`, 'Edit Transportation')
          : `${t('transportation_add_new', 'Add new')} ${t(request.type, '{{ type }}', { type: request.type })}`;
    }
  };
};

