import { useElementSize, useMergedRef } from '@mantine/hooks';
import dayjs from 'dayjs';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/areas/DayStrip.module.css';
import { entryIcon } from '@src/components/trip/areas/entryText.ts';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { sleepRuns, townOf } from '@src/lib/sleepStrip.ts';

import type { KeyboardEvent, PointerEvent } from 'react';

/** Narrower columns than this cannot be hit, so the strip scrolls */
const NARROWEST = { phone: 26, wide: 34 };
const SCROLLING = { phone: 30, wide: 44 };
/** Until the strip is measured */
const USUAL = { phone: 366, wide: 1100 };
/** From here on a column has room for "Tue", for the month, and for what is on the day */
const ROOM = { weekday: 34, month: 60, icons: 72 };
/** A name in a narrower piece than this would be cut to a letter or two */
const NAME = 46;
const SENTENCE = 100;
const ICONS = 4;

/**
 * All days of the trip in one strip, and below them where each night is spent,
 * from the middle of one day to the middle of the next. One control: tap or
 * drag to a day, or use the arrow keys.
 */
export const DayStrip = ({
  days,
  selected,
  onSelect,
}: {
  /** YYYY-MM-DD, in order */
  days: string[];
  selected?: string;
  onSelect: (day: string) => void;
}) => {
  const { t } = useTranslation();
  const { timeline, trip, stayColor, wide } = useTripScreen();
  const size = wide ? 'wide' : 'phone';
  const scroller = useRef<HTMLDivElement>(null);
  const { ref: measured, width } = useElementSize();
  const box = useMergedRef(scroller, measured);
  const strip = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const count = days.length;
  const room = width ? width - 24 : USUAL[size];
  const scrolls = room / count < NARROWEST[size];
  const index = selected ? days.indexOf(selected) : -1;
  const column = scrolls ? SCROLLING[size] : room / count;

  // Keeps the chosen day in sight in a strip that scrolls
  useEffect(() => {
    const view = scroller.current;
    const row = strip.current;
    if (!view || !row || !scrolls) return;
    const at = index < 0 ? days.indexOf(timeline.today) : index;
    if (at < 0) return;
    view.scrollLeft = ((at + 0.5) / count) * row.offsetWidth - view.clientWidth / 2;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, count, scrolls]);

  const pick = (event: PointerEvent<HTMLElement>) => {
    const row = strip.current;
    if (!row) return;
    const { left, width } = row.getBoundingClientRect();
    const at = Math.floor(((event.clientX - left) / width) * count);
    const day = days[Math.min(count - 1, Math.max(0, at))];
    if (day !== selected) onSelect(day);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const to = {
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onSelect(days[Math.min(count - 1, Math.max(0, to))]);
  };

  const shown = index < 0 ? Math.max(0, days.indexOf(timeline.today)) : index;
  const runs = sleepRuns(timeline.nights);
  const iconsOf = (day: string) => [
    ...new Set(
      timeline.moments
        .filter((moment) => moment.day === day && moment.entry.kind !== 'lodging')
        .map((moment) => entryIcon(moment.entry))
    ),
  ].slice(0, ICONS);
  const showsIcons = column >= ROOM.icons && days.some((day) => iconsOf(day).length > 0);

  return (
    <div className={classes.scroller} ref={box} data-wide={wide || undefined}>
      <div
        ref={strip}
        className={classes.strip}
        style={scrolls ? { width: `calc(${count * SCROLLING[size]} * var(--surmai-px))` } : undefined}
        data-scrolls={scrolls || undefined}
        role="slider"
        tabIndex={0}
        aria-label={t('trip_strip', 'Day of the trip')}
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={shown + 1}
        aria-valuetext={dayjs(days[shown]).format('dddd, LL')}
        onKeyDown={onKeyDown}
        onClick={(event) => pick(event as unknown as PointerEvent<HTMLElement>)}
        onPointerDown={(event) => {
          // A strip that scrolls moves under the finger instead
          if (scrolls || event.button !== 0) return;
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => dragging.current && pick(event)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <div className={classes.days} style={{ gridTemplateColumns: `repeat(${count}, 1fr)` }} aria-hidden>
          {days.map((day, at) => (
            <span
              key={day}
              className={classes.day}
              data-selected={day === selected || undefined}
              data-today={day === timeline.today || undefined}
              data-past={day < timeline.today || undefined}
            >
              {wide && column >= ROOM.weekday ? dayjs(day).format('ddd') : dayjs(day).format('dd').slice(0, 1)}
              <b>
                {dayjs(day).format(column >= ROOM.month && (at === 0 || dayjs(day).date() === 1) ? 'MMM D' : 'D')}
              </b>
              {showsIcons && (
                <span className={classes.icons}>
                  {iconsOf(day).map((Icon, order) => (
                    <Icon key={order} size={18} stroke={1.75} />
                  ))}
                </span>
              )}
            </span>
          ))}
        </div>
        {timeline.loaded && runs.length > 0 && (
          <div className={classes.nights} aria-hidden>
            {runs.map((run) => {
              const from = days.indexOf(run.from);
              if (from < 0) return null;
              const past = run.to < timeline.today;
              const name =
                run.kind === 'gap'
                  ? past || run.nights * column < SENTENCE
                    ? t('trip_no_place', 'No place')
                    : t('trip_no_place_yet', 'No place yet')
                  : run.kind === 'travel'
                    ? t('trip_on_the_way', 'On the way')
                    : run.stay && (townOf(run.stay, trip) || run.stay.name);
              return (
                <span
                  key={run.from}
                  className={classes.run}
                  data-kind={run.kind}
                  data-past={past || undefined}
                  style={{ insetInlineStart: `${((from + 0.5) / count) * 100}%`, width: `${(run.nights / count) * 100}%` }}
                >
                  <i style={run.stay && { background: stayColor(run.stay) }} />
                  {run.nights * column >= NAME && name}
                  {wide && run.nights * column >= 3 * NAME && (
                    <span>, {t('trip_nights', '{{count}} nights', { count: run.nights })}</span>
                  )}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
