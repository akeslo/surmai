import { rem, Stack, Tooltip, UnstyledButton } from '@mantine/core';
import { useClickOutside, useMediaQuery } from '@mantine/hooks';
import {
  IconChartBar,
  IconEPassport,
  IconHome2,
  IconLogout,
  IconPinInvoke,
  IconSettings,
  IconUser,
  IconX,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';

import { FishOne } from '@src/components/logo/FishOne.tsx';
import classes from '@src/components/nav/Navbar.module.css';
import { useSignOut } from '@src/components/offline/useSignOut.tsx';
import { isAdmin } from '@src/lib/api';

interface NavbarLinkProps {
  icon: typeof IconHome2;
  label: string;
  active?: boolean;

  onClick?(): void;
}

/** From here on the names stand beside the icons, as in Navbar.module.css */
const WITH_NAMES = '(min-width: 75em)';

function NavbarLink({ icon: Icon, label, active, onClick }: NavbarLinkProps) {
  const named = useMediaQuery(WITH_NAMES);
  return (
    <Tooltip label={label} disabled={named} position="right" transitionProps={{ duration: 0 }}>
      <UnstyledButton
        onClick={onClick}
        className={classes.link}
        data-active={active || undefined}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
      >
        <Icon size={22} stroke={1.75} aria-hidden />
        <span className={classes.name}>{label}</span>
      </UnstyledButton>
    </Tooltip>
  );
}

interface NavbarProps {
  close?: () => void;
}

export function Navbar({ close }: NavbarProps) {
  const ref = useClickOutside(() => close && close());
  const isCurrentUserAdmin = isAdmin();
  const { t } = useTranslation();
  const mainNav = [
    { icon: IconHome2, label: t('home', 'Home'), route: '/' },
    { icon: IconChartBar, label: t('travel_board', 'Travel Board'), route: '/travel-board' },
    { icon: IconEPassport, label: t('traveller_profiles', 'Traveler Profiles'), route: '/travellers' },
    { icon: IconPinInvoke, label: t('invitations', 'Invitations'), route: '/invitations' },
    { icon: IconSettings, label: t('settings', 'Settings'), route: '/settings', isAdmin: true },
  ];

  const navigate = useNavigate();
  const signOut = useSignOut();
  const location = useLocation();
  const links = mainNav
    .filter((link) => !link.isAdmin || isCurrentUserAdmin)
    .map((link) => (
      <NavbarLink
        {...link}
        key={link.label}
        active={location.pathname === link.route || (link.route === '/' && location.pathname.startsWith('/trips'))}
        onClick={() => {
          navigate(link.route);
          close && close();
        }}
      />
    ));

  return (
    <nav className={classes.navbar} ref={ref}>
      <UnstyledButton
        onClick={close}
        className={`${classes.link} ${classes.close}`}
        hiddenFrom={'sm'}
        aria-label={t('close_navigation', 'Close navigation')}
      >
        <IconX style={{ width: rem(20), height: rem(20) }} stroke={1.5} />
      </UnstyledButton>
      <UnstyledButton
        className={classes.logo}
        aria-label={`Surmai · ${t('home', 'Home')}`}
        onClick={() => {
          navigate('/');
          close && close();
        }}
      >
        <span className={classes.mark}>
          <FishOne size={24} />
        </span>
        <span className={classes.name}>Surmai</span>
      </UnstyledButton>
      <div className={classes.navbarMain}>
        <Stack justify="center" gap={2}>
          {links}
        </Stack>
      </div>

      <Stack justify="center" gap={2}>
        <NavbarLink
          icon={IconUser}
          label={t('profile', 'Profile')}
          active={location.pathname === '/profile'}
          onClick={() => {
            navigate('/profile');
            close && close();
          }}
        />
        <NavbarLink
          icon={IconLogout}
          label={t('logout', 'Logout')}
          onClick={() => {
            signOut();
            close && close();
          }}
        />

        {/*<div className={classes.link}>
          <UserButton />
        </div>*/}
      </Stack>
    </nav>
  );
}
