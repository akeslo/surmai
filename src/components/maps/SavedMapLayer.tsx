import { useComputedColorScheme } from '@mantine/core';
import L from 'leaflet';
import { PMTiles } from 'pmtiles';
import { useEffect } from 'react';
import { useMap } from 'react-leaflet';

import type { SavedMap } from '@src/lib/offline/savedMap.ts';
import type { Source } from 'pmtiles';

/** Reads the map out of the file on this device, as it would be read from a server. */
const sourceOf = (file: Blob, name: string): Source => ({
  getKey: () => name,
  getBytes: async (offset, length) => ({ data: await file.slice(offset, offset + length).arrayBuffer() }),
});

/** The streets and names of the map saved on this device, drawn here, light or dark as the app is. */
const SavedMapLayer = ({ map: saved, tripId }: { map: SavedMap; tripId: string }) => {
  const map = useMap();
  const scheme = useComputedColorScheme('light');

  useEffect(() => {
    let layer: L.Layer | undefined;
    let active = true;
    // It looks for Leaflet in the window rather than importing it
    (window as unknown as { L: typeof L }).L = L;
    import('protomaps-leaflet')
      .then(({ leafletLayer }) => {
        if (!active) return;
        layer = leafletLayer({
          url: new PMTiles(sourceOf(saved.file, `${tripId}-${saved.savedAt}`)),
          flavor: scheme === 'dark' ? 'dark' : 'light',
          lang: navigator.language.split('-')[0],
          maxDataZoom: saved.maxZoom,
          maxZoom: 19,
          attribution:
            '<a href="https://protomaps.com" target="_blank" rel="noopener noreferrer">Protomaps</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
        }) as unknown as L.Layer;
        layer.addTo(map);
      })
      .catch((error) => console.log('Could not draw the saved map', error));
    return () => {
      active = false;
      layer?.remove();
    };
  }, [map, saved, scheme, tripId]);

  return null;
};

export default SavedMapLayer;
