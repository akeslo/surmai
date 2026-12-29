import { IconChartBar, IconEPassport, IconHome2, IconUser } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';

import classes from '@src/components/trip/areas/TripTabBar.module.css';

/** The main pages at the thumb on a phone; the rest is in the menu. */
export const AppTabBar = () => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const pages = [
    { to: '/', Icon: IconHome2, label: t('home', 'Home') },
    { to: '/travel-board', Icon: IconChartBar, label: t('travel_board', 'Travel Board') },
    { to: '/travellers', Icon: IconEPassport, label: t('trip_travellers', 'Travelers') },
    { to: '/profile', Icon: IconUser, label: t('profile', 'Profile') },
  ];
  return (
    <nav className={classes.bar} aria-label={t('main_pages', 'Main pages')}>
      {pages.map(({ to, Icon, label }) => {
        const here = pathname === to || (to === '/' && pathname === '/trips');
        return (
          <Link key={to} to={to} aria-current={here ? 'page' : undefined}>
            <Icon size={26} stroke={here ? 2.2 : 1.75} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
};
