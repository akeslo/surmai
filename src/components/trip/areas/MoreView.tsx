import { Accordion, UnstyledButton } from '@mantine/core';
import {
  IconBulb,
  IconCalendar,
  IconCash,
  IconChecklist,
  IconChevronLeft,
  IconChevronRight,
  IconCloudCheck,
  IconFile,
  IconFileTypePdf,
  IconInfoCircle,
  IconLuggage,
  IconNotes,
  IconPackageExport,
  IconPencil,
  IconPhoto,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/trip/areas/MoreView.module.css';
import rows from '@src/components/trip/areas/Rows.module.css';
import { useTripScreen } from '@src/components/trip/areas/tripScreen.ts';
import { TripAttachments } from '@src/components/trip/attachments/TripAttachments.tsx';
import { BasicInfo } from '@src/components/trip/basic/BasicInfo.tsx';
import {
  confirmDeleteTrip,
  downloadItineraryPdf,
  openCalendarExport,
  openCollaborators,
  openCoverImage,
  openEditTrip,
  openExportTrip,
  saveForOffline,
} from '@src/components/trip/basic/tripActions.ts';
import { ExpensesPanel } from '@src/components/trip/expenses/ExpensesPanel.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { useTripExpenses } from '@src/components/trip/expenses/useTripExpenses.ts';
import { NotesTab } from '@src/components/trip/notes/NotesTab.tsx';
import { useSavedTrip } from '@src/lib/offline/savedData.ts';
import { isPacked, packingRows } from '@src/lib/packingRows.ts';

import type { MorePage } from '@src/lib/tripAreas.ts';
import type { ReactNode } from 'react';

type Row = {
  id: string;
  Icon: typeof IconFile;
  label: string;
  value?: ReactNode;
  /** A page of its own, or something to do */
  page?: MorePage;
  run?: () => void;
  off?: boolean;
  danger?: boolean;
};

const MoreRow = ({ Icon, label, value, page, run, off, danger }: Row) => {
  const inside = (
    <>
      <span className={rows.tile}>
        <Icon size={22} stroke={1.75} aria-hidden />
      </span>
      <span>{label}</span>
      {value !== undefined && value !== '' && <small className="surmai-numbers">{value}</small>}
      <IconChevronRight size={20} stroke={1.75} aria-hidden />
    </>
  );
  return (
    <li>
      {page ? (
        <Link className={classes.row} to={{ hash: page }}>
          {inside}
        </Link>
      ) : (
        <UnstyledButton className={classes.row} data-danger={danger || undefined} disabled={off} onClick={run}>
          {inside}
        </UnstyledButton>
      )}
    </li>
  );
};

/** Everything about a trip that is not a day, a booking or the map. */
const MoreList = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const { isMobile, offline } = useSurmaiContext();
  const { trip, timeline, attachments, tripTravellers, wide, refetch } = useTripScreen();
  const { totalConverted, targetCurrency, summaryUnavailable, expenseRecords } = useTripExpenses({ trip });
  const saved = useSavedTrip(trip.id);
  const items = timeline.lists.items;
  const context = { trip, t, isMobile, refetch };
  const canChange = !!trip.canUpdate && !offline;

  const count = (kind: string) => items?.filter((item) => item.kind === kind) || [];
  const open = count('todo').filter((item) => !item.done).length;
  const packing = packingRows(count('packing'), tripTravellers);
  const none = t('trip_none', 'None');

  const about: Row[] = [
    {
      id: 'todo',
      Icon: IconChecklist,
      label: t('list_todo', 'To-do'),
      value: items && t('trip_number_open', '{{number}} open', { number: open }),
      page: 'todo',
    },
    {
      id: 'packing',
      Icon: IconLuggage,
      label: t('list_packing', 'Packing'),
      value:
        packing.length > 0
          ? t('list_progress_packed', '{{done}} of {{total}} packed', {
              done: packing.filter(isPacked).length,
              total: packing.length,
            })
          : items && none,
      page: 'packing',
    },
    { id: 'ideas', Icon: IconBulb, label: t('list_ideas', 'Ideas'), value: items && (count('idea').length || none), page: 'ideas' },
    { id: 'journal', Icon: IconNotes, label: t('notes', 'Notes'), page: 'journal' },
    {
      id: 'expenses',
      Icon: IconCash,
      label: t('trip_costs', 'Costs'),
      value: summaryUnavailable
        ? expenseRecords?.length
        : formatCost({ value: totalConverted, currency: targetCurrency }),
      page: 'expenses',
    },
    {
      id: 'attachments',
      Icon: IconFile,
      label: t('trip_files', 'Files'),
      value: attachments.length || none,
      page: 'attachments',
    },
    {
      id: 'about',
      Icon: IconInfoCircle,
      label: t('trip_about', 'About the trip'),
      value: t('trip_about_hint', 'Places, people, budget'),
      page: 'about',
    },
  ];
  const actions: Row[] = [
    {
      id: 'share',
      Icon: IconUsers,
      label: t('trip_share', 'Share'),
      run: () => openCollaborators(context),
      off: !canChange,
    },
    {
      id: 'offline',
      Icon: IconCloudCheck,
      label: t('save_offline_now', 'Save for offline'),
      value: saved ? t('trip_saved', 'Saved') : undefined,
      run: () => saveForOffline(context),
      off: offline,
    },
    {
      id: 'pdf',
      Icon: IconFileTypePdf,
      label: t('download_itinerary_pdf', 'Download Itinerary (PDF)'),
      run: () => void downloadItineraryPdf(trip, user),
    },
    {
      id: 'calendar',
      Icon: IconCalendar,
      label: t('add_to_calendar', 'Add To Calendar'),
      run: () => openCalendarExport(context),
      off: offline,
    },
    {
      id: 'export',
      Icon: IconPackageExport,
      label: t('export_trip', 'Export Trip'),
      run: () => openExportTrip(context),
      off: offline,
    },
    {
      id: 'cover',
      Icon: IconPhoto,
      label: t('trip_cover_image', 'Cover Image'),
      run: () => openCoverImage(context),
      off: !canChange,
    },
    { id: 'edit', Icon: IconPencil, label: t('edit_trip', 'Edit Trip'), run: () => openEditTrip(context), off: !canChange },
    {
      id: 'delete',
      Icon: IconTrash,
      label: t('delete_trip', 'Delete Trip'),
      run: () => confirmDeleteTrip({ ...context, onDeleted: () => navigate('/') }),
      off: !canChange,
      danger: true,
    },
  ];

  const list = (
    <>
      <ul className={`${rows.sheet} ${classes.list}`} data-sheet>
        {about
          // The two long lists are open beside this one
          .filter(({ id }) => !wide || (id !== 'todo' && id !== 'packing'))
          .map((row) => (
            <MoreRow key={row.id} {...row} />
          ))}
      </ul>
      <section className={rows.sheet}>
        <h3 className={rows.heading}>
          {t('trip_this_trip', 'This trip')}
          {offline && <small>{t('offline_needs_server', 'Needs a connection to your server')}</small>}
        </h3>
        <ul className={classes.list}>
          {actions.map((row) => (
            <MoreRow key={row.id} {...row} />
          ))}
        </ul>
      </section>
    </>
  );

  return (
    <>
      <header className={classes.head}>
        <h2>{t('more', 'More')}</h2>
        {tripTravellers.length > 0 && <p>{tripTravellers.map(({ legalName }) => legalName).join(', ')}</p>}
      </header>
      {wide ? (
        <div className={classes.columns}>
          <Page page="todo" />
          <Page page="packing" />
          <div>{list}</div>
        </div>
      ) : (
        list
      )}
    </>
  );
};

const PARTS = { todo: 'todo', packing: 'packing', ideas: 'idea', journal: 'notes' } as const;

/** One page of More: what was a tab of its own, as it was. */
const Page = ({ page }: { page: MorePage }) => {
  const { trip, attachments, tripTravellers, refetch } = useTripScreen();
  switch (page) {
    case 'about':
      return (
        <Accordion order={2} chevron={null} chevronSize={0} variant="separated" multiple defaultValue={['basic_info']}>
          <BasicInfo trip={trip} refetch={refetch} />
        </Accordion>
      );
    case 'attachments':
      return <TripAttachments trip={trip} tripAttachments={attachments} refetchTrip={refetch} />;
    case 'expenses':
      return <ExpensesPanel trip={trip} tripAttachments={attachments} tripTravellers={tripTravellers} />;
    case 'notes':
      return <NotesTab trip={trip} tripTravellers={tripTravellers} refetch={refetch} />;
    default:
      return <NotesTab trip={trip} tripTravellers={tripTravellers} refetch={refetch} only={PARTS[page]} />;
  }
};

export const MoreView = ({ page }: { page?: MorePage }) => {
  const { t } = useTranslation();
  if (!page) return <MoreList />;
  const title = { expenses: t('trip_costs', 'Costs'), attachments: t('trip_files', 'Files') }[page as string];
  return (
    <div className={classes.page}>
      <Link className={classes.back} to={{ hash: 'more' }}>
        <IconChevronLeft size={22} stroke={1.75} aria-hidden /> {t('more', 'More')}
      </Link>
      {title && <h2 className={classes.title}>{title}</h2>}
      <Page page={page} />
    </div>
  );
};
