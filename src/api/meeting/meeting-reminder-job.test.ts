import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { reminderDeliveryKey } from './meeting-reminder-policy';
import {
  DEFAULT_REMINDER_CRON,
  registerMeetingReminderCron,
  runScheduledMeetingReminderReconciliation,
  runScheduledMeetingReminders,
} from './meeting-reminder-runtime';

interface FakeMeeting {
  id: number;
  documentId: string;
  title: string;
  startsAt: string;
  timeZone: string;
  rsvpDeadline: string | null;
  publishedAt: string | null;
  cancelledAt?: string | null;
  audience: Array<{ label: string }>;
  location?: string | null;
  joinUrl?: string | null;
}

interface FakeMember {
  id: number;
  username: string;
  fullName: string;
  email: string;
  blocked: boolean;
  membershipCategories: Array<{ category: string }>;
}

interface FakeRsvp {
  id: number;
  meeting: { id: number };
  member: { id: number };
  response: string;
  respondedAt: string;
}

interface FakeDelivery {
  id: number;
  deliveryKey: string;
  meetingDocumentId: string;
  memberId: string;
  kind: string;
  scheduledFor: string;
  recipient: string;
  status?: string | null;
  claimedAt?: string | null;
  attemptId?: string | null;
  sentAt?: string | null;
  failedAt?: string | null;
  failureKind?: string | null;
  lastError?: string | null;
}

function matchesWhere(
  record: Record<string, unknown>,
  where: Record<string, unknown>,
): boolean {
  return Object.entries(where).every(([key, expected]) => {
    const actual = record[key];
    if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
      const operator = expected as { $in?: unknown[]; $lt?: unknown };
      if ('$in' in operator) {
        return (operator.$in ?? []).some(
          (value) => String(value) === String(actual),
        );
      }
      if ('$lt' in operator) {
        return (
          actual !== null &&
          actual !== undefined &&
          String(actual) < String(operator.$lt)
        );
      }
    }
    return String(actual) === String(expected);
  });
}

function harness(options: {
  meetings: FakeMeeting[];
  members?: FakeMember[];
  rsvps?: FakeRsvp[];
  failSends?: number;
  failureCode?: string;
  onSend?: (message: Record<string, unknown>) => Promise<void>;
  initialDeliveries?: Array<Partial<FakeDelivery> & { deliveryKey: string }>;
}) {
  const members =
    options.members ??
    ([
      {
        id: 42,
        username: 'member42',
        fullName: 'Member Forty-Two',
        email: 'member42@example.org',
        blocked: false,
        membershipCategories: [{ category: 'General Members' }],
      },
      {
        id: 43,
        username: 'member43',
        fullName: 'Member Forty-Three',
        email: 'member43@example.org',
        blocked: false,
        membershipCategories: [{ category: 'General Members' }],
      },
    ] satisfies FakeMember[]);
  const rsvps = options.rsvps ?? [];
  const deliveries: FakeDelivery[] = (options.initialDeliveries ?? []).map(
    (delivery, index) => ({
      id: index + 1,
      meetingDocumentId: 'general-meeting',
      memberId: '42',
      kind: 'meeting_reminder',
      scheduledFor: '2030-01-09T17:00:00.000Z',
      recipient: 'member42@example.org',
      ...delivery,
    }),
  );
  const emails: Array<Record<string, unknown>> = [];
  let remainingSendFailures = options.failSends ?? 0;
  const logs: Array<{ level: string; args: unknown[] }> = [];

  const fakeStrapi = {
    documents: (uid: string) => {
      assert.strictEqual(uid, 'api::meeting.meeting');
      return {
        findMany: async ({ status }: { status?: string }) =>
          options.meetings.filter((meeting) =>
            status === 'published' ? Boolean(meeting.publishedAt) : true,
          ),
        findOne: async ({ documentId }: { documentId?: string }) =>
          options.meetings.find(
            (meeting) => meeting.documentId === documentId,
          ) ?? null,
      };
    },
    db: {
      query: (uid: string) => {
        if (uid === 'plugin::users-permissions.user') {
          return {
            findOne: async ({ where }: { where: { id?: unknown } }) =>
              members.find(
                (member) => String(member.id) === String(where.id),
              ) ?? null,
            findMany: async () => members.filter((member) => !member.blocked),
          };
        }

        if (uid === 'api::meeting-rsvp.meeting-rsvp') {
          return {
            findMany: async () => rsvps,
          };
        }

        assert.strictEqual(
          uid,
          'api::meeting-reminder-delivery.meeting-reminder-delivery',
        );
        return {
          findOne: async ({ where }: { where: Record<string, unknown> }) =>
            deliveries.find((delivery) =>
              matchesWhere(
                delivery as unknown as Record<string, unknown>,
                where,
              ),
            ) ?? null,
          findMany: async ({
            where,
            limit,
          }: {
            where?: Record<string, unknown>;
            limit?: number;
          }) => {
            const rows = deliveries.filter((delivery) =>
              matchesWhere(
                delivery as unknown as Record<string, unknown>,
                where ?? {},
              ),
            );
            return limit === undefined ? rows : rows.slice(0, limit);
          },
          create: async ({ data }: { data: Record<string, unknown> }) => {
            if (
              deliveries.some(
                (delivery) => delivery.deliveryKey === data.deliveryKey,
              )
            ) {
              throw new Error('UNIQUE constraint failed: deliveryKey');
            }
            const record = {
              id: deliveries.length + 1,
              ...data,
            } as FakeDelivery;
            deliveries.push(record);
            return record;
          },
          update: async ({
            where,
            data,
          }: {
            where: Record<string, unknown>;
            data: Record<string, unknown>;
          }) => {
            const record = deliveries.find((delivery) =>
              matchesWhere(
                delivery as unknown as Record<string, unknown>,
                where,
              ),
            );
            if (!record) return null;
            Object.assign(record, data);
            return record;
          },
          delete: async ({ where }: { where: Record<string, unknown> }) => {
            const index = deliveries.findIndex((delivery) =>
              matchesWhere(
                delivery as unknown as Record<string, unknown>,
                where,
              ),
            );
            if (index < 0) return null;
            return deliveries.splice(index, 1)[0];
          },
        };
      },
    },
    plugins: {
      email: {
        services: {
          email: {
            send: async (message: Record<string, unknown>) => {
              if (options.onSend) await options.onSend(message);
              if (remainingSendFailures > 0) {
                remainingSendFailures -= 1;
                const error = new Error('SMTP send failed') as Error & {
                  code?: string;
                };
                error.code = options.failureCode ?? 'ECONNREFUSED';
                throw error;
              }
              emails.push(message);
              return { accepted: [message.to] };
            },
          },
        },
      },
    },
    log: {
      info: (...args: unknown[]) => logs.push({ level: 'info', args }),
      warn: (...args: unknown[]) => logs.push({ level: 'warn', args }),
      error: (...args: unknown[]) => logs.push({ level: 'error', args }),
    },
  };

  return { fakeStrapi, members, rsvps, deliveries, emails, logs };
}

function meeting(overrides: Partial<FakeMeeting> = {}): FakeMeeting {
  return {
    id: 1,
    documentId: 'general-meeting',
    title: 'General Members call',
    startsAt: '2030-01-10T17:00:00.000Z',
    timeZone: 'America/New_York',
    rsvpDeadline: null,
    publishedAt: '2030-01-01T00:00:00.000Z',
    audience: [{ label: 'All members' }],
    location: 'Online',
    joinUrl: 'https://example.org/dlc/general-members-call',
    ...overrides,
  };
}

function rsvp(memberId: number, response: string, meetingId = 1): FakeRsvp {
  return {
    id: memberId,
    meeting: { id: meetingId },
    member: { id: memberId },
    response,
    respondedAt: '2030-01-02T00:00:00.000Z',
  };
}

function env(overrides: Record<string, string> = {}) {
  return {
    FRONTEND_URL: 'https://portal.example.org',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

describe('Meeting reminder job', () => {
  it('sends one reminder to Going and Tentative respondents and does not repeat on a retry', async () => {
    const test = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going'), rsvp(43, 'tentative')],
    });
    const now = new Date('2030-01-09T17:00:00.000Z');

    const first = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });

    assert.strictEqual(first.sent, 2);
    assert.strictEqual(first.failed, 0);
    assert.strictEqual(test.emails.length, 2);
    assert.deepStrictEqual(test.emails.map((email) => email.to).sort(), [
      'member42@example.org',
      'member43@example.org',
    ]);
    assert.ok(
      test.emails.every((email) =>
        String(email.subject).includes('Meeting reminder'),
      ),
    );
    assert.ok(
      test.emails.every((email) =>
        String(email.text).includes('General Members call'),
      ),
    );
    assert.ok(
      test.emails.every((email) =>
        String(email.text).includes(
          'https://portal.example.org/dashboard/meetings/general-meeting',
        ),
      ),
    );
    assert.strictEqual(test.deliveries.length, 2);
    assert.deepStrictEqual(
      test.deliveries
        .map((delivery) => [
          delivery.kind,
          delivery.scheduledFor,
          delivery.recipient,
        ])
        .sort(),
      [
        [
          'meeting_reminder',
          '2030-01-09T17:00:00.000Z',
          'member42@example.org',
        ],
        [
          'meeting_reminder',
          '2030-01-09T17:00:00.000Z',
          'member43@example.org',
        ],
      ],
    );

    const retry = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });

    assert.strictEqual(retry.sent, 0);
    assert.strictEqual(retry.skippedDuplicate, 2);
    assert.strictEqual(test.emails.length, 2);
    assert.strictEqual(test.deliveries.length, 2);
  });

  it('nudges eligible nonresponders only, not declined members or ineligible accounts', async () => {
    const test = harness({
      meetings: [
        meeting({
          startsAt: '2030-01-10T17:00:00.000Z',
          rsvpDeadline: '2030-01-09T17:00:00.000Z',
          audience: [{ label: 'General Members' }],
        }),
      ],
      members: [
        {
          id: 42,
          username: 'member42',
          fullName: 'Member Forty-Two',
          email: 'member42@example.org',
          blocked: false,
          membershipCategories: [{ category: 'General Members' }],
        },
        {
          id: 43,
          username: 'member43',
          fullName: 'Member Forty-Three',
          email: 'member43@example.org',
          blocked: false,
          membershipCategories: [{ category: 'General Members' }],
        },
        {
          id: 44,
          username: 'board',
          fullName: 'Board Member',
          email: 'board@example.org',
          blocked: false,
          membershipCategories: [{ category: 'Board of Trustees' }],
        },
        {
          id: 45,
          username: 'inactive',
          fullName: 'Inactive Member',
          email: 'inactive@example.org',
          blocked: true,
          membershipCategories: [{ category: 'General Members' }],
        },
      ],
      rsvps: [rsvp(43, 'not_going')],
    });

    const summary = await runScheduledMeetingReminders(test.fakeStrapi, {
      now: new Date('2030-01-08T17:00:00.000Z'),
      env: env(),
    });

    assert.strictEqual(summary.sent, 1);
    assert.deepStrictEqual(
      test.emails.map((email) => email.to),
      ['member42@example.org'],
    );
    assert.ok(
      String(test.emails[0]?.subject).includes('Response needed'),
      'the nudge must be a separate message from the meeting reminder',
    );
    assert.ok(
      String(test.emails[0]?.text).includes('January 9, 2030'),
      'the nudge includes the optional deadline',
    );
  });

  it('treats a moved meeting time as a new schedule instead of reusing the old key', async () => {
    const test = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
    });

    await runScheduledMeetingReminders(test.fakeStrapi, {
      now: new Date('2030-01-09T17:00:00.000Z'),
      env: env(),
    });
    assert.strictEqual(test.emails.length, 1);

    // The meeting moves one hour later. The previous schedule was sent, but
    // the new target is a different delivery and must be evaluated afresh.
    test.fakeStrapi.documents = () => ({
      findMany: async () => [meeting({ startsAt: '2030-01-10T18:00:00.000Z' })],
      findOne: async () => null,
    });

    const moved = await runScheduledMeetingReminders(test.fakeStrapi, {
      now: new Date('2030-01-09T18:00:00.000Z'),
      env: env(),
    });

    assert.strictEqual(moved.sent, 1);
    assert.strictEqual(moved.skippedDuplicate, 0);
    assert.strictEqual(test.emails.length, 2);
    assert.deepStrictEqual(
      test.deliveries.map((delivery) => delivery.scheduledFor).sort(),
      ['2030-01-09T17:00:00.000Z', '2030-01-09T18:00:00.000Z'],
    );
  });

  it('makes progress past already-sent candidates when a batch limit is set', async () => {
    const members = [42, 43, 44].map((id) => ({
      id,
      username: `member${id}`,
      fullName: `Member ${id}`,
      email: `member${id}@example.org`,
      blocked: false,
      membershipCategories: [{ category: 'General Members' }],
    }));
    const test = harness({
      meetings: [meeting()],
      members,
      rsvps: [rsvp(42, 'going'), rsvp(43, 'going'), rsvp(44, 'going')],
    });
    const now = new Date('2030-01-09T17:00:00.000Z');
    const batchEnv = env({ MEETING_REMINDERS_BATCH_SIZE: '2' });

    const first = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: batchEnv,
    });
    assert.strictEqual(first.sent, 2);
    assert.strictEqual(first.deferred, 1);

    const second = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: batchEnv,
    });
    assert.strictEqual(second.sent, 1);
    assert.strictEqual(second.skippedDuplicate, 2);
    assert.strictEqual(second.deferred, 0);
    assert.strictEqual(test.emails.length, 3);
    assert.strictEqual(test.deliveries.length, 3);
  });

  it('skips unpublished, cancelled and started meetings, and excludes a changed response', async () => {
    const now = new Date('2030-01-09T17:00:00.000Z');
    const test = harness({
      meetings: [
        meeting({ id: 1, documentId: 'unpublished', publishedAt: null }),
        meeting({
          id: 2,
          documentId: 'cancelled',
          cancelledAt: '2030-01-05T00:00:00.000Z',
        }),
        meeting({
          id: 3,
          documentId: 'started',
          startsAt: '2030-01-09T16:00:00.000Z',
        }),
        meeting({ id: 4, documentId: 'declined' }),
      ],
      rsvps: [
        rsvp(42, 'going', 1),
        rsvp(42, 'going', 2),
        rsvp(42, 'going', 3),
        rsvp(42, 'not_going', 4),
      ],
    });

    const summary = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });

    assert.strictEqual(summary.sent, 0);
    assert.strictEqual(test.emails.length, 0);
    assert.strictEqual(test.deliveries.length, 0);
  });

  it('retries a definitively failed delivery on the next run without recording it as sent', async () => {
    const test = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
      failSends: 1,
      failureCode: 'ECONNREFUSED',
    });
    const now = new Date('2030-01-09T17:00:00.000Z');

    const failed = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });
    assert.strictEqual(failed.sent, 0);
    assert.strictEqual(failed.failed, 1);
    assert.strictEqual(failed.unknown, 0);
    assert.strictEqual(test.deliveries.length, 1);
    assert.strictEqual(test.deliveries[0]?.status, 'failed');
    assert.strictEqual(test.deliveries[0]?.sentAt, null);
    assert.ok(
      test.logs.some(
        (entry) =>
          entry.level === 'error' &&
          String(entry.args[0]).includes('Meeting reminder delivery failed'),
      ),
    );

    const retried = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });
    assert.strictEqual(retried.sent, 1);
    assert.strictEqual(retried.failed, 0);
    assert.strictEqual(test.emails.length, 1);
    assert.strictEqual(test.deliveries.length, 1);
    assert.strictEqual(test.deliveries[0]?.status, 'sent');
  });

  it('does not replay an ambiguous SMTP failure automatically', async () => {
    const test = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
      failSends: 1,
      failureCode: 'ECONNRESET',
    });
    const now = new Date('2030-01-09T17:00:00.000Z');

    const first = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });
    assert.strictEqual(first.sent, 0);
    assert.strictEqual(first.failed, 0);
    assert.strictEqual(first.unknown, 1);
    assert.strictEqual(test.deliveries.length, 1);
    assert.strictEqual(test.deliveries[0]?.status, 'unknown');

    const retry = await runScheduledMeetingReminders(test.fakeStrapi, {
      now: new Date(now.getTime() + 1000),
      env: env(),
    });
    assert.strictEqual(retry.sent, 0);
    assert.strictEqual(retry.unknown, 0);
    assert.strictEqual(retry.ambiguousClaims, 1);
    assert.strictEqual(test.emails.length, 0);
    assert.strictEqual(test.deliveries[0]?.status, 'unknown');
  });

  it('sends once when two actual job entries overlap on the same ledger', async () => {
    let beginSend!: () => void;
    let releaseSend!: () => void;
    const sending = new Promise<void>((resolve) => {
      beginSend = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const test = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
      onSend: async () => {
        beginSend();
        await gate;
      },
    });
    const now = new Date('2030-01-09T17:00:00.000Z');

    const firstPromise = runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });
    await sending;

    const second = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });
    releaseSend();
    const first = await firstPromise;

    assert.strictEqual(first.sent + second.sent, 1);
    assert.strictEqual(second.inProgress, 1);
    assert.strictEqual(test.emails.length, 1);
    assert.strictEqual(test.deliveries.length, 1);
    assert.strictEqual(test.deliveries[0]?.status, 'sent');
  });

  it('treats a recent claim as in progress and a stale claim as ambiguous', async () => {
    const now = new Date('2030-01-09T17:00:00.000Z');
    const key = reminderDeliveryKey(
      'meeting_reminder',
      'general-meeting',
      42,
      '2030-01-09T17:00:00.000Z',
    );

    const recent = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
      initialDeliveries: [
        {
          deliveryKey: key,
          status: 'claimed',
          claimedAt: new Date(now.getTime() - 5 * 60 * 1000).toISOString(),
          attemptId: 'another-process',
        },
      ],
    });
    const recentRun = await runScheduledMeetingReminders(recent.fakeStrapi, {
      now,
      env: env(),
    });
    assert.strictEqual(recentRun.sent, 0);
    assert.strictEqual(recentRun.inProgress, 1);
    assert.strictEqual(recent.emails.length, 0);

    const stale = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
      initialDeliveries: [
        {
          deliveryKey: key,
          status: 'claimed',
          claimedAt: new Date(now.getTime() - 45 * 60 * 1000).toISOString(),
          attemptId: 'crashed-process',
        },
      ],
    });
    const staleRun = await runScheduledMeetingReminders(stale.fakeStrapi, {
      now,
      env: env(),
    });
    assert.strictEqual(staleRun.sent, 0);
    assert.strictEqual(staleRun.ambiguousClaims, 1);
    assert.strictEqual(stale.emails.length, 0);
  });

  it('keeps legacy delivered rows authoritative without a status field', async () => {
    const key = reminderDeliveryKey(
      'meeting_reminder',
      'general-meeting',
      42,
      '2030-01-09T17:00:00.000Z',
    );
    const test = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
      initialDeliveries: [
        {
          deliveryKey: key,
          sentAt: '2030-01-09T17:01:00.000Z',
        },
      ],
    });

    const summary = await runScheduledMeetingReminders(test.fakeStrapi, {
      now: new Date('2030-01-09T17:00:00.000Z'),
      env: env(),
    });

    assert.strictEqual(summary.sent, 0);
    assert.strictEqual(summary.skippedDuplicate, 1);
    assert.strictEqual(test.emails.length, 0);
  });

  it('only retries an ambiguous claim after an explicit release', async () => {
    const now = new Date('2030-01-09T17:00:00.000Z');
    const key = reminderDeliveryKey(
      'meeting_reminder',
      'general-meeting',
      42,
      '2030-01-09T17:00:00.000Z',
    );
    const test = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
      initialDeliveries: [
        {
          deliveryKey: key,
          status: 'claimed',
          claimedAt: new Date(now.getTime() - 45 * 60 * 1000).toISOString(),
          attemptId: 'crashed-process',
        },
      ],
    });

    const ambiguous = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env(),
    });
    assert.strictEqual(ambiguous.sent, 0);
    assert.strictEqual(ambiguous.ambiguousClaims, 1);
    assert.strictEqual(test.emails.length, 0);

    const reconciled = await runScheduledMeetingReminderReconciliation(
      test.fakeStrapi,
      {
        action: 'release',
        olderThanMinutes: 30,
        limit: 10,
        now,
      },
    );
    assert.strictEqual(reconciled.updated, 1);
    assert.strictEqual(test.deliveries.length, 0);

    const retried = await runScheduledMeetingReminders(test.fakeStrapi, {
      now: new Date(now.getTime() + 1000),
      env: env(),
    });
    assert.strictEqual(retried.sent, 1);
    assert.strictEqual(test.emails.length, 1);
    assert.strictEqual(test.deliveries.length, 1);
    assert.strictEqual(test.deliveries[0]?.status, 'sent');
  });

  it('reports and resolves ambiguous claims with a bounded explicit action', async () => {
    const now = new Date('2030-01-09T17:00:00.000Z');
    const oldClaim = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
    const recentClaim = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
    const keyOne = 'meeting-reminder:meeting_reminder:one:42:target';
    const keyTwo = 'meeting-reminder:meeting_reminder:two:42:target';
    const test = harness({
      meetings: [],
      initialDeliveries: [
        {
          deliveryKey: keyOne,
          status: 'claimed',
          claimedAt: oldClaim,
          attemptId: 'crashed-one',
        },
        {
          deliveryKey: keyTwo,
          status: 'unknown',
          claimedAt: oldClaim,
          attemptId: 'crashed-two',
        },
        {
          deliveryKey: 'recent',
          status: 'claimed',
          claimedAt: recentClaim,
          attemptId: 'active',
        },
        {
          deliveryKey: 'sent',
          status: 'sent',
          claimedAt: oldClaim,
          sentAt: oldClaim,
          attemptId: 'done',
        },
      ],
    });

    const report = await runScheduledMeetingReminderReconciliation(
      test.fakeStrapi,
      { action: 'report', olderThanMinutes: 60, limit: 10, now },
    );
    assert.strictEqual(report.scanned, 2);
    assert.strictEqual(report.updated, 0);
    assert.deepStrictEqual(
      test.deliveries.map((delivery) => delivery.deliveryKey).sort(),
      ['recent', 'sent', keyOne, keyTwo].sort(),
    );

    const marked = await runScheduledMeetingReminderReconciliation(
      test.fakeStrapi,
      { action: 'mark-sent', olderThanMinutes: 60, limit: 1, now },
    );
    assert.strictEqual(marked.scanned, 1);
    assert.strictEqual(marked.updated, 1);
    assert.strictEqual(
      test.deliveries.find((delivery) => delivery.deliveryKey === keyOne)
        ?.status,
      'sent',
    );
    assert.strictEqual(
      test.deliveries.find((delivery) => delivery.deliveryKey === keyTwo)
        ?.status,
      'unknown',
    );

    const released = await runScheduledMeetingReminderReconciliation(
      test.fakeStrapi,
      { action: 'release', olderThanMinutes: 60, limit: 1, now },
    );
    assert.strictEqual(released.scanned, 1);
    assert.strictEqual(released.updated, 1);
    assert.strictEqual(
      test.deliveries.some((delivery) => delivery.deliveryKey === keyTwo),
      false,
    );
    assert.strictEqual(
      test.deliveries.some((delivery) => delivery.deliveryKey === 'recent'),
      true,
    );
  });

  it('does not send or record in a dry run', async () => {
    const test = harness({
      meetings: [meeting()],
      rsvps: [rsvp(42, 'going')],
    });
    const now = new Date('2030-01-09T17:00:00.000Z');

    const first = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env({ MEETING_REMINDERS_DRY_RUN: 'true' }),
    });
    assert.strictEqual(first.dryRun, true);
    assert.strictEqual(first.wouldSend, 1);
    assert.strictEqual(first.sent, 0);
    assert.strictEqual(test.emails.length, 0);
    assert.strictEqual(test.deliveries.length, 0);

    const retry = await runScheduledMeetingReminders(test.fakeStrapi, {
      now,
      env: env({ MEETING_REMINDERS_DRY_RUN: 'true' }),
    });
    assert.strictEqual(retry.wouldSend, 1);
    assert.strictEqual(test.emails.length, 0);
  });
});

describe('Meeting reminder cron registration', () => {
  it('stays disabled unless the operator turns it on', () => {
    const tasks: Record<string, unknown> = {};
    const strapi = {
      cron: {
        add: (next: Record<string, unknown>) => {
          Object.assign(tasks, next);
        },
      },
    };

    const result = registerMeetingReminderCron(strapi, {} as NodeJS.ProcessEnv);

    assert.deepStrictEqual(result, { scheduled: false, reason: 'disabled' });
    assert.deepStrictEqual(tasks, {});
  });

  it('registers the job with the configured cron expression when enabled', () => {
    const tasks: Record<string, unknown> = {};
    const strapi = {
      cron: {
        add: (next: Record<string, unknown>) => {
          Object.assign(tasks, next);
        },
      },
    };

    const result = registerMeetingReminderCron(strapi, {
      MEETING_REMINDERS_ENABLED: 'true',
    } as NodeJS.ProcessEnv);

    assert.deepStrictEqual(result, {
      scheduled: true,
      expression: DEFAULT_REMINDER_CRON,
    });
    const task = tasks.meetingReminders as {
      task?: unknown;
      options?: unknown;
    };
    assert.strictEqual(typeof task.task, 'function');
    assert.strictEqual(task.options, DEFAULT_REMINDER_CRON);
  });

  it('uses two fixed 24-hour offsets and an operator-supplied schedule', () => {
    const tasks: Record<string, unknown> = {};
    const strapi = {
      cron: {
        add: (next: Record<string, unknown>) => {
          Object.assign(tasks, next);
        },
      },
    };

    const result = registerMeetingReminderCron(strapi, {
      MEETING_REMINDERS_ENABLED: 'true',
      MEETING_REMINDERS_CRON: '0 0 * * * *',
    } as NodeJS.ProcessEnv);

    assert.deepStrictEqual(result, {
      scheduled: true,
      expression: '0 0 * * * *',
    });
    assert.strictEqual(
      (tasks.meetingReminders as { options?: unknown }).options,
      '0 0 * * * *',
    );
  });
});
