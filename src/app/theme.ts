import {
  Accordion,
  ActionIcon,
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  CloseButton,
  createTheme,
  Menu,
  Modal,
  Notification,
  Paper,
  Radio,
  SegmentedControl,
  Table,
  Tabs,
  Input,
  InputWrapper,
  Title,
  Tooltip,
  v8CssVariablesResolver,
} from '@mantine/core';

import classes from '@src/app/theme.module.css';
import { contrast, darken, readableShade } from '@src/lib/contrast.ts';
import i18n from '@src/lib/i18n.ts';
import { seedFromColor, themeScales, tripPalettes } from '@src/lib/tripColors.ts';

import type { CSSVariablesResolver, MantineColorsTuple } from '@mantine/core';
import type { TripPalette, TripSeed } from '@src/lib/tripColors.ts';

export const availableColors: { [key: string]: string[] } = {
  shrimp: [
    '#f7f3f3',
    '#e6e4e4',
    '#cfc6c6',
    '#b9a5a5',
    '#a58988',
    '#9b7776',
    '#966d6d',
    '#835d5d',
    '#765252',
    '#694545',
  ],
  blueGray: [
    '#f2f4f7',
    '#e4e5e8',
    '#c5c9d2',
    '#a3abbc',
    '#8792a9',
    '#75829e',
    '#6b7a99',
    '#5b6886',
    '#4f5c78',
    '#41506c',
  ],
  pnw: ['#f3f6f5', '#e8e9e9', '#cdd2cf', '#afbab3', '#95a69c', '#849a8c', '#7b9484', '#688071', '#5b7264', '#4a6354'],
  sahara: [
    '#fff1e7',
    '#f7e3d7',
    '#e9c5b2',
    '#daa689',
    '#cf8b66',
    '#c87a50',
    '#c57143',
    '#ae5f35',
    '#9c542d',
    '#894622',
  ],
  caribbean: [
    '#e3fdfc',
    '#d5f5f4',
    '#b0e9e6',
    '#88dcd8',
    '#66d1cb',
    '#50cac4',
    '#41c7c0',
    '#2eb0a9',
    '#1d9d97',
    '#008883',
  ],
  potato: [
    '#f7f3f2',
    '#e8e6e5',
    '#d2c9c6',
    '#bdaaa4',
    '#ab9087',
    '#a17f74',
    '#9d766a',
    '#896459',
    '#7b594e',
    '#6d4b40',
  ],
};
// Fonts already on the device: nothing is downloaded, and nothing is fetched from a third party
const systemFonts =
  "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/**
 * What a palette is used for besides its ten shades. Each is worked out from
 * the palette, so a new or lighter one stays readable without extra care.
 */
export const paletteRoles = (palette: readonly string[]) => {
  const surface = readableShade(palette, 4.6);
  return {
    /** Text and links in the colour: a bit above AA's 4.5:1, so it holds on tinted backgrounds as well */
    strong: readableShade(palette, 5.5),
    /** The lightest that white text can sit on: the start of the gradients */
    surface,
    /** Where those gradients end */
    deep: contrast(palette[9], '#ffffff') > contrast(surface, '#ffffff') ? palette[9] : darken(surface, 0.25),
    /** The shade of filled buttons: white text on it reads well, or the palette is light enough for dark text */
    filled: ([7, 8, 9] as const).find((shade) => contrast(palette[shade], '#ffffff') >= 4.5) ?? (7 as const),
  };
};

/** The colour that follows the trip; any other choice stays as it is outside of trips. */
export const DEFAULT_COLOR = 'blueGray';

/** The warm page that the default colour stands on */
const WARM = { h: 62, c: 0.1 };

/** The hues of a colour chosen in the profile. */
export const seedOfChoice = (choice: string = DEFAULT_COLOR): TripSeed => {
  const palette = availableColors[choice] || availableColors[DEFAULT_COLOR];
  const seed = seedFromColor(paletteRoles(palette).surface);
  return !availableColors[choice] || choice === DEFAULT_COLOR ? { ...seed, page: WARM } : seed;
};

/** The colours of one appearance, by the names the style sheets use. */
const tripVariables = (colors: TripPalette) => ({
  '--trip-page': colors.page,
  '--trip-raise': colors.raise,
  '--trip-ink': colors.ink,
  '--trip-muted': colors.muted,
  '--trip-line': colors.line,
  '--trip-block': colors.block,
  '--trip-block-text': colors.blockText,
  '--trip-block-line': colors.blockLine,
  '--trip-link': colors.link,
  '--trip-selected': colors.selected,
  '--trip-on-selected': colors.onSelected,
  '--trip-waiting': colors.waiting,
  '--trip-waiting-back': colors.waitingBack,
  '--trip-missing': colors.missing,
  '--trip-missing-back': colors.missingBack,
});

/** What Mantine's components are drawn with, from the same colours. */
const mantineVariables = (colors: TripPalette) => ({
  ...tripVariables(colors),
  '--mantine-color-body': colors.raise,
  '--mantine-color-text': colors.ink,
  '--mantine-color-bright': colors.ink,
  '--mantine-color-dimmed': colors.muted,
  '--mantine-color-placeholder': colors.muted,
  '--mantine-color-anchor': colors.link,
  '--mantine-color-default-border': colors.line,
  '--mantine-color-error': colors.missing,
  '--mantine-color-brand-light-color': colors.link,
});

/**
 * One set of colours for the whole app: those of the trip on screen, else of
 * the current or next trip, else of the colour chosen in the profile. Everything
 * is checked against what it stands on in src/lib/tripColors.ts.
 */
export const surmaiCssVariables: CSSVariablesResolver = (theme) => {
  const resolved = v8CssVariablesResolver(theme);
  const { light, dark } = tripPalettes(theme.other.seed as TripSeed);
  return {
    ...resolved,
    light: {
      ...resolved.light,
      ...mantineVariables(light),
      '--mantine-color-red-text': 'var(--mantine-color-red-9)',
    },
    dark: { ...resolved.dark, ...mantineVariables(dark) },
  };
};

const tuple = (shades: string[]) => shades as unknown as MantineColorsTuple;

export const buildTheme = (seed: TripSeed = seedOfChoice()) => {
  const { brand, gray, dark } = themeScales(seed);
  return createTheme({
    fontFamily: systemFonts,
    black: tripPalettes(seed).light.ink,
    other: { seed },
    fontFamilyMonospace: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    headings: {
      fontFamily: systemFonts,
      fontWeight: '700',
      sizes: {
        h1: { fontSize: '1.75rem', lineHeight: '1.2' },
        h2: { fontSize: '1.5rem', lineHeight: '1.2' },
        h3: { fontSize: '1.1875rem', lineHeight: '1.3' },
        h4: { fontSize: '1.0625rem', lineHeight: '1.35' },
      },
    },
    colors: { ...availableColors, brand: tuple(brand), gray: tuple(gray), dark: tuple(dark) },
    primaryColor: 'brand',
    // White text on both is above 4.5:1
    primaryShade: { light: 8, dark: 7 },
    autoContrast: true,
    respectReducedMotion: true,
    defaultRadius: 'md',
    // Fields and buttons 12, sheets 20
    radius: { xs: '4px', sm: '8px', md: '12px', lg: '20px', xl: '24px' },
    spacing: { xs: '8px', sm: '12px', md: '16px', lg: '20px', xl: '28px' },
    // 13, 14, 15, 17 and 20px at the standard text size. In rem, so they follow
    // the text size set in index.css and the browser's own setting
    fontSizes: { xs: '0.8125rem', sm: '0.875rem', md: '0.9375rem', lg: '1.0625rem', xl: '1.25rem' },
    lineHeights: { xs: '1.4', sm: '1.45', md: '1.5', lg: '1.55', xl: '1.6' },
    shadows: {
      xs: '0 1px 2px rgba(20, 25, 40, 0.06)',
      sm: '0 1px 2px rgba(20, 25, 40, 0.05), 0 4px 14px rgba(20, 25, 40, 0.05)',
      md: '0 2px 4px rgba(20, 25, 40, 0.06), 0 8px 24px rgba(20, 25, 40, 0.08)',
      lg: '0 4px 8px rgba(20, 25, 40, 0.08), 0 16px 40px rgba(20, 25, 40, 0.12)',
      xl: '0 8px 16px rgba(20, 25, 40, 0.1), 0 24px 56px rgba(20, 25, 40, 0.16)',
    },
    cursorType: 'pointer',
    components: {
      Card: Card.extend({ defaultProps: { radius: 'lg', padding: 'md' }, classNames: { root: classes.card } }),
      Paper: Paper.extend({ defaultProps: { radius: 'lg' }, classNames: { root: classes.paper } }),
      Button: Button.extend({ defaultProps: { radius: 'md' }, classNames: { root: classes.button } }),
      ActionIcon: ActionIcon.extend({ defaultProps: { radius: 'md' }, classNames: { root: classes.iconButton } }),
      CloseButton: CloseButton.extend({ defaultProps: { radius: 'md' }, classNames: { root: classes.iconButton } }),
      Avatar: Avatar.extend({ classNames: { placeholder: classes.avatar } }),
      Badge: Badge.extend({ defaultProps: { radius: 'xl' }, classNames: { root: classes.badge } }),
      Tabs: Tabs.extend({ classNames: { list: classes.tabsList, tab: classes.tab } }),
      Accordion: Accordion.extend({ classNames: { root: classes.accordion, item: classes.accordionItem } }),
      Title: Title.extend({ classNames: { root: classes.title } }),
      Modal: Modal.extend({
        defaultProps: {
          radius: 'lg',
          overlayProps: { backgroundOpacity: 0.45, blur: 2 },
          closeButtonProps: { 'aria-label': i18n.t('close', 'Close') },
        },
        classNames: { title: classes.modalTitle, header: classes.modalHeader },
      }),
      Alert: Alert.extend({
        defaultProps: { radius: 'lg' },
        classNames: { root: classes.alert, title: classes.alertTitle },
      }),
      Menu: Menu.extend({ defaultProps: { radius: 'md', shadow: 'md' } }),
      Notification: Notification.extend({ defaultProps: { radius: 'md' }, classNames: { root: classes.notification } }),
      Tooltip: Tooltip.extend({ defaultProps: { radius: 'sm' } }),
      Table: Table.extend({ classNames: { th: classes.th } }),
      Input: Input.extend({ classNames: { wrapper: classes.inputWrapper, input: classes.input } }),
      Checkbox: Checkbox.extend({ defaultProps: { radius: 6 }, classNames: { input: classes.check, label: classes.checkLabel } }),
      SegmentedControl: SegmentedControl.extend({
        defaultProps: { radius: 'md' },
        classNames: { root: classes.segments, label: classes.segmentLabel },
      }),
      Radio: Radio.extend({ classNames: { radio: classes.check, label: classes.checkLabel } }),
      InputClearButton: { defaultProps: { 'aria-label': i18n.t('clear', 'Clear') } },
      InputWrapper: InputWrapper.extend({
        classNames: { label: classes.inputLabel, description: classes.inputDescription },
      }),
    },
  });
};
