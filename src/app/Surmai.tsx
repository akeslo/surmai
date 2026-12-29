import { MantineProvider } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { useMediaQuery } from '@mantine/hooks';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { useCallback, useMemo, useState } from 'react';
import { RouterProvider } from 'react-router-dom';

import { followedColors, keepFollowedColors } from '@src/app/followedColors.ts';
import { modals } from '@src/app/modals.ts';
import { buildRouter } from '@src/app/routes.tsx';
import { SurmaiContext } from '@src/app/SurmaiContext.tsx';
import { buildTheme, DEFAULT_COLOR, seedOfChoice, surmaiCssVariables } from '@src/app/theme.ts';
import i18n from '@src/lib/i18n.ts';
import { useAppUpdates } from '@src/lib/offline/appUpdates.ts';
import { useReachable } from '@src/lib/offline/connectivity.ts';

import type { TripSeed } from '@src/lib/tripColors.ts';
import type { SiteSettings } from '@src/types/settings.ts';

export const SurmaiApp = ({ settings }: { settings: SiteSettings }) => {
  const [primaryColor, setPrimaryColor] = useState<string>(DEFAULT_COLOR);
  const [shown, setShown] = useState<TripSeed>();
  const [followed, setFollowed] = useState(followedColors);
  const reachable = useReachable();
  // The trip on screen, else the current or next one, unless the person chose a colour of their own
  const seed = shown || (primaryColor === DEFAULT_COLOR ? followed : undefined);
  const theme = useMemo(() => buildTheme(seed || seedOfChoice(primaryColor)), [seed, primaryColor]);
  const followColors = useCallback((next: TripSeed | undefined) => {
    keepFollowedColors(next);
    setFollowed(next);
  }, []);
  const isMobile = useMediaQuery('(max-width: 50em)');
  // Built once: a dialog opened before a rebuild would keep the old router and
  // navigate nowhere
  const [router] = useState(buildRouter);
  useAppUpdates();

  const value = {
    showColors: setShown,
    followColors,
    ...settings,
    offline: !reachable,
    primaryColor,
    isMobile,
    changeColor: (colorName: string | undefined) => {
      if (colorName) {
        setPrimaryColor(colorName);
      }
    },
  };

  return (
    <SurmaiContext value={value}>
      <MantineProvider theme={theme} defaultColorScheme={'auto'} cssVariablesResolver={surmaiCssVariables}>
        <DatesProvider settings={{ locale: i18n.language }}>
          <Notifications position={'top-right'} autoClose={5000} />
          <ModalsProvider modals={modals}>
            <RouterProvider router={router} />
          </ModalsProvider>
        </DatesProvider>
      </MantineProvider>
    </SurmaiContext>
  );
};
