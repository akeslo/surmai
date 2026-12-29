import { CloseButton } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { DayNotes, Section } from '@src/components/trip/areas/DaysView.tsx';
import { MomentRow } from '@src/components/trip/areas/MomentRow.tsx';
import classes from '@src/components/trip/areas/SidePanel.module.css';
import { StillMissing } from '@src/components/trip/areas/StillMissing.tsx';
import { Timeline } from '@src/components/trip/areas/Timeline.tsx';
import { TodoRow } from '@src/components/trip/areas/TodoRow.tsx';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { todosOn } from '@src/lib/tripNeeds.ts';

import type { KeyboardEvent, ReactNode } from 'react';

/** Something opened beside the list: a booking, or a form. */
export const OpenPanel = ({
  title,
  form = false,
  onClose,
  onTouched,
  children,
}: {
  title: string;
  form?: boolean;
  onClose: () => void;
  /** Something in the form was filled in */
  onTouched?: () => void;
  children: ReactNode;
}) => {
  const { t } = useTranslation();
  const panel = useRef<HTMLElement>(null);

  // To what was opened, for the keyboard and a screen reader
  useEffect(() => {
    const field = form && panel.current?.querySelector<HTMLElement>('form input, form textarea, input, textarea');
    (field || panel.current?.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true });
  }, [form]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || !(event.target instanceof HTMLElement)) return;
    // One of its dialogs, or an open list, closes first
    if (!panel.current?.contains(event.target) || event.target.getAttribute('aria-expanded') === 'true') return;
    event.preventDefault();
    onClose();
  };

  return (
    <section
      ref={panel}
      className={classes.open}
      data-form={form || undefined}
      aria-label={title}
      onKeyDown={onKeyDown}
      onInput={onTouched}
      onChange={onTouched}
      onClick={(event) => {
        // Lists and calendars send no input event
        if (event.target instanceof Element && event.target.closest('[role="option"], [role="dialog"]')) onTouched?.();
      }}
    >
      <header className={classes.head}>
        <h2 tabIndex={-1}>{title}</h2>
        <CloseButton size={44} iconSize={24} onClick={onClose} aria-label={t('close', 'Close')} />
      </header>
      <div className={form ? classes.form : undefined}>{children}</div>
    </section>
  );
};

/** What is worth knowing while nothing is open: today's list and tomorrow, or what the trip still misses. */
export const SideInfo = () => {
  const { t } = useTranslation();
  const { timeline, days } = useTripScreen();
  const { phase, today, moments, loaded, lists } = timeline;
  if (!loaded) return null;
  const hint = <p className={classes.hint}>{t('trip_open_here', 'Click a booking to open it here.')}</p>;

  if (!days.home || days.day !== days.home) {
    return (
      <>
        {phase !== 'after' && <StillMissing />}
        {hint}
      </>
    );
  }
  const todos = todosOn(lists.items, today, today);
  const next = days.after(today);
  const tomorrow = moments.filter((moment) => moment.day === next);
  return (
    <>
      {todos.length > 0 && (
        <Section title={t('trip_todo_today', 'To do today')}>
          {todos.map((item) => (
            <TodoRow key={item.id} item={item} day={today} />
          ))}
        </Section>
      )}
      <DayNotes notes={days.notes[today] || []} />
      {days.all.includes(next) && (
        <Section title={t('trip_tomorrow_title', 'Tomorrow')}>
          {tomorrow.length === 0 ? (
            <li className={classes.hint}>{t('trip_nothing_planned', 'Nothing planned.')}</li>
          ) : (
            <li>
              <Timeline label={t('trip_tomorrow_title', 'Tomorrow')}>
                {tomorrow.map((moment) => (
                  <MomentRow key={moment.id} moment={moment} />
                ))}
              </Timeline>
            </li>
          )}
        </Section>
      )}
      {hint}
    </>
  );
};
