import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  applyAttendance,
  attendanceKey,
  buildRoster,
  canManageMeeting,
  canReadMeeting,
  canViewMaterial,
  isCancelledMeeting,
  isRsvpOpen,
  matchesAudience,
  parseAudienceLabels,
  rsvpKey,
  validateAttendanceStatus,
  validateRsvpResponse,
} from './meeting-policy';

const activeMember = {
  id: 42,
  username: 'member42',
  fullName: 'Member Forty-Two',
  blocked: false,
  membershipCategories: [{ category: 'General Members' }],
};

function meeting(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    documentId: 'meeting-1',
    title: 'General Members call',
    startsAt: '2030-01-10T17:00:00.000Z',
    timeZone: 'America/New_York',
    audience: [{ label: 'All members' }],
    organizer: { id: 42, username: 'organizer' },
    ...overrides,
  };
}

describe('Content audience matcher', () => {
  it('reads repeatable component rows, category rows and bare labels', () => {
    assert.deepStrictEqual(
      parseAudienceLabels([
        { label: 'General Members' },
        { category: 'Board of Trustees' },
        'All members',
      ]),
      ['General Members', 'Board of Trustees', 'All members'],
    );
  });

  it('drops unknown and missing labels so malformed content cannot widen access', () => {
    assert.deepStrictEqual(
      parseAudienceLabels([
        { label: 'Everyone' },
        { label: null },
        {},
        null,
        42,
      ]),
      [],
    );
    assert.deepStrictEqual(parseAudienceLabels(undefined), []);
    assert.deepStrictEqual(parseAudienceLabels('General Members'), [
      'General Members',
    ]);
  });

  it('All members reaches every active account, including one with no category', () => {
    assert.strictEqual(
      matchesAudience({ id: 7, blocked: false, membershipCategories: [] }, [
        { label: 'All members' },
      ]),
      true,
    );
  });

  it('a category audience is the union of that category without expanding to another', () => {
    assert.strictEqual(
      matchesAudience(activeMember, [{ label: 'General Members' }]),
      true,
    );
    assert.strictEqual(
      matchesAudience(activeMember, [{ label: 'Board of Trustees' }]),
      false,
    );
    assert.strictEqual(
      matchesAudience(
        {
          ...activeMember,
          membershipCategories: [
            { category: 'General Members' },
            { category: 'Advisory Board' },
          ],
        },
        [{ label: 'Advisory Board' }, { label: 'Board of Directors' }],
      ),
      true,
    );
  });

  it('denies an inactive account and any malformed or missing audience', () => {
    assert.strictEqual(
      matchesAudience({ ...activeMember, blocked: true }, [
        { label: 'All members' },
      ]),
      false,
    );
    assert.strictEqual(matchesAudience(activeMember, []), false);
    assert.strictEqual(matchesAudience(activeMember, undefined), false);
    assert.strictEqual(
      matchesAudience(activeMember, [{ label: 'Unknown board' }]),
      false,
    );
    assert.strictEqual(
      matchesAudience(activeMember, [
        { label: 'All members' },
        { label: 'Unknown board' },
      ]),
      false,
    );
    assert.strictEqual(
      matchesAudience(null, [{ label: 'All members' }]),
      false,
    );
  });
});

describe('RSVP rules', () => {
  it('accepts Going, Tentative and Not going only', () => {
    assert.strictEqual(validateRsvpResponse('going'), 'going');
    assert.strictEqual(validateRsvpResponse('tentative'), 'tentative');
    assert.strictEqual(validateRsvpResponse('not_going'), 'not_going');
    assert.strictEqual(validateRsvpResponse('absent'), null);
    assert.strictEqual(validateRsvpResponse(undefined), null);
  });

  it('allows a response until the start and closes it once the meeting starts', () => {
    const start = Date.parse('2030-01-10T17:00:00.000Z');

    assert.strictEqual(isRsvpOpen(meeting(), new Date(start - 1)), true);
    assert.strictEqual(isRsvpOpen(meeting(), new Date(start)), false);
    assert.strictEqual(isRsvpOpen(meeting(), new Date(start + 1)), false);
  });

  it('closes responses on a cancelled meeting even before its start', () => {
    const start = Date.parse('2030-01-10T17:00:00.000Z');
    const cancelled = meeting({ cancelledAt: '2029-12-20T12:00:00.000Z' });

    assert.strictEqual(isCancelledMeeting(cancelled), true);
    assert.strictEqual(isCancelledMeeting(meeting()), false);
    assert.strictEqual(isRsvpOpen(cancelled, new Date(start - 1)), false);
  });

  it('does not use the optional RSVP deadline to block a late response', () => {
    const deadline = '2029-12-01T00:00:00.000Z';
    const start = Date.parse('2030-01-10T17:00:00.000Z');

    assert.strictEqual(
      isRsvpOpen(meeting({ rsvpDeadline: deadline }), new Date(start - 1)),
      true,
    );
  });

  it('keys one current response per member and meeting', () => {
    assert.strictEqual(rsvpKey({ id: 1 }, { id: 42 }), '1:42');
    assert.notStrictEqual(
      rsvpKey({ id: 1 }, { id: 42 }),
      rsvpKey({ id: 2 }, { id: 42 }),
    );
  });
});

describe('Attendance rules', () => {
  const otherMember = {
    id: 43,
    username: 'other',
    fullName: 'Other Member',
    blocked: false,
    membershipCategories: [{ category: 'General Members' }],
  };

  it('accepts Present and Absent as recorded attendance only', () => {
    assert.strictEqual(validateAttendanceStatus('present'), 'present');
    assert.strictEqual(validateAttendanceStatus('absent'), 'absent');
    assert.strictEqual(validateAttendanceStatus('not_recorded'), null);
    assert.strictEqual(validateAttendanceStatus('going'), null);
    assert.strictEqual(validateAttendanceStatus(undefined), null);
  });

  it('keys one attendance record per member and meeting', () => {
    assert.strictEqual(attendanceKey({ id: 1 }, { id: 42 }), '1:42');
    assert.notStrictEqual(
      attendanceKey({ id: 1 }, { id: 42 }),
      attendanceKey({ id: 2 }, { id: 42 }),
    );
  });

  it('starts every eligible member as Not recorded', () => {
    const roster = buildRoster([activeMember], [], {
      audience: [{ label: 'General Members' }],
    });

    assert.deepStrictEqual(roster, [
      {
        id: 42,
        name: 'Member Forty-Two',
        username: 'member42',
        response: null,
        respondedAt: null,
        attendance: null,
        recordedAt: null,
      },
    ]);
  });

  it('attaches explicit attendance independently of the RSVP response', () => {
    const roster = buildRoster(
      [activeMember, otherMember],
      [
        {
          meeting: { id: 1 },
          member: { id: 42 },
          response: 'not_going',
          respondedAt: '2030-01-02T00:00:00.000Z',
        },
      ],
      { audience: [{ label: 'General Members' }] },
    );

    const marked = applyAttendance(roster, [
      {
        meeting: { id: 1 },
        member: { id: 42 },
        status: 'present',
        recordedAt: '2030-01-10T18:00:00.000Z',
      },
      {
        meeting: { id: 1 },
        member: { id: 43 },
        status: 'absent',
        recordedAt: '2030-01-10T18:05:00.000Z',
      },
      {
        meeting: { id: 1 },
        member: { id: 44 },
        status: 'maybe',
        recordedAt: '2030-01-10T18:10:00.000Z',
      },
    ]);

    assert.deepStrictEqual(
      marked.map((entry) => [entry.name, entry.response, entry.attendance]),
      [
        ['Member Forty-Two', 'not_going', 'present'],
        ['Other Member', null, 'absent'],
      ],
    );
  });
});

describe('Meeting organizer scope', () => {
  it('recognizes exactly the designated organizer account', () => {
    assert.strictEqual(canManageMeeting(activeMember, meeting()), true);
    assert.strictEqual(
      canManageMeeting({ ...activeMember, id: 43 }, meeting()),
      false,
    );
    assert.strictEqual(
      canManageMeeting({ ...activeMember, blocked: true }, meeting()),
      false,
    );
    assert.strictEqual(
      canManageMeeting({ ...activeMember, id: '42' }, meeting()),
      true,
    );
  });

  it('lets a designated organizer read their own meeting even outside its audience', () => {
    const boardOrganizer = {
      ...activeMember,
      id: 7,
      membershipCategories: [{ category: 'General Members' }],
    };

    assert.strictEqual(
      canReadMeeting(
        boardOrganizer,
        meeting({
          audience: [{ label: 'Board of Trustees' }],
          organizer: { id: 7 },
        }),
      ),
      true,
    );
    assert.strictEqual(
      canReadMeeting(
        { ...boardOrganizer, id: 8 },
        meeting({
          audience: [{ label: 'Board of Trustees' }],
          organizer: { id: 7 },
        }),
      ),
      false,
    );
  });

  it('does not grant organizer tools from an administrative role or no organizer', () => {
    assert.strictEqual(
      canManageMeeting(
        { ...activeMember, id: 1 },
        meeting({ organizer: { id: 42 } }),
      ),
      false,
    );
    assert.strictEqual(
      canManageMeeting(activeMember, meeting({ organizer: null })),
      false,
    );
  });

  it('lists nonresponders as no response, never as absent', () => {
    const roster = buildRoster(
      [
        activeMember,
        {
          id: 43,
          username: 'other',
          fullName: 'Other Member',
          blocked: false,
          membershipCategories: [{ category: 'General Members' }],
        },
        {
          id: 44,
          username: 'board',
          fullName: 'Board Member',
          blocked: false,
          membershipCategories: [{ category: 'Board of Trustees' }],
        },
      ],
      [
        {
          meeting: { id: 1 },
          member: { id: 42 },
          response: 'going',
          respondedAt: '2030-01-01T00:00:00.000Z',
        },
      ],
      { audience: [{ label: 'General Members' }] },
    );

    assert.deepStrictEqual(
      roster.map((entry) => [entry.name, entry.response]),
      [
        ['Member Forty-Two', 'going'],
        ['Other Member', null],
      ],
    );
  });

  it('does not expose a response from a member who is no longer eligible', () => {
    const roster = buildRoster(
      [
        {
          id: 44,
          username: 'board',
          fullName: 'Board Member',
          blocked: false,
          membershipCategories: [{ category: 'Board of Trustees' }],
        },
      ],
      [
        {
          meeting: { id: 1 },
          member: { id: 44 },
          response: 'going',
        },
      ],
      { audience: [{ label: 'General Members' }] },
    );

    assert.deepStrictEqual(roster, []);
  });
});

describe('Meeting material access', () => {
  const trustee = {
    ...activeMember,
    membershipCategories: [{ category: 'Board of Trustees' }],
  };
  const director = {
    ...activeMember,
    membershipCategories: [{ category: 'Board of Directors' }],
  };

  const material = (
    accessLevel: string,
    audience?: unknown,
  ): Record<string, unknown> => ({ accessLevel, audience });

  it('keeps public material and legacy member-wide material visible', () => {
    assert.strictEqual(canViewMaterial(activeMember, material('public')), true);
    // A legacy `member` record with no audience meant every signed-in member,
    // which is exactly All members under the document rule.
    assert.strictEqual(canViewMaterial(activeMember, material('member')), true);
    assert.strictEqual(
      canViewMaterial(activeMember, material('member', [])),
      true,
    );
  });

  it('holds an unreviewed legacy board record out even from a board member', () => {
    assert.strictEqual(canViewMaterial(trustee, material('board_only')), false);
    assert.strictEqual(
      canViewMaterial(trustee, material('board_only', [])),
      false,
    );
  });

  it('matches an explicit Content audience on the material', () => {
    assert.strictEqual(
      canViewMaterial(
        trustee,
        material('board_only', [{ label: 'Board of Trustees' }]),
      ),
      true,
    );
    assert.strictEqual(
      canViewMaterial(
        director,
        material('board_only', [{ label: 'Board of Trustees' }]),
      ),
      false,
    );
    assert.strictEqual(
      canViewMaterial(
        director,
        material('board_only', [{ label: 'Board of Directors' }]),
      ),
      true,
    );
    assert.strictEqual(
      canViewMaterial(
        activeMember,
        material('board_only', [{ label: 'General Members' }]),
      ),
      true,
    );
  });

  it('denies a malformed audience on a restricted material instead of falling back to the legacy tier', () => {
    assert.strictEqual(
      canViewMaterial(
        activeMember,
        material('member', [{ label: 'Everyone' }]),
      ),
      false,
    );
    assert.strictEqual(
      canViewMaterial(activeMember, material('member', 'All members')),
      false,
    );
  });

  it('denies material to a deactivated account', () => {
    assert.strictEqual(
      canViewMaterial({ ...activeMember, blocked: true }, material('public')),
      false,
    );
  });
});
