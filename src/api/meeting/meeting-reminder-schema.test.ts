import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..', '..', '..');

function schema(relativePath: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(appRoot, relativePath), 'utf8'),
  ) as Record<string, unknown>;
}

describe('Meeting reminder CMS schema', () => {
  it('can mark a published meeting cancelled without deleting its history', () => {
    const meeting = schema('src/api/meeting/content-types/meeting/schema.json');
    const attributes = meeting.attributes as Record<
      string,
      Record<string, unknown>
    >;

    assert.strictEqual(attributes.cancelledAt?.type, 'datetime');
    assert.strictEqual(attributes.cancelledAt?.required, undefined);
  });

  it('stores one delivery ledger row per meeting, member and schedule', () => {
    const delivery = schema(
      'src/api/meeting-reminder-delivery/content-types/meeting-reminder-delivery/schema.json',
    );
    const attributes = delivery.attributes as Record<
      string,
      Record<string, unknown>
    >;

    assert.strictEqual(delivery.options?.draftAndPublish, false);
    assert.strictEqual(attributes.deliveryKey?.type, 'string');
    assert.strictEqual(attributes.deliveryKey?.required, true);
    assert.strictEqual(attributes.deliveryKey?.unique, true);
    assert.strictEqual(attributes.meetingDocumentId?.type, 'string');
    assert.strictEqual(attributes.memberId?.type, 'string');
    assert.deepStrictEqual(attributes.kind?.enum, [
      'rsvp_nudge',
      'meeting_reminder',
    ]);
    assert.strictEqual(attributes.scheduledFor?.type, 'datetime');
    assert.strictEqual(attributes.sentAt?.type, 'datetime');
    assert.strictEqual(attributes.sentAt?.required, undefined);
    assert.deepStrictEqual(attributes.status?.enum, [
      'claimed',
      'sent',
      'failed',
      'unknown',
    ]);
    assert.strictEqual(attributes.claimedAt?.type, 'datetime');
    assert.strictEqual(attributes.attemptId?.type, 'string');
    assert.strictEqual(attributes.failedAt?.type, 'datetime');
    assert.deepStrictEqual(attributes.failureKind?.enum, [
      'definitive',
      'unknown',
    ]);
    assert.strictEqual(attributes.lastError?.type, 'text');
    assert.strictEqual(attributes.recipient?.type, 'email');
  });

  it('keeps a missing status compatible with rows delivered before claims', () => {
    const delivery = schema(
      'src/api/meeting-reminder-delivery/content-types/meeting-reminder-delivery/schema.json',
    );
    const attributes = delivery.attributes as Record<
      string,
      Record<string, unknown>
    >;

    // Live rows written by the previous release have sentAt and no status.
    // The schema adds status as optional, so the sync does not rewrite or
    // reject those delivered rows.
    assert.strictEqual(attributes.status?.required, undefined);
    assert.strictEqual(attributes.claimedAt?.required, undefined);
  });
});
