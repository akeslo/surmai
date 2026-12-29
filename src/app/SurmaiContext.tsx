import { createContext } from 'react';

import type { TripSeed } from '@src/lib/tripColors.ts';
import type { SiteSettings } from '@src/types/settings.ts';

export const SurmaiContext = createContext<
  SiteSettings & {
    primaryColor?: string;
    changeColor?: (colorName: string | undefined) => void;
    /** The colours of the trip on screen, until it is left */
    showColors?: (seed: TripSeed | undefined) => void;
    /** Those of the current or next trip, for the pages outside of trips */
    followColors?: (seed: TripSeed | undefined) => void;
    isMobile: boolean;
  }
>({
  demoMode: false,
  emailEnabled: false,
  signupsEnabled: false,
  offline: false,
  version: { tag: 'dev' },
  isMobile: false,
});
