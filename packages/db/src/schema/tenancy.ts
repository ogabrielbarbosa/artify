import { boolean, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'

// Espelho de supabase/migrations/20261012000001_tenancy.sql (a migration é a fonte da verdade).

export const companyRole = pgEnum('company_role', ['owner', 'admin', 'member'])

export const profile = pgTable('profile', {
  id: uuid('id').primaryKey(),
  email: text('email'),
  name: text('name'),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const company = pgTable('company', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  niche: text('niche'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // Canva: ligado quando a pessoa entra pelo app de desktop (20261130000100_canva.sql).
  canvasEnabled: boolean('canvas_enabled').notNull().default(false),
})

export const companyUser = pgTable(
  'company_user',
  {
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => profile.id, { onDelete: 'cascade' }),
    role: companyRole('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.profileId] })],
)

export const adminAccessLog = pgTable('admin_access_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminProfileId: uuid('admin_profile_id').references(() => profile.id, { onDelete: 'set null' }),
  companyId: uuid('company_id')
    .notNull()
    .references(() => company.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
