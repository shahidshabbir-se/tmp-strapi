import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CORE_MEMBER_PERMISSIONS, PUBLIC_PERMISSIONS } from '../../index';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..', '..', '..');

function schema(relativePath: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(appRoot, relativePath), 'utf8'),
  ) as Record<string, unknown>;
}

function attributes(
  record: Record<string, unknown>,
): Record<string, Record<string, unknown>> {
  return record.attributes as Record<string, Record<string, unknown>>;
}

describe('Initiative CMS schema', () => {
  it('stores a published Initiative with one sponsoring Committee and a Content audience', () => {
    const initiative = schema(
      'src/api/initiative/content-types/initiative/schema.json',
    );
    const fields = attributes(initiative);

    assert.deepStrictEqual(initiative.options, { draftAndPublish: true });
    assert.strictEqual(fields.audience?.type, 'component');
    assert.strictEqual(fields.audience?.repeatable, true);
    assert.strictEqual(fields.audience?.component, 'shared.content-audience');
    assert.strictEqual(fields.audience?.required, true);
    assert.strictEqual(fields.audience?.min, 1);
    assert.strictEqual(fields.committee?.type, 'relation');
    assert.strictEqual(fields.committee?.relation, 'manyToOne');
    assert.strictEqual(fields.committee?.target, 'api::committee.committee');
    assert.strictEqual(fields.committee?.required, true);
    assert.strictEqual(fields.purpose?.required, true);
    assert.strictEqual(fields.lead?.required, true);
    assert.strictEqual(fields.status?.required, true);
    assert.strictEqual(fields.meetings?.target, 'api::meeting.meeting');
    assert.strictEqual(
      fields.resources?.target,
      'api::private-resource.private-resource',
    );
  });

  it('stores a published Committee update with a Content audience and related entities', () => {
    const update = schema(
      'src/api/committee-update/content-types/committee-update/schema.json',
    );
    const fields = attributes(update);

    assert.deepStrictEqual(update.options, { draftAndPublish: true });
    assert.strictEqual(fields.audience?.component, 'shared.content-audience');
    assert.strictEqual(fields.audience?.required, true);
    assert.strictEqual(fields.committee?.target, 'api::committee.committee');
    assert.strictEqual(fields.committee?.required, true);
    assert.strictEqual(fields.initiative?.target, 'api::initiative.initiative');
    assert.strictEqual(fields.body?.type, 'blocks');
    assert.strictEqual(fields.body?.required, true);
    assert.strictEqual(fields.publishedOn?.type, 'date');
    assert.strictEqual(fields.meetings?.target, 'api::meeting.meeting');
    assert.strictEqual(
      fields.resources?.target,
      'api::private-resource.private-resource',
    );
  });

  it('keeps portal-only relations off the public Committee identity', () => {
    const committee = schema(
      'src/api/committee/content-types/committee/schema.json',
    );
    const fields = attributes(committee);

    for (const portalOnly of [
      'initiatives',
      'updates',
      'meetings',
      'resources',
    ]) {
      assert.strictEqual(
        portalOnly in fields,
        false,
        `public Committee schema must not expose ${portalOnly}`,
      );
    }
  });

  it('does not grant member or public REST access to portal-only content', () => {
    const memberActions = Object.values(CORE_MEMBER_PERMISSIONS).flat();
    const portalActions = memberActions.filter(
      (action) =>
        action.startsWith('api::initiative') ||
        action.startsWith('api::committee-update'),
    );
    const publicPortalActions = PUBLIC_PERMISSIONS.filter(
      (action) =>
        action.startsWith('api::initiative') ||
        action.startsWith('api::committee-update'),
    );

    // Publishing stays in the Strapi Admin Panel; an Officer title does not add
    // a REST permission. The website reads with its server-side read token.
    assert.deepStrictEqual(portalActions, []);
    assert.deepStrictEqual(publicPortalActions, []);
  });
});
