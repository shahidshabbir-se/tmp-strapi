import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  defaultDiscussionSpaces,
  ensureDefaultDiscussionSpaces,
  linkLegacyDiscussionThreads,
} from './discussions';

interface SpaceRow {
  id: number;
  documentId: string;
  slug: string;
  [key: string]: unknown;
}

interface ThreadRow {
  id: number;
  documentId: string;
  legacySpaceKey?: string | null;
  space?: unknown;
}

function fakeStrapi({
  spaces = [],
  threads = [],
}: {
  spaces?: SpaceRow[];
  threads?: ThreadRow[];
} = {}) {
  const created: Array<Record<string, unknown>> = [];
  const updates: Array<Record<string, unknown>> = [];
  const warnings: string[] = [];

  const strapi = {
    db: {
      query(uid: string) {
        if (uid === 'api::discussion-space.discussion-space') {
          return {
            findOne: async ({ where }: { where: { slug: string } }) =>
              spaces.find((space) => space.slug === where.slug) ?? null,
          };
        }
        if (uid === 'api::discussion-thread.discussion-thread') {
          return {
            findMany: async () => threads,
          };
        }
        throw new Error(`Unexpected entity: ${uid}`);
      },
    },
    documents(uid: string) {
      if (uid === 'api::discussion-space.discussion-space') {
        return {
          create: async (params: Record<string, unknown>) => {
            created.push(params);
            const data = params.data as Record<string, unknown>;
            spaces.push({
              id: spaces.length + 1,
              documentId: `space-${String(data.slug)}`,
              slug: String(data.slug),
              ...data,
            });
            return data;
          },
        };
      }
      if (uid === 'api::discussion-thread.discussion-thread') {
        return {
          update: async (params: Record<string, unknown>) => {
            updates.push(params);
            return params;
          },
        };
      }
      throw new Error(`Unexpected entity: ${uid}`);
    },
    log: {
      info() {},
      warn(message: string) {
        warnings.push(message);
      },
    },
  };

  return { strapi, created, updates, warnings, spaces };
}

describe('Default Discussion space seeding', () => {
  it('creates the five legacy spaces once, with All members mapped to the explicit policy', async () => {
    const { strapi, created } = fakeStrapi();

    await ensureDefaultDiscussionSpaces(strapi);

    assert.strictEqual(created.length, 5);
    assert.deepStrictEqual(
      created.map((entry) => (entry.data as Record<string, unknown>).slug),
      defaultDiscussionSpaces.map((space) => space.slug),
    );

    const allMembers = created.find(
      (entry) => (entry.data as Record<string, unknown>).slug === 'all-members',
    );
    assert.ok(allMembers);
    assert.strictEqual(
      (allMembers.data as Record<string, unknown>).allActiveMembers,
      true,
    );
    assert.deepStrictEqual(
      (allMembers.data as Record<string, unknown>).membershipCategories,
      [],
    );

    const general = created.find(
      (entry) =>
        (entry.data as Record<string, unknown>).slug === 'general-members',
    );
    assert.ok(general);
    assert.strictEqual(
      (general.data as Record<string, unknown>).allActiveMembers,
      false,
    );
    assert.deepStrictEqual(
      (general.data as Record<string, unknown>).membershipCategories,
      [{ category: 'General Members' }],
    );
    assert.strictEqual(created[0]?.status, 'published');
  });

  it('never overwrites an existing space, so administrator edits survive a restart', async () => {
    const { strapi, created, spaces } = fakeStrapi({
      spaces: [
        {
          id: 1,
          documentId: 'space-all',
          slug: 'all-members',
          name: 'Renamed by an administrator',
          allActiveMembers: false,
        },
      ],
    });

    await ensureDefaultDiscussionSpaces(strapi);
    await ensureDefaultDiscussionSpaces(strapi);

    assert.strictEqual(created.length, 4);
    assert.strictEqual(spaces[0]?.name, 'Renamed by an administrator');
    assert.strictEqual(spaces[0]?.allActiveMembers, false);
  });
});

describe('Legacy Discussion thread linking', () => {
  it('links an un-migrated thread to its space by documentId', async () => {
    const { strapi, updates, spaces } = fakeStrapi({
      threads: [
        { id: 1, documentId: 'thread-1', legacySpaceKey: 'general-members' },
      ],
    });
    spaces.push({
      id: 1,
      documentId: 'space-general',
      slug: 'general-members',
    });

    await linkLegacyDiscussionThreads(strapi);

    assert.deepStrictEqual(updates, [
      { documentId: 'thread-1', data: { space: 'space-general' } },
    ]);
  });

  it('skips a thread that is already linked, so moving it is not undone', async () => {
    const { strapi, updates, spaces } = fakeStrapi({
      threads: [
        {
          id: 1,
          documentId: 'thread-1',
          legacySpaceKey: 'general-members',
          space: { documentId: 'space-other', slug: 'other' },
        },
      ],
    });
    spaces.push({
      id: 1,
      documentId: 'space-general',
      slug: 'general-members',
    });

    await linkLegacyDiscussionThreads(strapi);

    assert.deepStrictEqual(updates, []);
  });

  it('leaves a thread with no legacy key alone and warns when its space is missing', async () => {
    const { strapi, updates, warnings } = fakeStrapi({
      threads: [
        { id: 1, documentId: 'thread-1' },
        { id: 2, documentId: 'thread-2', legacySpaceKey: 'deleted-space' },
      ],
    });

    await linkLegacyDiscussionThreads(strapi);

    assert.deepStrictEqual(updates, []);
    assert.strictEqual(warnings.length, 1);
    assert.match(warnings[0] ?? '', /thread-2/);
    assert.match(warnings[0] ?? '', /deleted-space/);
  });
});
