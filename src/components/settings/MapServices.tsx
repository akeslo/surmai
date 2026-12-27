import { useTranslation } from 'react-i18next';

import { MapServiceCard } from '@src/components/settings/MapServiceCard.tsx';

/** The services maps can make use of. Each is off until an administrator turns it on. */
export const MapServices = () => {
  const { t } = useTranslation();
  return (
    <>
      <MapServiceCard
        settingKey="place_search"
        defaultUrl="https://nominatim.openstreetmap.org/search"
        title={t('place_search_enable', 'Enable the place search')}
        description={t(
          'place_search_desc',
          'Lets users find a place by name or address, to add it to a day or to show an entry on the map.'
        )}
        privacy={t(
          'place_search_privacy',
          'The search server is sent what users type and roughly where their destination is, from this server rather than their browsers. The default is the public server of OpenStreetMap, for light use only: one search a second for this whole server, no private addresses. See operations.osmfoundation.org/policies/nominatim. Run your own Nominatim to keep searches on your network.'
        )}
        urlLabel={t('place_search_url', 'Nominatim search address')}
        urlDescription={t('place_search_url_desc', 'For example https://nominatim.openstreetmap.org/search')}
      />
    </>
  );
};
