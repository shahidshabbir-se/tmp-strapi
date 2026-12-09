import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import rsvpController from '../meeting-rsvp/controllers/meeting-rsvp';
import meetingController, {
  type StrapiControllerContext,
} from './controllers/meeting';
import type { MeetingStore } from './meeting-store';

interface FakeMember {
  id: number | string;
  username: string;
  fullName?: string;
  blocked?: boolean;
  membershipCategories: Array<{ category: string }>;
}

interface FakeMeeting {
  id: number;
  documentId: string;
  title: string;
  startsAt: string;
  timeZone: string;
  publishedAt: string;
  cancelledAt?: string | null;
  audience: Array<{ label: string }>;
  organizer: { id: number | string; username: string } | null;
  materials?: unknown[];
}

interface FakeRsvp {
  id: number;
  rsvpKey: string;
  meeting: number;
  member: number | string;
  response: string;
  respondedAt: string;
}

interface FakeAttendance {
  id: number;
  attendanceKey: string;
  meeting: number;
  member: number | string;
  status: string;
  recordedAt: string;
}

const member: FakeMember = {
  id: 42,
  username: 'member42',
  fullName: 'Member Forty-Two',
  blocked: false,
  membershipCategories: [{ category: 'General Members' }],
};

const organizer: FakeMember = {
  id: 7,
  username: 'organizer',
  fullName: 'Meeting Organizer',
  blocked: false,
  membershipCategories: [{ category: 'General Members' }],
};

const boardMember: FakeMember = {
  id: 8,
  username: 'trustee',
  fullName: 'Trustee Member',
  blocked: false,
  membershipCategories: [{ category: 'Board of Trustees' }],
};

const generalMeeting: FakeMeeting = {
  id: 1,
  documentId: 'general-meeting',
  title: 'General Members call',
  startsAt: '2030-01-10T17:00:00.000Z',
  timeZone: 'America/New_York',
  publishedAt: '2029-12-01T00:00:00.000Z',
  audience: [{ label: 'General Members' }],
  organizer: { id: 7, username: 'organizer' },
  materials: [],
};

const boardMeeting: FakeMeeting = {
  id: 2,
  documentId: 'board-meeting',
  title: 'Board strategy session',
  startsAt: '2030-02-10T17:00:00.000Z',
  timeZone: 'America/New_York',
  publishedAt: '2029-12-01T00:00:00.000Z',
  audience: [{ label: 'Board of Trustees' }],
  organizer: { id: 8, username: 'trustee' },
  materials: [],
};

function makeStore(options: {
  meetings: FakeMeeting[];
  members?: FakeMember[];
  currentUser?: FakeMember | null;
  rsvps?: FakeRsvp[];
  attendance?: FakeAttendance[];
}) {
  const members = options.members ?? [member, organizer, boardMember];
  const rsvps = options.rsvps ?? [];
  const attendance = options.attendance ?? [];
  let nextRsvpId = 100;
  let nextAttendanceId = 200;

  const store: MeetingStore = {
    documents: (uid: string) => {
      assert.strictEqual(uid, 'api::meeting.meeting');
      return {
        findMany: async () => options.meetings,
        findOne: async ({ documentId }) =>
          options.meetings.find(
            (meeting) => meeting.documentId === documentId,
          ) ?? null,
      };
    },
    db: {
      query: (uid: string) => {
        if (uid === 'plugin::users-permissions.user') {
          return {
            findOne: async ({ where }) => {
              const id = (where as { id?: unknown }).id;
              return (
                members.find((user) => String(user.id) === String(id)) ?? null
              );
            },
            findMany: async () => members.filter((user) => !user.blocked),
          };
        }

        if (uid === 'api::meeting-rsvp.meeting-rsvp') {
          return {
            findOne: async ({ where }) => {
              const condition = where as {
                rsvpKey?: string;
                meeting?: unknown;
                member?: unknown;
              };
              return (
                rsvps.find(
                  (rsvp) =>
                    (condition.rsvpKey === undefined ||
                      rsvp.rsvpKey === condition.rsvpKey) &&
                    (condition.meeting === undefined ||
                      String(rsvp.meeting) === String(condition.meeting)) &&
                    (condition.member === undefined ||
                      String(rsvp.member) === String(condition.member)),
                ) ?? null
              );
            },
            findMany: async ({ where }) => {
              const condition = where as {
                member?: unknown;
                meeting?: unknown;
              };
              return rsvps.filter(
                (rsvp) =>
                  (condition.member === undefined ||
                    String(rsvp.member) === String(condition.member)) &&
                  (condition.meeting === undefined ||
                    String(rsvp.meeting) === String(condition.meeting)),
              );
            },
            create: async ({ data }) => {
              const record = data as Omit<FakeRsvp, 'id'>;
              const created = { id: nextRsvpId++, ...record };
              rsvps.push(created);
              return created;
            },
            update: async ({ where, data }) => {
              const id = (where as { id?: unknown }).id;
              const record = rsvps.find(
                (rsvp) => String(rsvp.id) === String(id),
              );
              if (!record) return null;
              Object.assign(record, data);
              return record;
            },
          };
        }

        assert.strictEqual(uid, 'api::meeting-attendance.meeting-attendance');
        return {
          findOne: async ({ where }) => {
            const condition = where as {
              attendanceKey?: string;
              meeting?: unknown;
              member?: unknown;
            };
            return (
              attendance.find(
                (record) =>
                  (condition.attendanceKey === undefined ||
                    record.attendanceKey === condition.attendanceKey) &&
                  (condition.meeting === undefined ||
                    String(record.meeting) === String(condition.meeting)) &&
                  (condition.member === undefined ||
                    String(record.member) === String(condition.member)),
              ) ?? null
            );
          },
          findMany: async ({ where }) => {
            const condition = where as {
              member?: unknown;
              meeting?: unknown;
            };
            return attendance.filter(
              (record) =>
                (condition.member === undefined ||
                  String(record.member) === String(condition.member)) &&
                (condition.meeting === undefined ||
                  String(record.meeting) === String(condition.meeting)),
            );
          },
          create: async ({ data }) => {
            const record = data as Omit<FakeAttendance, 'id'>;
            const created = { id: nextAttendanceId++, ...record };
            attendance.push(created);
            return created;
          },
          update: async ({ where, data }) => {
            const id = (where as { id?: unknown }).id;
            const record = attendance.find(
              (entry) => String(entry.id) === String(id),
            );
            if (!record) return null;
            Object.assign(record, data);
            return record;
          },
          delete: async ({ where }) => {
            const id = (where as { id?: unknown }).id;
            const index = attendance.findIndex(
              (entry) => String(entry.id) === String(id),
            );
            if (index < 0) return null;
            return attendance.splice(index, 1)[0] ?? null;
          },
        };
      },
    },
  };

  (globalThis as unknown as { strapi: MeetingStore }).strapi = store;
  return { store, rsvps, members, attendance };
}

function context(
  userId: number | string | null,
  extra: Partial<StrapiControllerContext> = {},
) {
  return {
    state: { user: userId === null ? null : { id: userId } },
    ...extra,
  } as StrapiControllerContext;
}

function bodyOf(ctx: StrapiControllerContext): Record<string, unknown> {
  return ctx.body as Record<string, unknown>;
}

describe('Meeting read controller', () => {
  it('lists only meetings whose Content audience includes the current member', async () => {
    makeStore({ meetings: [generalMeeting, boardMeeting] });
    const ctx = context(member.id);

    await meetingController.find(ctx);

    const data = bodyOf(ctx).data as Array<{ title: string }>;
    assert.deepStrictEqual(
      data.map((meeting) => meeting.title),
      ['General Members call'],
    );
  });

  it('opens a meeting by document id only when the member is eligible', async () => {
    makeStore({ meetings: [generalMeeting, boardMeeting] });

    const allowed = context(member.id, { params: { id: 'general-meeting' } });
    await meetingController.findOne(allowed);
    assert.strictEqual(allowed.status, undefined);
    assert.strictEqual(
      (bodyOf(allowed).data as { title: string }).title,
      'General Members call',
    );

    const denied = context(member.id, { params: { id: 'board-meeting' } });
    await meetingController.findOne(denied);
    assert.strictEqual(denied.status, 404);
  });

  it('answers not found for an unpublished meeting instead of rendering it', async () => {
    makeStore({
      meetings: [{ ...generalMeeting, publishedAt: '' }],
    });
    const ctx = context(member.id, { params: { id: 'general-meeting' } });

    await meetingController.findOne(ctx);

    assert.strictEqual(ctx.status, 404);
  });

  it('attaches the current response to a detail read', async () => {
    makeStore({
      meetings: [generalMeeting],
      rsvps: [
        {
          id: 1,
          rsvpKey: '1:42',
          meeting: 1,
          member: 42,
          response: 'tentative',
          respondedAt: '2029-12-02T00:00:00.000Z',
        },
      ],
    });
    const ctx = context(member.id, { params: { id: 'general-meeting' } });

    await meetingController.findOne(ctx);

    assert.strictEqual(
      (bodyOf(ctx).data as { currentResponse: string }).currentResponse,
      'tentative',
    );
  });

  it('rejects a signed-out read', async () => {
    makeStore({ meetings: [generalMeeting] });
    const ctx = context(null);

    await meetingController.find(ctx);

    assert.strictEqual(ctx.status, 401);
  });
});

describe('Meeting material boundary', () => {
  const materialsMeeting: FakeMeeting = {
    ...generalMeeting,
    documentId: 'materials-meeting',
    title: 'Trustees strategy session',
    audience: [{ label: 'Board of Trustees' }],
    // The organizer is a General Members account outside the meeting audience.
    // Organizer access opens the meeting, never its restricted materials.
    organizer: { id: organizer.id, username: organizer.username },
    materials: [
      {
        id: 10,
        documentId: 'public-agenda',
        title: 'Public agenda',
        accessLevel: 'public',
        audience: [{ label: 'All members' }],
        file: {
          url: 'https://cms.example/uploads/public-agenda.pdf',
          ext: '.pdf',
          mime: 'application/pdf',
          size: 1024,
        },
        externalUrl: null,
      },
      {
        id: 11,
        documentId: 'legacy-member-pack',
        title: 'Legacy member pack',
        accessLevel: 'member',
        audience: [],
        file: {
          url: 'https://cms.example/uploads/member-pack.pdf',
          ext: '.pdf',
          mime: 'application/pdf',
          size: 2048,
        },
        externalUrl: null,
      },
      {
        id: 12,
        documentId: 'unreviewed-board-minutes',
        title: 'Unreviewed board minutes',
        accessLevel: 'board_only',
        audience: [],
        file: {
          url: 'https://cms.example/uploads/board-minutes.pdf',
          ext: '.pdf',
          mime: 'application/pdf',
          size: 4096,
        },
        externalUrl: null,
      },
      {
        id: 13,
        documentId: 'trustee-strategy',
        title: 'Trustee strategy paper',
        accessLevel: 'board_only',
        audience: [{ label: 'Board of Trustees' }],
        file: null,
        externalUrl: 'https://private.example/trustee-strategy.pdf',
      },
      {
        id: 14,
        documentId: 'malformed-audience',
        title: 'Malformed audience paper',
        accessLevel: 'member',
        audience: [{ label: 'Everyone' }],
        file: null,
        externalUrl: 'https://private.example/malformed.pdf',
      },
    ],
  };

  function materialTitles(ctx: StrapiControllerContext): string[] {
    const data = bodyOf(ctx).data as {
      materials: Array<{ title: string }>;
    };
    return data.materials.map((material) => material.title);
  }

  it('omits restricted material titles and links for an organizer outside the audience', async () => {
    makeStore({ meetings: [materialsMeeting] });
    const ctx = context(organizer.id, {
      params: { id: 'materials-meeting' },
    });

    await meetingController.findOne(ctx);

    assert.strictEqual(ctx.status, undefined);
    assert.deepStrictEqual(materialTitles(ctx), [
      'Public agenda',
      'Legacy member pack',
    ]);

    const payload = JSON.stringify(bodyOf(ctx));
    for (const forbidden of [
      'Unreviewed board minutes',
      'Trustee strategy paper',
      'Malformed audience paper',
      'private.example',
      '/uploads/',
    ]) {
      assert.strictEqual(
        payload.includes(forbidden),
        false,
        `${forbidden} must not reach an ineligible reader`,
      );
    }
    assert.strictEqual(payload.includes('"externalUrl"'), false);
  });

  it('serves an eligible board audience only its explicit material', async () => {
    makeStore({ meetings: [materialsMeeting] });
    const ctx = context(boardMember.id, {
      params: { id: 'materials-meeting' },
    });

    await meetingController.findOne(ctx);

    assert.strictEqual(ctx.status, undefined);
    assert.deepStrictEqual(materialTitles(ctx), [
      'Public agenda',
      'Legacy member pack',
      'Trustee strategy paper',
    ]);
    assert.strictEqual(
      JSON.stringify(bodyOf(ctx)).includes('Unreviewed board minutes'),
      false,
    );
  });

  it('denies a non-organizer outside the meeting audience before materials are shaped', async () => {
    makeStore({ meetings: [materialsMeeting] });
    const ctx = context(member.id, {
      params: { id: 'materials-meeting' },
    });

    await meetingController.findOne(ctx);

    assert.strictEqual(ctx.status, 404);
    assert.strictEqual(bodyOf(ctx).data, null);
  });

  it('never returns material to the roster endpoint', async () => {
    makeStore({ meetings: [materialsMeeting] });
    const ctx = context(organizer.id, {
      params: { documentId: 'materials-meeting' },
    });

    await meetingController.roster(ctx);

    assert.strictEqual(ctx.status, undefined);
    assert.strictEqual(
      JSON.stringify(bodyOf(ctx)).includes('Public agenda'),
      false,
    );
  });
});

describe('Meeting organizer roster', () => {
  it('shows the designated organizer eligible responses and nonresponders', async () => {
    makeStore({
      meetings: [generalMeeting],
      rsvps: [
        {
          id: 1,
          rsvpKey: '1:42',
          meeting: 1,
          member: 42,
          response: 'going',
          respondedAt: '2029-12-02T00:00:00.000Z',
        },
      ],
    });
    const ctx = context(organizer.id, {
      params: { documentId: 'general-meeting' },
    });

    await meetingController.roster(ctx);

    const data = bodyOf(ctx).data as {
      members: Array<{ name: string; response: string | null }>;
    };
    assert.deepStrictEqual(
      data.members.map((entry) => [entry.name, entry.response]),
      [
        ['Meeting Organizer', null],
        ['Member Forty-Two', 'going'],
      ],
    );
  });

  it('denies a member who is eligible but not the organizer', async () => {
    makeStore({ meetings: [generalMeeting] });
    const ctx = context(member.id, {
      params: { documentId: 'general-meeting' },
    });

    await meetingController.roster(ctx);

    assert.strictEqual(ctx.status, 403);
  });

  it('lets a designated organizer review a meeting outside their own audience', async () => {
    makeStore({
      meetings: [
        {
          ...boardMeeting,
          organizer: { id: organizer.id, username: organizer.username },
        },
      ],
    });
    const ctx = context(organizer.id, {
      params: { documentId: 'board-meeting' },
    });

    await meetingController.roster(ctx);

    assert.strictEqual(ctx.status, undefined);
    assert.strictEqual(
      (bodyOf(ctx).data as { meeting: { title: string } }).meeting.title,
      'Board strategy session',
    );
  });

  it('does not expose a roster to a direct request for another meeting', async () => {
    makeStore({ meetings: [generalMeeting, boardMeeting] });
    const ctx = context(organizer.id, {
      params: { documentId: 'board-meeting' },
    });

    await meetingController.roster(ctx);

    assert.strictEqual(ctx.status, 404);
  });

  it('shows an organizer their own meeting in the collection even outside its audience', async () => {
    makeStore({
      meetings: [
        {
          ...boardMeeting,
          organizer: { id: organizer.id, username: organizer.username },
        },
      ],
    });
    const ctx = context(organizer.id);

    await meetingController.find(ctx);

    assert.deepStrictEqual(
      (bodyOf(ctx).data as Array<{ title: string }>).map((item) => item.title),
      ['Board strategy session'],
    );
  });
});

describe('Meeting RSVP transitions', () => {
  it('creates the current member response and replaces it on a change', async () => {
    const { rsvps } = makeStore({ meetings: [generalMeeting] });

    const first = context(member.id, {
      params: { documentId: 'general-meeting' },
      request: { body: { response: 'going' } },
    });
    await rsvpController.respond(first);
    assert.strictEqual(first.status, undefined);
    assert.strictEqual(rsvps.length, 1);
    assert.strictEqual(rsvps[0]?.response, 'going');
    assert.strictEqual(rsvps[0]?.member, 42);

    const changed = context(member.id, {
      params: { documentId: 'general-meeting' },
      request: { body: { response: 'not_going' } },
    });
    await rsvpController.respond(changed);

    assert.strictEqual(rsvps.length, 1);
    assert.strictEqual(rsvps[0]?.response, 'not_going');
  });

  it('ignores a member id in the request body', async () => {
    const { rsvps } = makeStore({ meetings: [generalMeeting] });
    const ctx = context(member.id, {
      params: { documentId: 'general-meeting' },
      request: { body: { response: 'going', member: 999 } },
    });

    await rsvpController.respond(ctx);

    assert.strictEqual(rsvps[0]?.member, 42);
  });

  it('rejects an invalid choice', async () => {
    makeStore({ meetings: [generalMeeting] });
    const ctx = context(member.id, {
      params: { documentId: 'general-meeting' },
      request: { body: { response: 'absent' } },
    });

    await rsvpController.respond(ctx);

    assert.strictEqual(ctx.status, 400);
  });

  it('rejects a response once the meeting has started, even with a deadline', async () => {
    makeStore({
      meetings: [
        {
          ...generalMeeting,
          startsAt: '2020-01-10T17:00:00.000Z',
          rsvpDeadline: '2030-01-01T00:00:00.000Z',
        },
      ],
    });
    const ctx = context(member.id, {
      params: { documentId: 'general-meeting' },
      request: { body: { response: 'going' } },
    });

    await rsvpController.respond(ctx);

    assert.strictEqual(ctx.status, 409);
  });

  it('denies a forged response for a cancelled meeting even before its start', async () => {
    const { rsvps } = makeStore({
      meetings: [
        { ...generalMeeting, cancelledAt: '2029-12-20T12:00:00.000Z' },
      ],
    });
    const ctx = context(member.id, {
      params: { documentId: 'general-meeting' },
      request: { body: { response: 'going' } },
    });

    await rsvpController.respond(ctx);

    assert.strictEqual(ctx.status, 410);
    assert.strictEqual(rsvps.length, 0);
    const body = bodyOf(ctx) as { error?: { message?: string } };
    assert.match(body.error?.message ?? '', /cancelled/i);
  });

  it('keeps a cancelled meeting readable with its roster and history', async () => {
    makeStore({
      meetings: [
        { ...generalMeeting, cancelledAt: '2029-12-20T12:00:00.000Z' },
      ],
    });

    const read = context(member.id, {
      params: { id: 'general-meeting' },
    });
    await meetingController.findOne(read);
    assert.strictEqual(read.status, undefined);
    const data = bodyOf(read).data as Record<string, unknown>;
    assert.strictEqual(data.cancelledAt, '2029-12-20T12:00:00.000Z');
    // Not joinable through the portal once cancelled.
    assert.strictEqual(data.joinUrl, null);

    const roster = context(organizer.id, {
      params: { documentId: 'general-meeting' },
    });
    await meetingController.roster(roster);
    assert.strictEqual(roster.status, undefined);
  });

  it('rejects a direct request for a meeting outside the current audience', async () => {
    const { rsvps } = makeStore({ meetings: [boardMeeting] });
    const ctx = context(member.id, {
      params: { documentId: 'board-meeting' },
      request: { body: { response: 'going' } },
    });

    await rsvpController.respond(ctx);

    assert.strictEqual(ctx.status, 404);
    assert.strictEqual(rsvps.length, 0);
  });

  it('rejects an inactive account', async () => {
    makeStore({
      meetings: [generalMeeting],
      members: [{ ...member, blocked: true }],
    });
    const ctx = context(member.id, {
      params: { documentId: 'general-meeting' },
      request: { body: { response: 'going' } },
    });

    await rsvpController.respond(ctx);

    assert.strictEqual(ctx.status, 401);
  });
});

describe('Meeting attendance', () => {
  function attendanceBody(memberId: unknown, status: unknown) {
    return { request: { body: { memberId, status } } };
  }

  it('starts every eligible roster member as Not recorded', async () => {
    makeStore({ meetings: [generalMeeting] });
    const ctx = context(organizer.id, {
      params: { documentId: 'general-meeting' },
    });

    await meetingController.roster(ctx);

    const data = bodyOf(ctx).data as {
      members: Array<{ name: string; attendance: string | null }>;
    };
    assert.deepStrictEqual(
      data.members.map((entry) => [entry.name, entry.attendance]),
      [
        ['Meeting Organizer', null],
        ['Member Forty-Two', null],
      ],
    );
    assert.strictEqual(JSON.stringify(data).includes('"present"'), false);
    assert.strictEqual(JSON.stringify(data).includes('"absent"'), false);
  });

  it('records Present for a nonresponder and Absent for a Going member independently of RSVP', async () => {
    const { attendance, rsvps } = makeStore({
      meetings: [generalMeeting],
      rsvps: [
        {
          id: 1,
          rsvpKey: '1:42',
          meeting: 1,
          member: 42,
          response: 'going',
          respondedAt: '2029-12-02T00:00:00.000Z',
        },
      ],
    });

    const nonresponder = context(organizer.id, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(7, 'present'),
    });
    await meetingController.recordAttendance(nonresponder);
    assert.strictEqual(nonresponder.status, undefined);

    const goingButAbsent = context(organizer.id, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(42, 'absent'),
    });
    await meetingController.recordAttendance(goingButAbsent);
    assert.strictEqual(goingButAbsent.status, undefined);

    assert.deepStrictEqual(
      attendance.map((record) => [record.member, record.status]),
      [
        [7, 'present'],
        [42, 'absent'],
      ],
    );
    // Recording attendance never rewrites the separate RSVP record.
    assert.strictEqual(rsvps[0]?.response, 'going');

    const roster = context(organizer.id, {
      params: { documentId: 'general-meeting' },
    });
    await meetingController.roster(roster);
    const data = bodyOf(roster).data as {
      members: Array<{
        name: string;
        response: string | null;
        attendance: string | null;
      }>;
    };
    assert.deepStrictEqual(
      data.members.map((entry) => [
        entry.name,
        entry.response,
        entry.attendance,
      ]),
      [
        ['Meeting Organizer', null, 'present'],
        ['Member Forty-Two', 'going', 'absent'],
      ],
    );
  });

  it('replaces the one record when the organizer changes the mark', async () => {
    const { attendance } = makeStore({ meetings: [generalMeeting] });

    for (const status of ['present', 'absent']) {
      const ctx = context(organizer.id, {
        params: { documentId: 'general-meeting' },
        ...attendanceBody(42, status),
      });
      await meetingController.recordAttendance(ctx);
      assert.strictEqual(ctx.status, undefined);
    }

    assert.strictEqual(attendance.length, 1);
    assert.strictEqual(attendance[0]?.member, 42);
    assert.strictEqual(attendance[0]?.status, 'absent');
  });

  it('clears a mark back to Not recorded without leaving a record', async () => {
    const { attendance } = makeStore({ meetings: [generalMeeting] });

    await meetingController.recordAttendance(
      context(organizer.id, {
        params: { documentId: 'general-meeting' },
        ...attendanceBody(42, 'present'),
      }),
    );
    assert.strictEqual(attendance.length, 1);

    const cleared = context(organizer.id, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(42, 'not_recorded'),
    });
    await meetingController.recordAttendance(cleared);

    assert.strictEqual(cleared.status, undefined);
    assert.deepStrictEqual(
      (bodyOf(cleared).data as { status: unknown }).status,
      null,
    );
    assert.strictEqual(attendance.length, 0);
  });

  it('denies an ordinary eligible member the read and the write', async () => {
    const { attendance } = makeStore({
      meetings: [generalMeeting],
      attendance: [
        {
          id: 1,
          attendanceKey: '1:7',
          meeting: 1,
          member: 7,
          status: 'present',
          recordedAt: '2029-12-02T00:00:00.000Z',
        },
      ],
    });

    const read = context(member.id, {
      params: { documentId: 'general-meeting' },
    });
    await meetingController.roster(read);
    assert.strictEqual(read.status, 403);
    assert.strictEqual(JSON.stringify(bodyOf(read)).includes('present'), false);

    const write = context(member.id, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(7, 'absent'),
    });
    await meetingController.recordAttendance(write);
    assert.strictEqual(write.status, 403);
    assert.strictEqual(attendance.length, 1);
    assert.strictEqual(attendance[0]?.status, 'present');
  });

  it('denies an organizer from another meeting both reading and writing', async () => {
    const { attendance } = makeStore({
      meetings: [generalMeeting, boardMeeting],
      attendance: [
        {
          id: 1,
          attendanceKey: '2:8',
          meeting: 2,
          member: 8,
          status: 'absent',
          recordedAt: '2029-12-02T00:00:00.000Z',
        },
      ],
    });

    const read = context(organizer.id, {
      params: { documentId: 'board-meeting' },
    });
    await meetingController.roster(read);
    assert.strictEqual(read.status, 404);
    assert.strictEqual(JSON.stringify(bodyOf(read)).includes('absent'), false);

    const write = context(organizer.id, {
      params: { documentId: 'board-meeting' },
      ...attendanceBody(8, 'present'),
    });
    await meetingController.recordAttendance(write);
    assert.strictEqual(write.status, 404);
    assert.strictEqual(attendance.length, 1);
    assert.strictEqual(attendance[0]?.status, 'absent');
  });

  it('rejects a member who is not in this meeting roster', async () => {
    const { attendance } = makeStore({
      meetings: [generalMeeting],
      members: [member, organizer, boardMember],
    });

    const ctx = context(organizer.id, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(boardMember.id, 'present'),
    });
    await meetingController.recordAttendance(ctx);

    assert.strictEqual(ctx.status, 404);
    assert.strictEqual(attendance.length, 0);
  });

  it('rejects an unknown status or a missing member without writing', async () => {
    const { attendance } = makeStore({ meetings: [generalMeeting] });

    const invalidStatus = context(organizer.id, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(42, 'going'),
    });
    await meetingController.recordAttendance(invalidStatus);
    assert.strictEqual(invalidStatus.status, 400);

    const missingMember = context(organizer.id, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(undefined, 'present'),
    });
    await meetingController.recordAttendance(missingMember);
    assert.strictEqual(missingMember.status, 400);

    assert.strictEqual(attendance.length, 0);
  });

  it('keeps attendance out of the member-facing meeting payload', async () => {
    makeStore({
      meetings: [generalMeeting],
      attendance: [
        {
          id: 1,
          attendanceKey: '1:42',
          meeting: 1,
          member: 42,
          status: 'present',
          recordedAt: '2029-12-02T00:00:00.000Z',
        },
      ],
    });

    const detail = context(organizer.id, {
      params: { id: 'general-meeting' },
    });
    await meetingController.findOne(detail);
    assert.strictEqual(detail.status, undefined);
    assert.strictEqual(
      JSON.stringify(bodyOf(detail)).includes('attendance'),
      false,
    );

    const list = context(organizer.id);
    await meetingController.find(list);
    assert.strictEqual(
      JSON.stringify(bodyOf(list)).includes('attendance'),
      false,
    );
  });

  it('rejects a signed-out organizer and an unpublished meeting', async () => {
    const { attendance } = makeStore({
      meetings: [{ ...generalMeeting, publishedAt: '' }],
    });

    const signedOut = context(null, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(42, 'present'),
    });
    await meetingController.recordAttendance(signedOut);
    assert.strictEqual(signedOut.status, 401);

    const unpublished = context(organizer.id, {
      params: { documentId: 'general-meeting' },
      ...attendanceBody(42, 'present'),
    });
    await meetingController.recordAttendance(unpublished);
    assert.strictEqual(unpublished.status, 404);

    assert.strictEqual(attendance.length, 0);
  });
});
