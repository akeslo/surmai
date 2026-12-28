import { describe, expect, it } from 'vitest';

import { contrast } from '@src/lib/contrast';
import { oklch, seedFromColor, seedFromPixels, tripPalettes } from '@src/lib/tripColors';

import type { TripPalette } from '@src/lib/tripColors';

const AA = 4.5;

const expectReadable = (colors: TripPalette) => {
  const text: [string, string][] = [
    [colors.ink, colors.page],
    [colors.ink, colors.raise],
    [colors.ink, colors.line],
    [colors.ink, colors.missingBack],
    [colors.muted, colors.page],
    [colors.muted, colors.raise],
    [colors.muted, colors.line],
    [colors.link, colors.page],
    [colors.link, colors.raise],
    ['#ffffff', colors.block],
    [colors.blockText, colors.block],
    [colors.block, '#ffffff'],
    [colors.onSelected, colors.selected],
    [colors.waiting, colors.waitingBack],
    [colors.missing, colors.page],
    [colors.missing, colors.raise],
    [colors.missing, colors.missingBack],
  ];
  text.forEach(([color, back]) => expect(contrast(color, back), `${color} on ${back}`).toBeGreaterThanOrEqual(AA));
  colors.stays.forEach((color) => {
    expect(contrast(color, colors.page), `${color} on the page`).toBeGreaterThanOrEqual(3);
    expect(contrast(color, colors.raise), `${color} on a sheet`).toBeGreaterThanOrEqual(3);
  });
};

describe('the colours of a trip', () => {
  it('can be read whatever the photo looks like, in light and dark', () => {
    for (let h = 0; h < 360; h += 10) {
      for (const c of [0, 0.03, 0.1, 0.2, 0.32]) {
        const palettes = tripPalettes({ block: { h, c }, page: { h: (h + 160) % 360, c } });
        expectReadable(palettes.light);
        expectReadable(palettes.dark);
      }
    }
  });

  it('can be read for the colours of a trip without a photo', () => {
    ['#b5653c', '#4a6354', '#41506c', '#1d7d78', '#765252', '#7d5b2a'].forEach((color) => {
      const palettes = tripPalettes(seedFromColor(color));
      expectReadable(palettes.light);
      expectReadable(palettes.dark);
    });
  });

  it('gives every place to sleep a colour of its own', () => {
    const { light, dark } = tripPalettes(seedFromColor('#1d7d78'));
    expect(new Set(light.stays).size).toBe(light.stays.length);
    expect(new Set(dark.stays).size).toBe(dark.stays.length);
  });

  it('writes the colours the screen can show', () => {
    expect(oklch(1, 0, 0)).toBe('#ffffff');
    expect(oklch(0, 0, 0)).toBe('#000000');
    expect(oklch(0.6, 0.5, 140)).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('reading a photo', () => {
  const photo = (...parts: [number, [number, number, number]][]) =>
    parts.flatMap(([count, color]) => Array.from({ length: count }, () => [...color, 255]).flat());

  it('takes the coloured block from the dark parts and the page from the light ones', () => {
    // A bright orange sky over a dark teal sea
    const seed = seedFromPixels(photo([70, [250, 205, 165]], [30, [20, 90, 95]]));
    expect(seed?.block.h).toBeGreaterThan(180);
    expect(seed?.block.h).toBeLessThan(220);
    expect(seed?.page.h).toBeGreaterThan(40);
    expect(seed?.page.h).toBeLessThan(90);
  });

  it('finds a hue on both sides of zero', () => {
    const seed = seedFromPixels(photo([50, [170, 30, 70]], [50, [170, 40, 50]]));
    expect(seed && Math.min(seed.block.h, 360 - seed.block.h)).toBeLessThan(30);
  });

  it('takes nothing from a photo in greys, an empty one or a clear one', () => {
    expect(seedFromPixels(photo([100, [120, 120, 121]]))).toBeUndefined();
    expect(seedFromPixels([])).toBeUndefined();
    expect(seedFromPixels([20, 90, 95, 0])).toBeUndefined();
  });
});
