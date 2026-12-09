/**
 * Pure meeting reminder rules.
 *
 * The job resolves live meetings, members and RSVPs, then asks this module
 * which messages are due. Keeping the schedule and recipient rules here makes
 * the fixed 24-hour offsets and the fail-closed eligibility checks testable
 * without a CMS or a mail transport.
 */

import {
  type PortalMember,
  type RsvpResponse,
  isActiveMember,
  isPublishedMeeting,
  matchesAudience,
  meetingIdOf,
  validateRsvpResponse,
} from './meeting-policy';

export const REMINDER_OFFSET_MS = 24 * 60 * 60 * 1000;

export const REMINDER_KINDS = ['rsvp_nudge', 'meeting_reminder'] as const;

export type ReminderKind = (typeof REMINDER_KINDS)[number];

export interface ReminderMeeting {
  id?: number | string;
  documentId?: string | null;
  title?: string | null;
  startsAt?: string | null;
  timeZone?: string | null;
  rsvpDeadline?: string | null;
  publishedAt?: string | null;
  cancelledAt?: string | null;
  audience?: unknown;
  location?: string | null;
  joinUrl?: string | null;
}

export interface ReminderPlan {
  key: string;
  kind: ReminderKind;
  meeting: ReminderMeeting;
  member: PortalMember;
  targetAt: string;
}

export interface BuildReminderPlanInput {
  meeting: ReminderMeeting;
  members: readonly PortalMember[];
  rsvps: readonly unknown[];
  now: Date;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null;
}

function instant(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * A published meeting is still reminder-eligible. Cancellation is explicit
 * (`cancelledAt`) or, in the CMS, unpublishing the record.
 */
export function isCancelledMeeting(meeting: ReminderMeeting): boolean {
  return Boolean(meeting.cancelledAt);
}

export function reminderDeliveryKey(
  kind: ReminderKind,
  meetingDocumentId: string,
  memberId: number | string,
  targetAt: string,
): string {
  return `meeting-reminder:${kind}:${meetingDocumentId}:${String(
    memberId,
  )}:${targetAt}`;
}

/** Current response per member for this meeting, ignoring malformed rows. */
function currentResponses(
  rsvps: readonly unknown[],
  meetingId: string,
): Map<string, RsvpResponse> {
  const responses = new Map<string, RsvpResponse>();

  for (const row of rsvps) {
    const record = asRecord(row);
    if (!record) continue;
    if (meetingIdOf(record.meeting) !== meetingId) continue;

    const memberId = meetingIdOf(record.member);
    const response = validateRsvpResponse(record.response);
    if (memberId && response) responses.set(memberId, response);
  }

  return responses;
}

function eligibleMembers(
  meeting: ReminderMeeting,
  members: readonly PortalMember[],
): PortalMember[] {
  const seen = new Set<string>();

  return members.filter((member) => {
    if (!isActiveMember(member)) return false;
    if (!matchesAudience(member, meeting.audience)) return false;

    const id = String(member.id);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function plan(
  kind: ReminderKind,
  meeting: ReminderMeeting,
  member: PortalMember,
  targetAt: number,
): ReminderPlan {
  const target = new Date(targetAt).toISOString();
  return {
    key: reminderDeliveryKey(
      kind,
      meeting.documentId as string,
      member.id,
      target,
    ),
    kind,
    meeting,
    member,
    targetAt: target,
  };
}

/**
 * Build the messages that are due at `now`.
 *
 * - RSVP nudge: 24 hours before the optional deadline, for eligible members
 *   with no current response. No deadline means no nudge.
 * - Meeting reminder: 24 hours before the start, for eligible members whose
 *   current response is Going or Tentative. Declined members are excluded.
 *
 * Both windows end at their target event: a nudge is not sent at/after the
 * deadline, and a reminder is not sent at/after the start. Every run rebuilds
 * the plan from the current meeting fields, so a moved schedule is evaluated
 * against its new times instead of a previous snapshot.
 */
export function buildReminderPlan({
  meeting,
  members,
  rsvps,
  now,
}: BuildReminderPlanInput): ReminderPlan[] {
  if (!meeting.documentId) return [];
  if (!isPublishedMeeting(meeting) || isCancelledMeeting(meeting)) return [];

  const start = instant(meeting.startsAt);
  if (start === null) return [];

  const nowMs = now.getTime();
  if (nowMs >= start) return [];

  const plans: ReminderPlan[] = [];
  const eligible = eligibleMembers(meeting, members);
  const responses = currentResponses(rsvps, String(meeting.id));

  const deadline = instant(meeting.rsvpDeadline);
  if (deadline !== null) {
    const nudgeAt = deadline - REMINDER_OFFSET_MS;
    if (nowMs >= nudgeAt && nowMs < deadline) {
      for (const member of eligible) {
        if (!responses.has(String(member.id))) {
          plans.push(plan('rsvp_nudge', meeting, member, nudgeAt));
        }
      }
    }
  }

  const reminderAt = start - REMINDER_OFFSET_MS;
  if (nowMs >= reminderAt && nowMs < start) {
    for (const member of eligible) {
      const response = responses.get(String(member.id));
      if (response === 'going' || response === 'tentative') {
        plans.push(plan('meeting_reminder', meeting, member, reminderAt));
      }
    }
  }

  return plans.sort(
    (a, b) =>
      a.targetAt.localeCompare(b.targetAt) ||
      a.kind.localeCompare(b.kind) ||
      String(a.member.id).localeCompare(String(b.member.id)),
  );
}
