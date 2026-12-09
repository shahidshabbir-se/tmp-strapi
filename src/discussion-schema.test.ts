import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import READ_STATE_SCHEMA from './api/discussion-read-state/content-types/discussion-read-state/schema.json';
import REPLY_SCHEMA from './api/discussion-reply/content-types/discussion-reply/schema.json';
import SPACE_SCHEMA from './api/discussion-space/content-types/discussion-space/schema.json';
import THREAD_SCHEMA from './api/discussion-thread/content-types/discussion-thread/schema.json';
import {
  CORE_MEMBER_PERMISSIONS,
  DISCUSSION_ACTIONS_TO_REVOKE,
  PUBLIC_PERMISSIONS,
} from './index';
import { defaultDiscussionSpaces } from './seeds/discussions';

describe('Discussion space content model', () => {
  it('is a publishable CMS content type with a stable URL key', () => {
    assert.strictEqual(SPACE_SCHEMA.kind, 'collectionType');
    assert.strictEqual(SPACE_SCHEMA.options.draftAndPublish, true);
    assert.strictEqual(SPACE_SCHEMA.attributes.name.type, 'string');
    assert.strictEqual(SPACE_SCHEMA.attributes.name.required, true);
    assert.strictEqual(SPACE_SCHEMA.attributes.slug.type, 'uid');
    assert.strictEqual(SPACE_SCHEMA.attributes.slug.targetField, 'name');
    assert.strictEqual(SPACE_SCHEMA.attributes.sortOrder.type, 'integer');
  });

  it('stores additive access criteria as a category component plus account relations', () => {
    assert.strictEqual(
      SPACE_SCHEMA.attributes.membershipCategories.type,
      'component',
    );
    assert.strictEqual(
      SPACE_SCHEMA.attributes.membershipCategories.component,
      'membership.category',
    );
    assert.strictEqual(
      SPACE_SCHEMA.attributes.membershipCategories.repeatable,
      true,
    );
    assert.strictEqual(
      SPACE_SCHEMA.attributes.selectedAccounts.type,
      'relation',
    );
    assert.strictEqual(
      SPACE_SCHEMA.attributes.selectedAccounts.relation,
      'manyToMany',
    );
    assert.strictEqual(
      SPACE_SCHEMA.attributes.selectedAccounts.target,
      'plugin::users-permissions.user',
    );
    assert.strictEqual(
      SPACE_SCHEMA.attributes.allActiveMembers.type,
      'boolean',
    );
    assert.strictEqual(SPACE_SCHEMA.attributes.allActiveMembers.default, false);
  });

  it('seeds the five existing spaces by slug and maps All members to the explicit policy', () => {
    assert.deepStrictEqual(
      defaultDiscussionSpaces.map((space) => space.slug),
      [
        'all-members',
        'board-of-trustees',
        'advisory-board',
        'board-of-directors',
        'general-members',
      ],
    );

    const allMembers = defaultDiscussionSpaces.find(
      (space) => space.slug === 'all-members',
    );
    assert.strictEqual(allMembers?.allActiveMembers, true);
    assert.deepStrictEqual(allMembers?.categories, []);

    for (const category of [
      'Board of Trustees',
      'Advisory Board',
      'Board of Directors',
      'General Members',
    ]) {
      const seeded = defaultDiscussionSpaces.find(
        (space) => space.categories[0] === category,
      );
      assert.ok(seeded, `${category} keeps its space`);
      assert.strictEqual(
        seeded.allActiveMembers,
        false,
        `${category} is not All members`,
      );
    }

    const general = defaultDiscussionSpaces.find(
      (space) => space.slug === 'general-members',
    );
    assert.deepStrictEqual(general?.categories, ['General Members']);
    assert.strictEqual(general?.allActiveMembers, false);
  });
});

describe('Discussion content model', () => {
  it('relates threads to a published space instead of a fixed enumeration', () => {
    assert.strictEqual(THREAD_SCHEMA.kind, 'collectionType');
    assert.strictEqual(THREAD_SCHEMA.options.draftAndPublish, false);
    assert.strictEqual(THREAD_SCHEMA.attributes.space.type, 'relation');
    assert.strictEqual(THREAD_SCHEMA.attributes.space.relation, 'manyToOne');
    assert.strictEqual(
      THREAD_SCHEMA.attributes.space.target,
      'api::discussion-space.discussion-space',
    );
    assert.strictEqual(
      THREAD_SCHEMA.attributes.space.enum,
      undefined,
      'threads no longer store a fixed space key',
    );
    assert.strictEqual(
      THREAD_SCHEMA.attributes.legacySpaceKey.type,
      'string',
      'the migration keeps the old key until every thread is linked',
    );
    assert.strictEqual(
      THREAD_SCHEMA.attributes.author.target,
      'plugin::users-permissions.user',
    );
    assert.strictEqual(REPLY_SCHEMA.options.draftAndPublish, false);
    assert.strictEqual(
      REPLY_SCHEMA.attributes.thread.target,
      'api::discussion-thread.discussion-thread',
    );
  });

  it('stores unread state per member and thread, not in an email preference', () => {
    assert.strictEqual(READ_STATE_SCHEMA.options.draftAndPublish, false);
    assert.strictEqual(
      READ_STATE_SCHEMA.attributes.user.target,
      'plugin::users-permissions.user',
    );
    assert.strictEqual(
      READ_STATE_SCHEMA.attributes.thread.target,
      'api::discussion-thread.discussion-thread',
    );
    assert.strictEqual(
      READ_STATE_SCHEMA.attributes.lastReadAt.type,
      'datetime',
    );
  });

  it('does not expose discussion endpoints to public or member roles', () => {
    const granted = [
      ...Object.values(CORE_MEMBER_PERMISSIONS).flat(),
      ...PUBLIC_PERMISSIONS,
    ];

    for (const action of granted) {
      assert.strictEqual(
        action.includes('discussion'),
        false,
        `${action} must stay behind the Next.js policy`,
      );
    }
  });

  it('revokes stale discussion grants from member-facing and public roles', () => {
    for (const uid of [
      'api::discussion-space.discussion-space',
      'api::discussion-thread.discussion-thread',
      'api::discussion-reply.discussion-reply',
      'api::discussion-read-state.discussion-read-state',
    ]) {
      for (const action of ['find', 'findOne', 'create', 'update', 'delete']) {
        assert.ok(
          DISCUSSION_ACTIONS_TO_REVOKE.includes(`${uid}.${action}`),
          `${uid}.${action} must be revoked`,
        );
      }
    }
  });
});
