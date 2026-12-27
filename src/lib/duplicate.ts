/**
 * A copy of an entry to start a new one from: everything but its identity, its
 * expense, its files and how it stands, which stay with the original.
 */
export const duplicateOf = <T extends object>(entry: T): T =>
  ({ ...entry, id: undefined, expenseId: undefined, attachmentReferences: [], status: undefined }) as unknown as T;
