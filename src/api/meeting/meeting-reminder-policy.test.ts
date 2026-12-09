import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  REMINDER_OFFSET_MS,
  buildReminderPlan,
  reminderDeliveryKey,
  type ReminderMeeting,
} from './meeting-reminder-policy';

const now = new Date('2030-01-08T17:00:00.000Z');

function meeting(overrides: Partial<ReminderMeeting> = {}): ReminderMeeting {
  return {
    id: 1,
    documentId: 'general-meeting',
    title: 'General Members call',
    startsAt: '2030-01-10T17:00:00.000Z',
    timeZone: 'America/New_York',
    rsvpDeadline: '2030-01-09T17:00:00.000Z',
    publishedAt: '2030-01-01T00:00:00.000Z',
    audience: [{ label: 'All members' }],
    ...overrides,
  };
}

const member = {
  id: 42,
  username: 'member42',
  fullName: 'Member Forty-Two',
  email: 'member42@example.org',
  blocked: false,
  membershipCategories: [{ category: 'General Members' }],
};

const otherMember = {
  ...member,
  id: 43,
  username: 'member43',
  fullName: 'Member Forty-Three',
  email: 'member43@example.org',
};

function rsvp(
  memberId: number | string,
  response: string,
  meetingId: number | string = 1,
) {
  return {
    meeting: { id: meetingId },
    member: { id: memberId },
    response,
    respondedAt: '2030-01-02T00:00:00.000Z',
  };
}

describe('Meeting reminder schedule', () => {
  it('targets the optional RSVP deadline and the meeting start 24 hours ahead', () => {
    assert.strictEqual(REMINDER_OFFSET_MS, 24 * 60 * 60 * 1000);

    const atDeadlineTarget = new Date('2030-01-08T17:00:00.000Z');
    const nudgePlans = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [],
      now: atDeadlineTarget,
    });
    assert.deepStrictEqual(
      nudgePlans.map((plan) => [plan.kind, plan.targetAt]),
      [['rsvp_nudge', '2030-01-08T17:00:00.000Z']],
    );

    const atStartTarget = new Date('2030-01-09T17:00:00.000Z');
    const reminderPlans = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [rsvp(member.id, 'going')],
      now: atStartTarget,
    });
    assert.deepStrictEqual(
      reminderPlans.map((plan) => [plan.kind, plan.targetAt]),
      [['meeting_reminder', '2030-01-09T17:00:00.000Z']],
    );
  });

  it('does not nudge without a deadline', () => {
    const plans = buildReminderPlan({
      meeting: meeting({ rsvpDeadline: null }),
      members: [member],
      rsvps: [],
      now,
    });

    assert.deepStrictEqual(plans, []);
  });

  it('nudges only eligible nonresponders', () => {
    const plans = buildReminderPlan({
      meeting: meeting({ audience: [{ label: 'General Members' }] }),
      members: [
        member,
        otherMember,
        {
          ...member,
          id: 44,
          username: 'board',
          membershipCategories: [{ category: 'Board of Trustees' }],
        },
        {
          ...member,
          id: 45,
          username: 'blocked',
          blocked: true,
        },
      ],
      rsvps: [rsvp(otherMember.id, 'not_going')],
      now,
    });

    assert.deepStrictEqual(
      plans.map((plan) => plan.member.id),
      [42],
    );
  });

  it('reminds only current Going and Tentative respondents', () => {
    const plans = buildReminderPlan({
      meeting: meeting(),
      members: [member, otherMember],
      rsvps: [rsvp(member.id, 'going'), rsvp(otherMember.id, 'not_going')],
      now: new Date('2030-01-09T17:00:00.000Z'),
    });

    assert.deepStrictEqual(
      plans.map((plan) => [plan.member.id, plan.kind]),
      [[42, 'meeting_reminder']],
    );

    const tentative = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [rsvp(member.id, 'tentative')],
      now: new Date('2030-01-09T17:00:00.000Z'),
    });
    assert.deepStrictEqual(
      tentative.map((plan) => plan.member.id),
      [42],
    );
  });

  it('does not send a nudge at or after its deadline', () => {
    const atDeadline = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [],
      now: new Date('2030-01-09T17:00:00.000Z'),
    });
    assert.deepStrictEqual(atDeadline, []);

    const afterDeadline = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [],
      now: new Date('2030-01-09T18:00:00.000Z'),
    });
    assert.deepStrictEqual(afterDeadline, []);
  });

  it('does not send a reminder at or after the meeting start', () => {
    const atStart = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [rsvp(member.id, 'going')],
      now: new Date('2030-01-10T17:00:00.000Z'),
    });
    assert.deepStrictEqual(atStart, []);

    const afterStart = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [rsvp(member.id, 'going')],
      now: new Date('2030-01-11T17:00:00.000Z'),
    });
    assert.deepStrictEqual(afterStart, []);
  });

  it('skips unpublished and cancelled meetings', () => {
    const unpublished = buildReminderPlan({
      meeting: meeting({ publishedAt: null }),
      members: [member],
      rsvps: [rsvp(member.id, 'going')],
      now: new Date('2030-01-09T17:00:00.000Z'),
    });
    assert.deepStrictEqual(unpublished, []);

    const cancelled = buildReminderPlan({
      meeting: meeting({ cancelledAt: '2030-01-05T00:00:00.000Z' }),
      members: [member],
      rsvps: [rsvp(member.id, 'going')],
      now: new Date('2030-01-09T17:00:00.000Z'),
    });
    assert.deepStrictEqual(cancelled, []);
  });

  it('resolves categories and responses at dispatch time', () => {
    const movedCategory = buildReminderPlan({
      meeting: meeting({ audience: [{ label: 'General Members' }] }),
      members: [
        {
          ...member,
          membershipCategories: [{ category: 'Board of Directors' }],
        },
      ],
      rsvps: [rsvp(member.id, 'going')],
      now: new Date('2030-01-09T17:00:00.000Z'),
    });
    assert.deepStrictEqual(movedCategory, []);

    const changedResponse = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [rsvp(member.id, 'not_going')],
      now: new Date('2030-01-09T17:00:00.000Z'),
    });
    assert.deepStrictEqual(changedResponse, []);

    const nowResponded = buildReminderPlan({
      meeting: meeting(),
      members: [member],
      rsvps: [rsvp(member.id, 'tentative')],
      now,
    });
    assert.deepStrictEqual(nowResponded, []);
  });

  it('uses a stable delivery key that changes when the schedule moves', () => {
    const first = reminderDeliveryKey(
      'meeting_reminder',
      'general-meeting',
      42,
      '2030-01-09T17:00:00.000Z',
    );
    const same = reminderDeliveryKey(
      'meeting_reminder',
      'general-meeting',
      42,
      '2030-01-09T17:00:00.000Z',
    );
    const moved = reminderDeliveryKey(
      'meeting_reminder',
      'general-meeting',
      42,
      '2030-01-10T17:00:00.000Z',
    );

    assert.strictEqual(first, same);
    assert.notStrictEqual(first, moved);
    assert.match(first, /meeting_reminder/);
    assert.match(first, /general-meeting/);
    assert.match(first, /42/);
  });
});
