import type { VersionInfo } from '@src/app/versionInfo.ts';

export type SmtpSettings = {
  enabled?: boolean;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  tls?: boolean;
  localName?: string;
  authMethod?: 'PLAIN' | 'LOGIN';
  senderName?: string;
  senderAddress?: string;
  applicationUrl?: string;
};

export type MapTilesSettings = {
  url: string;
  attribution: string;
  /** An administrator saved this, rather than it being the default a new server starts with */
  chosen?: boolean;
};

export type SiteSettings = {
  demoMode: boolean;
  emailEnabled: boolean;
  signupsEnabled: boolean;
  emailVerificationRequired?: boolean;
  offline: boolean;
  version: VersionInfo;
  mapTiles?: MapTilesSettings;
  placesExplorerEnabled?: boolean;
  /** Places can be looked up by name or address */
  placeSearchEnabled?: boolean;
  /** The way between the stops of a day can be asked for */
  dayRoutesEnabled?: boolean;
  /** Maps of a trip's area can be made to keep on a device */
  offlineMapsEnabled?: boolean;
  /** Notifications can be turned on for phones and computers */
  pushNotificationsEnabled?: boolean;
};
