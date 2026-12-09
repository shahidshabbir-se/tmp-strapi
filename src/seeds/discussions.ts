/**
 * The five Discussion spaces that existed before spaces became CMS records.
 *
 * They are created idempotently by slug and never overwritten, so an
 * administrator can rename, describe, reorder, unpublish, or change the access
 * criteria of an existing space. `All members` is mapped to the explicit
 * `allActiveMembers` policy; every other legacy space keeps its one Membership
 * category. `General Members` is never treated as `All members`.
 */
export interface DiscussionSpaceSeed {
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  allActiveMembers: boolean;
  categories: string[];
}

export const defaultDiscussionSpaces: DiscussionSpaceSeed[] = [
  {
    slug: 'all-members',
    name: 'All members',
    description: 'Conversations for every active member of the center.',
    sortOrder: 0,
    allActiveMembers: true,
    categories: [],
  },
  {
    slug: 'board-of-trustees',
    name: 'Board of Trustees',
    description:
      'Discussion for members affiliated with the Board of Trustees.',
    sortOrder: 1,
    allActiveMembers: false,
    categories: ['Board of Trustees'],
  },
  {
    slug: 'advisory-board',
    name: 'Advisory Board',
    description: 'Discussion for members affiliated with the Advisory Board.',
    sortOrder: 2,
    allActiveMembers: false,
    categories: ['Advisory Board'],
  },
  {
    slug: 'board-of-directors',
    name: 'Board of Directors',
    description:
      'Discussion for members affiliated with the Board of Directors.',
    sortOrder: 3,
    allActiveMembers: false,
    categories: ['Board of Directors'],
  },
  {
    slug: 'general-members',
    name: 'General Members',
    description: 'Discussion for members affiliated with General Members.',
    sortOrder: 4,
    allActiveMembers: false,
    categories: ['General Members'],
  },
];

interface DiscussionSpaceRow {
  id?: number | string;
  documentId?: string;
  slug?: string | null;
}

interface DiscussionThreadRow {
  id?: number | string;
  documentId?: string;
  legacySpaceKey?: string | null;
  space?: DiscussionSpaceRow | null;
}

interface StrapiDiscussionSeedContext {
  db?: {
    query?: (uid: string) => {
      findOne?: (params: {
        where: Record<string, unknown>;
      }) => Promise<Record<string, unknown> | null>;
      findMany?: (params: {
        fields?: string[];
        populate?: Record<string, unknown> | string[];
        limit?: number;
      }) => Promise<Record<string, unknown>[]>;
    };
  };
  documents?: (uid: string) => {
    create?: (params: {
      data: Record<string, unknown>;
      status?: 'draft' | 'published';
    }) => Promise<Record<string, unknown> | null>;
    update?: (params: {
      documentId: string;
      data: Record<string, unknown>;
    }) => Promise<Record<string, unknown> | null>;
  };
  log?: {
    info?: (...args: unknown[]) => void;
    warn?: (...args: unknown[]) => void;
  };
}

/** Create any missing legacy space. Existing records are left untouched. */
export async function ensureDefaultDiscussionSpaces(
  strapi: unknown,
): Promise<void> {
  const context = strapi as StrapiDiscussionSeedContext;
  const documents = context.documents?.(
    'api::discussion-space.discussion-space',
  );

  if (!context.db?.query || !documents?.create) {
    context.log?.warn?.(
      '[Seed] Discussion spaces were not ensured: the content type is unavailable',
    );
    return;
  }

  const query = context.db.query('api::discussion-space.discussion-space');

  for (const seed of defaultDiscussionSpaces) {
    const existing = await query.findOne({ where: { slug: seed.slug } });
    if (existing) continue;

    await documents.create({
      data: {
        name: seed.name,
        slug: seed.slug,
        description: seed.description,
        sortOrder: seed.sortOrder,
        allActiveMembers: seed.allActiveMembers,
        // Membership categories are components; the documents service saves
        // them, the raw query layer would treat the rows as relation ids.
        membershipCategories: seed.categories.map((category) => ({
          category,
        })),
      },
      status: 'published',
    });
    context.log?.info?.(`[Seed] Created discussion space "${seed.slug}"`);
  }
}

/**
 * Link every thread that still carries the pre-relation key to its space.
 *
 * This is idempotent and runs on every start: a thread that already has a
 * relation is skipped, so an administrator can move a thread and the next boot
 * will not undo it. A missing space is logged and left unlinked rather than
 * guessed at.
 */
export async function linkLegacyDiscussionThreads(
  strapi: unknown,
): Promise<void> {
  const context = strapi as StrapiDiscussionSeedContext;
  const threadDocuments = context.documents?.(
    'api::discussion-thread.discussion-thread',
  );

  if (!context.db?.query || !threadDocuments?.update) {
    return;
  }

  const threadQuery = context.db.query(
    'api::discussion-thread.discussion-thread',
  );
  const spaceQuery = context.db.query('api::discussion-space.discussion-space');

  const rows = (await threadQuery.findMany({
    fields: ['id', 'documentId', 'legacySpaceKey'],
    populate: { space: true },
    limit: 10000,
  })) as DiscussionThreadRow[];

  for (const row of rows) {
    if (row.space) continue;

    const key =
      typeof row.legacySpaceKey === 'string' ? row.legacySpaceKey.trim() : '';
    if (!key || !row.documentId) continue;

    const space = (await spaceQuery.findOne({
      where: { slug: key },
    })) as DiscussionSpaceRow | null;

    if (!space?.documentId) {
      context.log?.warn?.(
        `[Seed] Discussion thread ${row.documentId} keeps legacy space "${key}", but no Discussion space with that slug exists`,
      );
      continue;
    }

    await threadDocuments.update({
      documentId: row.documentId,
      data: { space: space.documentId },
    });
  }
}
