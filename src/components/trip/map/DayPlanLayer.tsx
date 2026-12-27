import { divIcon } from 'leaflet';
import { Fragment } from 'react';
import { Marker, Polyline, Popup } from 'react-leaflet';

import classes from '@src/components/trip/map/DayPlan.module.css';
import { ENTRY_COLORS } from '@src/components/trip/map/tripMarkerIcons.ts';

import type { DayPlan } from '@src/components/trip/map/useDayPlan.ts';

const numberPin = (number: number) =>
  divIcon({ html: String(number), className: classes.pin, iconSize: [28, 28], iconAnchor: [14, 14] });

/** The chosen day's stops, numbered as in the list below the map, and the way between them. */
export const DayPlanLayer = ({ plan }: { plan: DayPlan }) => {
  const parts = plan.chosen?.parts || [];
  const firstNumber = (part: number) => parts.slice(0, part).reduce((sum, stops) => sum + stops.length, 1);
  return (
    <>
      {parts.map((stops, part) => (
        <Fragment key={stops[0].key}>
          {plan.asked && plan.routes[part]?.data && (
            <Polyline
              positions={plan.routes[part].data.line}
              pathOptions={{ color: ENTRY_COLORS.transportation, weight: 5, opacity: 0.8 }}
            />
          )}
          {stops.map((stop, index) => (
            <Marker
              key={stop.key}
              position={stop.position}
              icon={numberPin(firstNumber(part) + index)}
              title={stop.name}
              alt={`${firstNumber(part) + index}: ${stop.name}`}
            >
              <Popup>{stop.name}</Popup>
            </Marker>
          ))}
        </Fragment>
      ))}
    </>
  );
};
