import { beforeEach, describe, expect, it, vi } from 'vitest';

const authStore = { record: { id: 'ada' } as { id: string } | null };
vi.mock('@src/lib/api/pocketbase/pocketbase.ts', () => ({ pb: { authStore } }));

const { formatMegabytes, getSavedMap, putSavedMap, removeSavedMap } = await import('@src/lib/offline/savedMap.ts');

const map = { file: new Blob(['PMTiles']), maxZoom: 14 };

describe('the saved map', () => {
  beforeEach(() => {
    authStore.record = { id: 'ada' };
  });

  it('is there after it was saved and gone after it was removed', async () => {
    expect(await getSavedMap('t1')).toBeNull();
    await putSavedMap('t1', map);
    expect(await getSavedMap('t1')).toMatchObject({ maxZoom: 14 });
    expect(await getSavedMap('t2')).toBeNull();
    await removeSavedMap('t1');
    expect(await getSavedMap('t1')).toBeNull();
  });

  it('is not shown to somebody else who signs in on this device', async () => {
    await putSavedMap('t1', map);
    authStore.record = { id: 'bob' };
    expect(await getSavedMap('t1')).toBeNull();
    authStore.record = null;
    expect(await getSavedMap('t1')).toBeNull();
  });
});

describe('formatMegabytes', () => {
  it('has a decimal only for small sizes', () => {
    expect(formatMegabytes(23_400_000, 'en')).toBe('23 MB');
    expect(formatMegabytes(1_250_000, 'en')).toBe('1.3 MB');
    expect(formatMegabytes(0, 'en')).toBe('0 MB');
  });
});
