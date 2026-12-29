import { contrast } from '@src/lib/contrast.ts';

/*
  The colours of a trip, taken from its cover photo.

  Only the hue and how colourful it is come from the photo. How light each
  colour is gets worked out against what it stands on, in small steps, until
  WCAG AA holds: 4.5:1 for text and 3:1 for the bars of the strip. So any photo
  gives colours that can be read, in light and in dark.

  Colours are mixed in Oklch, where the same lightness looks equally light in
  every hue. The numbers of the conversion are from Björn Ottosson's
  description of Oklab, https://bottosson.github.io/posts/oklab/.
*/

export type Hue = { h: number; c: number };
/** What the photo gives: one hue for the coloured blocks, one for the page behind them. */
export type TripSeed = { block: Hue; page: Hue };

export type TripPalette = {
  page: string;
  raise: string;
  ink: string;
  muted: string;
  line: string;
  /** The coloured block with what is next, with white text */
  block: string;
  /** The quieter text on it, and its lines */
  blockText: string;
  blockLine: string;
  link: string;
  /** The selected day */
  selected: string;
  onSelected: string;
  waiting: string;
  waitingBack: string;
  missing: string;
  missingBack: string;
  stays: string[];
};

const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const fromLinear = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

const oklabOf = (red: number, green: number, blue: number) => {
  const [r, g, b] = [red, green, blue].map((value) => toLinear(value / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
};

const linearOf = (L: number, c: number, h: number) => {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

/** A hex colour from Oklch, with less colour when the screen cannot show that much. */
export const oklch = (L: number, c: number, h: number): string => {
  let chroma = c;
  let rgb = linearOf(L, chroma, h);
  while (chroma > 0 && rgb.some((value) => value < -0.0005 || value > 1.0005)) {
    chroma = Math.max(0, chroma - 0.004);
    rgb = linearOf(L, chroma, h);
  }
  return `#${rgb
    .map((value) =>
      Math.round(fromLinear(Math.min(1, Math.max(0, value))) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;
};

/** The colour nearest to a lightness that stands out enough from everything it is seen against. */
const readable = (L: number, step: number, { h, c }: Hue, against: string[], ratio: number) => {
  let light = L;
  let color = oklch(light, c, h);
  while (light > 0 && light < 1 && against.some((other) => contrast(color, other) < ratio)) {
    light += step;
    color = oklch(Math.min(1, Math.max(0, light)), c, h);
  }
  return color;
};

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Hues for the places to sleep: the first is the trip's own, the others are far from it and from each other. */
const STAY_HUES = [0, 235, 70, 145, 300, 190];

const palette = ({ block, page }: TripSeed, dark: boolean): TripPalette => {
  const step = dark ? 0.01 : -0.01;
  const tint: Hue = { h: page.h, c: between(page.c, 0, 0.12) };
  const deep: Hue = { h: block.h, c: between(block.c, 0, 0.09) };
  // Tinted enough for the white sheets to stand on it
  const pageColor = dark ? oklch(0.195, Math.min(deep.c, 0.018), deep.h) : oklch(0.935, tint.c * 0.11, tint.h);
  const raise = dark ? oklch(0.245, Math.min(deep.c, 0.022), deep.h) : '#ffffff';
  const line = dark ? oklch(0.335, Math.min(deep.c, 0.025), deep.h) : oklch(0.885, tint.c * 0.12, tint.h);
  const surfaces = [pageColor, raise];

  const blockColor = readable(dark ? 0.35 : 0.415, -0.01, deep, ['#ffffff'], 7);
  const missing: Hue = { h: 35, c: dark ? 0.11 : 0.15 };
  const waiting: Hue = { h: 75, c: 0.09 };
  const missingBack = dark ? oklch(0.25, 0.04, 35) : oklch(0.955, 0.018, 35);
  const waitingBack = dark ? oklch(0.33, 0.055, 80) : oklch(0.925, 0.06, 82);
  const ink = dark ? oklch(0.955, 0.006, deep.h) : oklch(0.265, Math.min(deep.c, 0.035), deep.h);

  return {
    page: pageColor,
    raise,
    ink,
    // A pressed row has the colour of the lines behind it
    muted: readable(dark ? 0.75 : 0.48, step, { h: deep.h, c: Math.min(deep.c, 0.02) }, [...surfaces, line], 4.5),
    line,
    block: blockColor,
    blockText: readable(0.89, 0.01, { h: deep.h, c: Math.min(deep.c, 0.03) }, [blockColor], 5.5),
    blockLine: readable(0.52, 0.01, { h: deep.h, c: Math.min(deep.c, 0.07) }, [blockColor], 1.8),
    link: readable(dark ? 0.8 : 0.44, step, { h: deep.h, c: Math.min(deep.c, 0.09) }, [...surfaces, line], 4.5),
    selected: ink,
    onSelected: pageColor,
    waiting: readable(dark ? 0.87 : 0.43, step, waiting, [waitingBack], 5),
    waitingBack,
    missing: readable(dark ? 0.8 : 0.47, step, missing, [...surfaces, missingBack], 4.5),
    missingBack,
    stays: STAY_HUES.map((turn, index) =>
      readable(
        dark ? 0.68 : index % 2 ? 0.68 : 0.55,
        step,
        { h: (deep.h + turn) % 360, c: index === 0 ? Math.max(deep.c, 0.05) : 0.11 },
        [pageColor, raise],
        3
      )
    ),
  };
};

export type TripPalettes = { light: TripPalette; dark: TripPalette };

export const tripPalettes = (seed: TripSeed): TripPalettes => ({
  light: palette(seed, false),
  dark: palette(seed, true),
});

/** How light each of the ten shades is, from the palest tint to the darkest. */
const BRAND = [0.965, 0.925, 0.86, 0.78, 0.69, 0.6, 0.52, 0.45, 0.405, 0.34];
const GRAY = [0.975, 0.955, 0.925, 0.89, 0.84, 0.74, 0.6, 0.45, 0.35, 0.25];
/** 7 is a sheet in dark mode and 8 the page behind it */
const DARK = [0.94, 0.83, 0.69, 0.56, 0.43, 0.36, 0.295, 0.245, 0.195, 0.155];

/** The same hues as ten-step scales, for buttons, fields and everything else that is not of a trip. */
export const themeScales = ({ block, page }: TripSeed) => {
  const colour = between(block.c, 0.02, 0.09);
  return {
    brand: BRAND.map((L, index) => oklch(L, colour * Math.min(1, 0.22 + index * 0.16), block.h)),
    gray: GRAY.map((L) => oklch(L, Math.min(page.c * 0.1, 0.012), page.h)),
    dark: DARK.map((L) => oklch(L, Math.min(block.c, 0.02), block.h)),
  };
};

const BINS = 24;

type Bin = { weight: number; a: number; b: number };

/** The hue most of the weight is around, or nothing when hardly anything has a colour. */
const strongest = (bins: Bin[], least: number): Hue | undefined => {
  const near = bins.map((_, index) =>
    [bins[(index + BINS - 1) % BINS], bins[index], bins[(index + 1) % BINS]].reduce(
      (sum, bin) => ({ weight: sum.weight + bin.weight, a: sum.a + bin.a, b: sum.b + bin.b }),
      { weight: 0, a: 0, b: 0 }
    )
  );
  const best = near.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (best.weight < least) return undefined;
  const a = best.a / best.weight;
  const b = best.b / best.weight;
  return { h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, c: Math.hypot(a, b) };
};

/**
 * The hues of a photo from its pixels (RGBA). The coloured block is dark, so
 * its hue is that of the darker parts, such as the sea below a bright sky; the
 * page is light, so it takes the lighter parts. Nothing for a photo in greys.
 */
export const seedFromPixels = (pixels: ArrayLike<number>): TripSeed | undefined => {
  const empty = (): Bin[] => Array.from({ length: BINS }, () => ({ weight: 0, a: 0, b: 0 }));
  const dark = empty();
  const light = empty();
  let counted = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    counted += 1;
    const { L, a, b } = oklabOf(pixels[i], pixels[i + 1], pixels[i + 2]);
    const c = Math.hypot(a, b);
    if (c < 0.025) continue;
    const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
    const index = Math.floor(hue / (360 / BINS)) % BINS;
    const add = (bins: Bin[], weight: number) => {
      bins[index].weight += weight;
      bins[index].a += a * weight;
      bins[index].b += b * weight;
    };
    add(dark, c * (1 - L) ** 2);
    if (L > 0.6) add(light, c * L);
  }
  if (counted === 0) return undefined;
  // The dark parts of a pale photo weigh little, and when it has none its light parts say the hue
  const block = strongest(dark, counted * 0.0001) || strongest(light, counted * 0.002);
  if (!block) return undefined;
  return { block: { h: block.h, c: Math.max(block.c, 0.045) }, page: strongest(light, counted * 0.0005) || block };
};

/** The hue of one colour, for a trip without a photo. */
export const seedFromColor = (block: string, page = block): TripSeed => {
  const hueOf = (hex: string): Hue => {
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
    const lab = oklabOf(r, g, b);
    return { h: ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360, c: Math.hypot(lab.a, lab.b) };
  };
  return { block: hueOf(block), page: hueOf(page) };
};
