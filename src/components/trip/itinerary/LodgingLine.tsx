import { IconHome } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { BookingStatusBadge } from '@src/components/trip/BookingStatus.tsx';
import { ItineraryRow, MapsLink, MetaLine } from '@src/components/trip/itinerary/ItineraryRow.tsx';
import { typeIcons } from '@src/components/trip/lodging/typeIcons.ts';
import { TravellerBadges } from '@src/components/trip/TravellerBadges.tsx';
import { countNights } from '@src/lib/time.ts';
import { bookingTime } from '@src/lib/untimed.ts';

import type { Lodging, TravellerProfile } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export const LodgingLine = ({
  lodging,
  day,
  tripTravellers = [],
}: {
  lodging: Lodging;
  day: Dayjs;
  tripTravellers?: TravellerProfile[];
}) => {
  // @ts-expect-error Icon type
  const TypeIcon = typeIcons[lodging.type] || IconHome;
  const { t } = useTranslation();
  const { user } = useCurrentUser();

  const checkIn = dayjs(lodging.startDate).startOf('day').isSame(day);
  const checkOut = dayjs(lodging.endDate).endOf('day').isSame(day.endOf('day'));
  const night = day.startOf('day').diff(dayjs(lodging.startDate).startOf('day'), 'day') + 1;
  const nights = countNights(lodging.startDate, lodging.endDate);

  return (
    <ItineraryRow
      time={
        checkIn
          ? bookingTime(lodging, 'start', user)
          : checkOut
            ? bookingTime(lodging, 'end', user)
            : t('itinerary_night', 'Night')
      }
      icon={<TypeIcon size={15} stroke={1.6} />}
      tone="grape"
      badge={checkIn && <BookingStatusBadge status={lodging.status} />}
      title={
        checkIn
          ? t('check_in_at', 'Check-In at {{ name }}', { name: lodging.name })
          : checkOut
            ? t('check_out_from', 'Check-Out from {{name }}', { name: lodging.name })
            : t('stay_at', 'Stay at {{ name }}', { name: lodging.name })
      }
      meta={
        <MetaLine
          parts={[
            lodging.address && <MapsLink address={lodging.address} />,
            !checkIn &&
              !checkOut &&
              nights > 0 &&
              t('itinerary_night_of', 'Night {{night}} of {{nights}}', { night, nights }),
            checkIn && lodging.confirmationCode,
          ]}
        />
      }
      details={<TravellerBadges travellerIds={lodging.travellers} tripTravellers={tripTravellers} />}
    />
  );
};
