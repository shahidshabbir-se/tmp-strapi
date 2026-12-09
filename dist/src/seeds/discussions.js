"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.linkLegacyDiscussionThreads = exports.ensureDefaultDiscussionSpaces = exports.defaultDiscussionSpaces = void 0;
exports.defaultDiscussionSpaces = [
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
        description: 'Discussion for members affiliated with the Board of Trustees.',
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
        description: 'Discussion for members affiliated with the Board of Directors.',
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
/** Create any missing legacy space. Existing records are left untouched. */
async function ensureDefaultDiscussionSpaces(strapi) {
    var _a, _b, _c, _d, _e, _f;
    const context = strapi;
    const documents = (_a = context.documents) === null || _a === void 0 ? void 0 : _a.call(context, 'api::discussion-space.discussion-space');
    if (!((_b = context.db) === null || _b === void 0 ? void 0 : _b.query) || !(documents === null || documents === void 0 ? void 0 : documents.create)) {
        (_d = (_c = context.log) === null || _c === void 0 ? void 0 : _c.warn) === null || _d === void 0 ? void 0 : _d.call(_c, '[Seed] Discussion spaces were not ensured: the content type is unavailable');
        return;
    }
    const query = context.db.query('api::discussion-space.discussion-space');
    for (const seed of exports.defaultDiscussionSpaces) {
        const existing = await query.findOne({ where: { slug: seed.slug } });
        if (existing)
            continue;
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
        (_f = (_e = context.log) === null || _e === void 0 ? void 0 : _e.info) === null || _f === void 0 ? void 0 : _f.call(_e, `[Seed] Created discussion space "${seed.slug}"`);
    }
}
exports.ensureDefaultDiscussionSpaces = ensureDefaultDiscussionSpaces;
/**
 * Link every thread that still carries the pre-relation key to its space.
 *
 * This is idempotent and runs on every start: a thread that already has a
 * relation is skipped, so an administrator can move a thread and the next boot
 * will not undo it. A missing space is logged and left unlinked rather than
 * guessed at.
 */
async function linkLegacyDiscussionThreads(strapi) {
    var _a, _b, _c, _d;
    const context = strapi;
    const threadDocuments = (_a = context.documents) === null || _a === void 0 ? void 0 : _a.call(context, 'api::discussion-thread.discussion-thread');
    if (!((_b = context.db) === null || _b === void 0 ? void 0 : _b.query) || !(threadDocuments === null || threadDocuments === void 0 ? void 0 : threadDocuments.update)) {
        return;
    }
    const threadQuery = context.db.query('api::discussion-thread.discussion-thread');
    const spaceQuery = context.db.query('api::discussion-space.discussion-space');
    const rows = (await threadQuery.findMany({
        fields: ['id', 'documentId', 'legacySpaceKey'],
        populate: { space: true },
        limit: 10000,
    }));
    for (const row of rows) {
        if (row.space)
            continue;
        const key = typeof row.legacySpaceKey === 'string' ? row.legacySpaceKey.trim() : '';
        if (!key || !row.documentId)
            continue;
        const space = (await spaceQuery.findOne({
            where: { slug: key },
        }));
        if (!(space === null || space === void 0 ? void 0 : space.documentId)) {
            (_d = (_c = context.log) === null || _c === void 0 ? void 0 : _c.warn) === null || _d === void 0 ? void 0 : _d.call(_c, `[Seed] Discussion thread ${row.documentId} keeps legacy space "${key}", but no Discussion space with that slug exists`);
            continue;
        }
        await threadDocuments.update({
            documentId: row.documentId,
            data: { space: space.documentId },
        });
    }
}
exports.linkLegacyDiscussionThreads = linkLegacyDiscussionThreads;
