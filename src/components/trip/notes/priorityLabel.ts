import type { ListPriority } from '@src/types/trips.ts';

export const priorityLabel = (t: (key: string, fallback: string) => string, priority: ListPriority): string =>
  ({
    high: t('list_priority_high', 'High'),
    medium: t('list_priority_medium', 'Medium'),
    low: t('list_priority_low', 'Low'),
  })[priority];
