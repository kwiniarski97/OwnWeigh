import { index, integer, primaryKey, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable(
  'users',
  {
    id: text().primaryKey(),
    oidcIssuer: text().notNull(),
    oidcSubject: text().notNull(),
    email: text(),
    displayName: text().notNull(),
    createdAt: integer().notNull(),
  },
  (t) => [unique('users_oidc_unique').on(t.oidcIssuer, t.oidcSubject), index('users_email_idx').on(t.email)],
);

export const records = sqliteTable(
  'records',
  {
    id: text().primaryKey(),
    entity: text().notNull(),
    ownerId: text()
      .notNull()
      .references(() => users.id),
    category: text(),
    createdAt: integer().notNull(),
    updatedAt: integer().notNull(),
    deletedAt: integer(),
    rev: integer().notNull(),
    data: text(),
  },
  (t) => [index('records_owner_rev_idx').on(t.ownerId, t.rev), index('records_owner_category_idx').on(t.ownerId, t.category)],
);

export const shares = sqliteTable('shares', {
  id: text().primaryKey(),
  ownerId: text()
    .notNull()
    .references(() => users.id),
  recipientId: text()
    .notNull()
    .references(() => users.id),
  createdAt: integer().notNull(),
  updatedAt: integer().notNull(),
  revokedAt: integer(),
});

export const shareCategories = sqliteTable(
  'share_categories',
  {
    shareId: text()
      .notNull()
      .references(() => shares.id, { onDelete: 'cascade' }),
    category: text().notNull(),
    grantedRev: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.shareId, t.category] })],
);

export const meta = sqliteTable('meta', {
  key: text().primaryKey(),
  value: text().notNull(),
});

export const schema = { users, records, shares, shareCategories, meta };
