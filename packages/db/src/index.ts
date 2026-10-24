import type * as schemaTypes from './schema/index.js'

export { createServiceDb, createSql, withUser, type Sql, type SqlOptions, type Tx, type TxSql } from './client.js'
export * as schema from './schema/index.js'

/** Origem de uma linha criada (`account`, `subreddit`, `pipeline_card`, `job`), derivada do enum do banco. */
export type Origin = (typeof schemaTypes.origin.enumValues)[number]

/** H — ação gravada em `card_activity`. */
export type CardActivityAction = (typeof schemaTypes.CARD_ACTIVITY_ACTIONS)[number]

/** Rede social de uma conta, post ou card, derivada do enum do banco. */
export type Platform = (typeof schemaTypes.platform.enumValues)[number]
