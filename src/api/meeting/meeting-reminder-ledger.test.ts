import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DELIVERY_TABLE,
  DELIVERY_UNIQUE_INDEX,
  ensureMeetingReminderDeliveryUniqueKey,
} from './meeting-reminder-runtime';

interface LedgerRow {
  id: number;
  delivery_key: string;
  status?: string | null;
  sent_at?: number | null;
}

function fakeConnection(
  rows: LedgerRow[],
  options: { hasIndex?: boolean } = {},
) {
  const rawSql: string[] = [];
  const info: string[] = [];
  const errors: unknown[] = [];
  let indexExists = options.hasIndex === true;

  function builder() {
    const state: {
      where: Record<string, unknown>;
      not: Record<string, unknown> | null;
    } = { where: {}, not: null };

    const api = {
      select: () => api,
      where: (condition: Record<string, unknown>) => {
        Object.assign(state.where, condition);
        return api;
      },
      whereNotNull: () => api,
      whereNot: (condition: Record<string, unknown>) => {
        state.not = condition;
        return api;
      },
      groupBy: () => api,
      havingRaw: () => api,
      orderByRaw: () => api,
      orderBy: () => api,
      then: (resolve: (value: unknown[]) => void) => {
        const counts = new Map<string, number>();
        for (const row of rows) {
          counts.set(row.delivery_key, (counts.get(row.delivery_key) ?? 0) + 1);
        }
        resolve(
          [...counts]
            .filter(([, count]) => count > 1)
            .map(([deliveryKey]) => ({ delivery_key: deliveryKey })),
        );
      },
      first: async () => {
        const key = state.where.delivery_key;
        const matches = rows
          .filter((row) => row.delivery_key === key)
          .sort(
            (a, b) =>
              (a.status === null ||
              a.status === undefined ||
              a.status === 'sent' ||
              a.sent_at
                ? 0
                : 1) -
                (b.status === null ||
                b.status === undefined ||
                b.status === 'sent' ||
                b.sent_at
                  ? 0
                  : 1) || a.id - b.id,
          );
        return matches[0];
      },
      del: async () => {
        const key = state.where.delivery_key;
        const keep = state.not?.id;
        let deleted = 0;
        for (let index = rows.length - 1; index >= 0; index -= 1) {
          const row = rows[index];
          if (row && row.delivery_key === key && row.id !== keep) {
            rows.splice(index, 1);
            deleted += 1;
          }
        }
        return deleted;
      },
    };

    return api;
  }

  const connection = Object.assign(
    (table: string) => {
      assert.strictEqual(table, DELIVERY_TABLE);
      return builder();
    },
    {
      raw: async (sql: string) => {
        rawSql.push(sql);
        if (sql.includes(DELIVERY_UNIQUE_INDEX)) indexExists = true;
      },
      schema: {
        hasTable: async (table: string) => table === DELIVERY_TABLE,
        hasIndex: async (table: string, indexName: string) =>
          table === DELIVERY_TABLE &&
          indexName === DELIVERY_UNIQUE_INDEX &&
          indexExists,
      },
    },
  );

  return {
    connection,
    rawSql,
    info,
    errors,
    get indexExists() {
      return indexExists;
    },
    strapi: {
      db: { connection, query: () => ({}) },
      log: {
        info: (message: string) => info.push(message),
        error: (...args: unknown[]) => errors.push(args),
      },
    } as unknown as Parameters<
      typeof ensureMeetingReminderDeliveryUniqueKey
    >[0],
  };
}

describe('Meeting reminder delivery ledger unique key', () => {
  it('fails closed on duplicate keys, changing no rows and creating no index', async () => {
    const rows: LedgerRow[] = [
      { id: 1, delivery_key: 'logical-a', status: null, sent_at: 1 },
      { id: 2, delivery_key: 'logical-a', status: 'sent', sent_at: 2 },
      { id: 3, delivery_key: 'logical-b', status: null, sent_at: 3 },
    ];
    const fake = fakeConnection(rows);

    const ready = await ensureMeetingReminderDeliveryUniqueKey(fake.strapi);

    assert.strictEqual(ready, false);
    // Nothing is deleted or rewritten: the operator decides which row is true.
    assert.deepStrictEqual(rows, [
      { id: 1, delivery_key: 'logical-a', status: null, sent_at: 1 },
      { id: 2, delivery_key: 'logical-a', status: 'sent', sent_at: 2 },
      { id: 3, delivery_key: 'logical-b', status: null, sent_at: 3 },
    ]);
    assert.strictEqual(fake.indexExists, false);
    assert.deepStrictEqual(fake.rawSql, []);
    const errors = fake.errors.flat().join(' ');
    assert.match(errors, /duplicate delivery key/);
    assert.match(errors, /logical-a/);
    assert.match(errors, /No ledger rows were changed/);
    assert.match(errors, /Back up the table/);
  });

  it('creates the real unique index when every key is already unique', async () => {
    const rows: LedgerRow[] = [
      { id: 1, delivery_key: 'logical-a', status: 'sent', sent_at: 1 },
      { id: 3, delivery_key: 'logical-b', status: null, sent_at: 3 },
    ];
    const fake = fakeConnection(rows);

    const ready = await ensureMeetingReminderDeliveryUniqueKey(fake.strapi);

    assert.strictEqual(ready, true);
    assert.strictEqual(fake.indexExists, true);
    assert.ok(
      fake.rawSql.some((sql) =>
        sql.includes(
          `CREATE UNIQUE INDEX IF NOT EXISTS ${DELIVERY_UNIQUE_INDEX}`,
        ),
      ),
    );
    assert.deepStrictEqual(fake.errors, []);
  });

  it('does not rewrite rows when the unique index already exists', async () => {
    const rows: LedgerRow[] = [
      { id: 1, delivery_key: 'logical-a', status: null, sent_at: 1 },
    ];
    const fake = fakeConnection(rows, { hasIndex: true });

    const ready = await ensureMeetingReminderDeliveryUniqueKey(fake.strapi);

    assert.strictEqual(ready, true);
    assert.deepStrictEqual(rows, [
      { id: 1, delivery_key: 'logical-a', status: null, sent_at: 1 },
    ]);
    assert.deepStrictEqual(fake.rawSql, []);
  });
});
