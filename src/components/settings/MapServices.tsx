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
      <MapServiceCard
        settingKey="day_routes"
        defaultUrl="https://routing.openstreetmap.de/routed-{mode}/route/v1/driving"
        title={t('day_routes_enable', 'Enable routes between the stops of a day')}
        description={t(
          'day_routes_desc',
          'Lets users see the way and the travel time from each stop of a day to the next, by car, on foot or by bike.'
        )}
        privacy={t(
          'day_routes_privacy',
          'When a user asks for a route, the route server is sent the coordinates of that day’s stops, from this server rather than their browsers, without names or dates. The default is the public server of FOSSGIS, for light use only: one request a second for this whole server. See routing.openstreetmap.de/about.html. Run your own OSRM to keep routes on your network.'
        )}
        urlLabel={t('day_routes_url', 'OSRM route address')}
        urlDescription={t('day_routes_url_desc', '{mode} is replaced by car, foot or bike')}
      />
      <MapServiceCard
        settingKey="offline_maps"
        defaultUrl="https://build.protomaps.com/{latest}.pmtiles"
        title={t('offline_maps_enable', 'Enable maps without a connection')}
        description={t(
          'offline_maps_desc',
          'Lets users keep a map of a trip’s area on their device, of at most 60 MB for each trip. This server keeps a copy, which is left out of backups.'
        )}
        privacy={t(
          'offline_maps_privacy',
          'When a user asks for a map, this server loads the area around the places of that trip from the map archive, without names or dates. The default is the daily build of Protomaps, made from OpenStreetMap. An archive of your own keeps this on your network.'
        )}
        urlLabel={t('offline_maps_url', 'PMTiles archive')}
        urlDescription={t('offline_maps_url_desc', '{latest} is replaced by the day of the newest daily build')}
      />
    </>
  );
};
