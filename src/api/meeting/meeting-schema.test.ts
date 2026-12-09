import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CORE_MEMBER_PERMISSIONS, PUBLIC_PERMISSIONS } from '../../index';
import { MEETING_POPULATE } from './meeting-store';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..', '..', '..');

function schema(relativePath: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(appRoot, relativePath), 'utf8'),
  ) as Record<string, unknown>;
}

describe('Meeting CMS schema', () => {
  it('stores a published meeting with a shared Content audience and designated organizer', () => {
    const meeting = schema('src/api/meeting/content-types/meeting/schema.json');
    const attributes = meeting.attributes as Record<
      string,
      Record<string, unknown>
    >;

    assert.deepStrictEqual(meeting.options, { draftAndPublish: true });
    assert.strictEqual(attributes.audience?.type, 'component');
    assert.strictEqual(attributes.audience?.repeatable, true);
    assert.strictEqual(
      attributes.audience?.component,
      'shared.content-audience',
    );
    assert.strictEqual(
      attributes.organizer?.target,
      'plugin::users-permissions.user',
    );
    assert.strictEqual(attributes.startsAt?.required, true);
    assert.strictEqual(attributes.timeZone?.required, true);
    assert.ok(attributes.rsvpDeadline);
    assert.ok(attributes.location);
    assert.ok(attributes.joinUrl);
    assert.ok(attributes.agenda);
    assert.strictEqual(
      attributes.materials?.target,
      'api::private-resource.private-resource',
    );

    // Attendance is a separate slice; a meeting must not grow an inferred record.
    assert.strictEqual('attendance' in attributes, false);
    assert.strictEqual('attendees' in attributes, false);
  });

  it('keeps one current RSVP per member and meeting with no attendance field', () => {
    const rsvp = schema(
      'src/api/meeting-rsvp/content-types/meeting-rsvp/schema.json',
    );
    const attributes = rsvp.attributes as Record<
      string,
      Record<string, unknown>
    >;

    assert.strictEqual(attributes.rsvpKey?.unique, true);
    assert.strictEqual(attributes.meeting?.target, 'api::meeting.meeting');
    assert.strictEqual(
      attributes.member?.target,
      'plugin::users-permissions.user',
    );
    assert.deepStrictEqual(attributes.response?.enum, [
      'going',
      'tentative',
      'not_going',
    ]);
    assert.strictEqual('attendance' in attributes, false);
  });

  it('stores attendance as its own record, never as an RSVP projection', () => {
    const attendance = schema(
      'src/api/meeting-attendance/content-types/meeting-attendance/schema.json',
    );
    const attributes = attendance.attributes as Record<
      string,
      Record<string, unknown>
    >;

    assert.deepStrictEqual(attendance.options, { draftAndPublish: false });
    assert.strictEqual(attributes.attendanceKey?.unique, true);
    assert.strictEqual(attributes.meeting?.target, 'api::meeting.meeting');
    assert.strictEqual(
      attributes.member?.target,
      'plugin::users-permissions.user',
    );
    assert.deepStrictEqual(attributes.status?.enum, ['present', 'absent']);
    assert.strictEqual(attributes.recordedAt?.required, true);

    // Attendance is not a response and never derives from one.
    assert.strictEqual('response' in attributes, false);
    assert.strictEqual('rsvp' in attributes, false);
    assert.strictEqual('rsvpKey' in attributes, false);
  });

  it('grants only the organizer-gated attendance action to signed-in roles', () => {
    for (const permissions of Object.values(CORE_MEMBER_PERMISSIONS)) {
      assert.strictEqual(
        permissions.includes('api::meeting.meeting.recordAttendance'),
        true,
      );
      assert.strictEqual(
        permissions.includes('api::meeting-attendance.meeting-attendance.find'),
        false,
      );
    }

    assert.strictEqual(
      PUBLIC_PERMISSIONS.includes('api::meeting.meeting.recordAttendance'),
      false,
    );
  });

  it('populates each material’s own audience and file metadata', () => {
    // The document service rejects the REST array-with-object populate shape at
    // runtime (ValidationError: Invalid key 2), so the shared seam uses the
    // object form while still populating each material's own audience and file.
    assert.deepStrictEqual(MEETING_POPULATE, {
      audience: true,
      organizer: true,
      materials: { populate: ['audience', 'file'] },
    });
  });

  it('persists the shared audience labels including the special All members value', () => {
    const component = schema('src/components/shared/content-audience.json');
    const attributes = component.attributes as Record<
      string,
      Record<string, unknown>
    >;

    assert.deepStrictEqual(attributes.label?.enum, [
      'All members',
      'Board of Trustees',
      'Advisory Board',
      'Board of Directors',
      'General Members',
    ]);
  });
});
