import { Kbd, Loader, UnstyledButton } from '@mantine/core';
import { IconAlertTriangle, IconChevronLeft, IconChevronRight, IconNote, IconPlus } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/trip/areas/DaysView.module.css';
import { MomentRow, SleepRow } from '@src/components/trip/areas/MomentRow.tsx';
import { NextUp } from '@src/components/trip/areas/NextUp.tsx';
import rows from '@src/components/trip/areas/Rows.module.css';
import { StillMissing } from '@src/components/trip/areas/StillMissing.tsx';
import { Earlier, NextRow, NowRow, Timeline } from '@src/components/trip/areas/Timeline.tsx';
import { TodoRow } from '@src/components/trip/areas/TodoRow.tsx';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { dayNoteText } from '@src/lib/dayNotes.ts';
import { useShortcuts } from '@src/lib/hooks/useShortcuts.ts';
import { useTripPhaseLabel } from '@src/lib/hooks/useTripPhaseLabel.ts';
import { singleKeyShortcutsOn } from '@src/lib/singleKeyShortcuts.ts';
import { sleepRuns, staysOn, townOf } from '@src/lib/sleepStrip.ts';
import { formatTime } from '@src/lib/time.ts';
import { firstOfTrip } from '@src/lib/tripMoments.ts';
import { openTodos, todosOn } from '@src/lib/tripNeeds.ts';
import { formatTripDates } from '@src/lib/tripPhase.ts';

import type { Moment } from '@src/lib/tripMoments.ts';
import type { TripListItem } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

/** A journey early tomorrow is worth showing large the evening before */
const EVENING_BEFORE = 12;
const QUIET_HOURS = 3;
const SHOWN_TODOS = 8;

export const Section = ({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) => (
  <section className={rows.sheet}>
    <h3 className={rows.heading}>
      {title}
      {sub && <small>{sub}</small>}
    </h3>
    <ul className={rows.list}>{children}</ul>
  </section>
);

export const DayNotes = ({ notes }: { notes: TripListItem[] }) => {
  const { t } = useTranslation();
  const { canEdit, openNote } = useTripScreen();
  if (notes.length === 0) return null;
  return (
    <Section title={t('notes', 'Notes')}>
      {notes.map((note) => (
        <li key={note.id}>
          <UnstyledButton
            className={rows.note}
            component={canEdit ? 'button' : 'div'}
            onClick={canEdit ? () => openNote({ note }) : undefined}
          >
            <IconNote size={22} stroke={1.75} aria-hidden />
            <span>{dayNoteText(note)}</span>
          </UnstyledButton>
        </li>
      ))}
    </Section>
  );
};

/** The nights without a place that begin on a day, with a way to add one. */
const NoPlace = ({ day }: { day: string }) => {
  const { t } = useTranslation();
  const { timeline, days, canEdit, addEntry } = useTripScreen();
  const run = sleepRuns(timeline.nights).find(({ kind, from, to }) => kind === 'gap' && from <= day && day <= to);
  if (!run) return null;
  const until = days.after(run.to);
  return (
    <section className={classes.missing}>
      <h3>
        {day === timeline.today
          ? t('trip_no_place_tonight', 'No place to sleep tonight')
          : t('trip_no_place_night', 'No place to sleep this night')}
      </h3>
      {run.to > day && (
        <p>
          {t('trip_no_place_until', 'Nothing is booked from {{from}} to {{to}}.', {
            from: dayjs(day).format('MMM D'),
            to: dayjs(until).format('MMM D'),
          })}
        </p>
      )}
      {canEdit && (
        <UnstyledButton onClick={() => addEntry({ kind: 'lodging', from: day, to: until })}>
          <IconPlus size={22} aria-hidden />
          {t('trip_add_stay', 'Add a place to stay')}
        </UnstyledButton>
      )}
    </section>
  );
};

/** Before the trip: how it starts, what is missing, and what to do. After it, that it is over. */
const Overview = ({ head }: { head: ReactNode }) => {
  const { t } = useTranslation();
  const { timeline, days, wide } = useTripScreen();
  const { phase, moments, today, lists } = timeline;
  const first = phase === 'after' ? undefined : firstOfTrip(moments);
  const before = first ? moments.filter((item) => item.day === first.day && item.at.isBefore(first.at)) : [];
  const todos = phase === 'after' ? [] : openTodos(lists.items);
  return (
    <>
      <section className={rows.sheet} data-day>
        {head}
        {phase === 'after' && <p className={classes.quiet}>{t('trip_is_over', 'This trip is over.')}</p>}
        {first && (
          <>
            {before.length > 0 && (
              <h3 className={rows.heading}>
                {first.day === days.after(today)
                  ? t('trip_first_thing_tomorrow', 'First thing tomorrow')
                  : t('trip_starts_on', 'It starts on {{day}}', { day: dayjs(first.day).format('ddd, MMM D') })}
              </h3>
            )}
            <Timeline label={t('trip_how_it_starts', 'How the trip starts')}>
              {before.map((item) => (
                <MomentRow key={item.id} moment={item} />
              ))}
              <NextRow>
                <NextUp moment={first} />
              </NextRow>
            </Timeline>
          </>
        )}
      </section>
      {phase !== 'after' && !wide && <StillMissing />}
      {todos.length > 0 && (
        <Section title={t('trip_before_you_leave', 'To do before you leave')}>
          {todos.slice(0, SHOWN_TODOS).map((item) => (
            <TodoRow key={item.id} item={item} />
          ))}
          {todos.length > SHOWN_TODOS && (
            <li>
              <a className={rows.more} href="#todo">
                {t('trip_all_todos', 'All {{count}} to-dos', { count: todos.length })}
              </a>
            </li>
          )}
        </Section>
      )}
    </>
  );
};

/** Today on one line: what is over, the present, what is next as the coloured block, and the rest. */
const Today = ({ head, items }: { head: ReactNode; items: Moment[] }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { timeline, wide } = useTripScreen();
  const { lead, running, over, now, today, moments, lodgings, lists } = timeline;
  const large =
    lead &&
    (running ||
      lead.day <= today ||
      (lead.kind === 'depart' && lead.at.diff(now, 'hour', true) <= EVENING_BEFORE))
      ? lead
      : undefined;
  const others = items.filter((item) => item.id !== large?.id);
  const later = others.filter((item) => !over.has(item.id));
  const earlier = others.filter((item) => over.has(item.id));
  const stays = staysOn(lodgings || [], today).filter(
    // The check-in still to come says it already
    (stay) => !later.some((item) => item.kind === 'check_in' && item.entry.entry.id === stay.id) || later.length > 1
  );
  // With room for it, the panel beside this one has them
  const todos = wide ? [] : todosOn(lists.items, today, today);
  const next = !large && later.length === 0 ? moments.find((item) => item.day > today && !over.has(item.id)) : undefined;
  const block = large && (
    <NextRow>
      <NextUp moment={large} running={running} />
    </NextRow>
  );
  const nights = stays.map((stay) => <SleepRow key={stay.id} stay={stay} day={today} />);
  const free =
    large?.time && !running && large.day === today && large.at.diff(now, 'hour', true) > QUIET_HOURS
      ? t('trip_nothing_until', 'Nothing planned until {{time}}.', { time: formatTime(large.time, user) })
      : !large && later.length === 0
        ? t('trip_nothing_more', 'Nothing more today.')
        : undefined;

  return (
    <>
      <section className={rows.sheet} data-day>
        {head}
        <Timeline label={t('today', 'Today')}>
          <Earlier>
            {earlier.map((item) => (
              <MomentRow key={item.id} moment={item} over />
            ))}
          </Earlier>
          <NowRow now={now} zone={(lead?.day === today ? lead : items.find(({ zone }) => zone))?.zone}>
            {free}
          </NowRow>
          {/* An early flight tomorrow comes after tonight */}
          {large && large.day <= today && block}
          {later.map((item) => (
            <MomentRow key={item.id} moment={item} />
          ))}
          {nights}
          {large && large.day > today && block}
        </Timeline>
      </section>
      <NoPlace day={today} />
      {next && (
        <Section title={t('trip_next_day', 'Next, {{day}}', { day: dayjs(next.day).format('ddd, MMM D') })}>
          <li>
            <Timeline label={t('trip_next', 'What is next')}>
              <MomentRow moment={next} />
            </Timeline>
          </li>
        </Section>
      )}
      {todos.length > 0 && (
        <Section title={t('trip_todo_today', 'To do today')}>
          {todos.map((item) => (
            <TodoRow key={item.id} item={item} day={today} />
          ))}
        </Section>
      )}
    </>
  );
};

/** Any other day, from its first thing to where the night is spent. */
const OtherDay = ({ head, day, items }: { head: ReactNode; day: string; items: Moment[] }) => {
  const { t } = useTranslation();
  const { timeline, canEdit, findPlace, openNote } = useTripScreen();
  const { placeSearchEnabled, offline } = useSurmaiContext();
  const { over, lodgings, lists, today, phase } = timeline;
  const stays = staysOn(lodgings || [], day);
  const todos = todosOn(lists.items, day, today);
  return (
    <>
      <section className={rows.sheet} data-day>
        {head}
        {items.length + stays.length === 0 ? (
          <p className={classes.quiet}>{t('trip_nothing_planned', 'Nothing planned.')}</p>
        ) : (
          <Timeline label={dayjs(day).format('ddd, MMM D')}>
            {items.map((item) => (
              <MomentRow key={item.id} moment={item} over={over.has(item.id)} />
            ))}
            {stays.map((stay) => (
              <SleepRow key={stay.id} stay={stay} day={day} />
            ))}
          </Timeline>
        )}
      </section>
      {day >= today && <NoPlace day={day} />}
      {todos.length > 0 && (
        <Section title={t('list_todo', 'To-do')}>
          {todos.map((item) => (
            <TodoRow key={item.id} item={item} day={day} />
          ))}
        </Section>
      )}
      {/* While under way, adding things is in Bookings and out of the way here */}
      {canEdit && phase === 'before' && (
        <div className={classes.plan}>
          {placeSearchEnabled && !offline && (
            <UnstyledButton onClick={() => findPlace(day)}>
              <IconPlus size={20} aria-hidden /> {t('trip_add_place', 'Add a place')}
            </UnstyledButton>
          )}
          <UnstyledButton onClick={() => openNote({ day })}>
            <IconPlus size={20} aria-hidden /> {t('day_note_add', 'Add a note')}
          </UnstyledButton>
        </div>
      )}
    </>
  );
};

/** The first area of a trip: the strip of days, and the day it is. */
export const DaysView = () => {
  const { t } = useTranslation();
  const { trip, timeline, days, wide } = useTripScreen();
  const phaseLabel = useTripPhaseLabel();
  const { moments, today, loaded, nights, lodgings, lists } = timeline;
  const { day, home, inTrip, step } = days;

  useShortcuts({ j: () => step(1), k: () => step(-1) }, loaded);

  if (!loaded) return <Loader type="dots" size="sm" m="md" aria-label={t('loading', 'Loading')} />;

  const items = moments.filter((item) => item.day === day);
  const [stay] = day ? staysOn(lodgings || [], day) : [];
  const gap = day && nights.find((night) => night.day === day && night.stays.length === 0 && !night.travelling);
  const town = stay ? townOf(stay, trip) || stay.name : gap ? t('trip_no_place_to_sleep', 'no place to sleep') : undefined;
  const number = day ? inTrip.indexOf(day) + 1 : 0;

  const title = !day
    ? phaseLabel(trip)
    : day === today
      ? t('trip_today_is', 'Today, {{day}}', { day: dayjs(day).format('ddd, MMM D') })
      : dayjs(day).format('ddd, MMM D');
  const sub = !day
    ? [
        formatTripDates(trip),
        inTrip.length > 1 && t('trip_nights', '{{count}} nights', { count: inTrip.length - 1 }),
      ]
    : [
        number > 0
          ? t('trip_day_of', 'Day {{day}} of {{total}}', { day: number, total: inTrip.length })
          : t('trip_outside_dates', 'Outside the dates of the trip'),
        town,
      ];

  const head = (
      <header className={classes.head}>
        <div aria-live="polite">
          <h2>{title}</h2>
          <p className="surmai-numbers">{sub.filter(Boolean).join(', ')}</p>
        </div>
        {days.isChosen && (
          <UnstyledButton className={classes.back} onClick={days.reset}>
            {home ? t('today', 'Today') : t('trip_overview', 'Overview')}
          </UnstyledButton>
        )}
        <UnstyledButton
          className={classes.step}
          disabled={!days.hasPrevious}
          aria-label={t('trip_previous_day', 'Previous day')}
          onClick={() => step(-1)}
        >
          <IconChevronLeft size={24} stroke={1.75} aria-hidden />
        </UnstyledButton>
        <UnstyledButton
          className={classes.step}
          disabled={!days.hasNext}
          aria-label={t('trip_following_day', 'Next day')}
          onClick={() => step(1)}
        >
          <IconChevronRight size={24} stroke={1.75} aria-hidden />
        </UnstyledButton>
        {wide && singleKeyShortcutsOn() && (
          <span className={classes.keys} aria-hidden>
            <Kbd>K</Kbd> <Kbd>J</Kbd>
          </span>
        )}
      </header>
  );

  return (
    <>
      {!day ? (
        <Overview head={head} />
      ) : day === home ? (
        <Today head={head} items={items} />
      ) : (
        <OtherDay head={head} day={day} items={items} />
      )}
      {day && !(wide && day === home) && <DayNotes notes={days.notes[day] || []} />}
      {lists.error && !lists.items && (
        <p className={classes.quiet}>
          <IconAlertTriangle size={18} aria-hidden />{' '}
          {t('lists_not_saved', 'The lists of this trip are not saved on this device yet.')}
        </p>
      )}
    </>
  );
};
