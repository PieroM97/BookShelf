/**
 * Transactions with better-sqlite3 are synchronous: the callback given to db.transaction must not
 * await (a returned promise makes better-sqlite3 throw, and an awaited query would run after the
 * commit). Transactional code therefore uses the sync query API (.get() / .all() / .run()) on the
 * tx it is handed, and does its async work (file I/O, network, derived recomputes) before or after.
 * A db.transaction called inside another one becomes a savepoint, so helpers that open their own
 * transaction compose.
 */
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { RunResult } from 'better-sqlite3';
import type { db } from '#lib/server/db/index.ts';
import type * as schema from '#lib/server/db/schema.ts';

/** The handle db.transaction passes to its callback */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The database or an open transaction: both offer the same synchronous query API */
export type Executor = BaseSQLiteDatabase<'sync', RunResult, typeof schema>;
