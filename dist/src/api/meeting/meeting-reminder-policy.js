"use strict";
/**
 * Pure meeting reminder rules.
 *
 * The job resolves live meetings, members and RSVPs, then asks this module
 * which messages are due. Keeping the schedule and recipient rules here makes
 * the fixed 24-hour offsets and the fail-closed eligibility checks testable
 * without a CMS or a mail transport.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildReminderPlan = exports.reminderDeliveryKey = exports.isCancelledMeeting = exports.REMINDER_KINDS = exports.REMINDER_OFFSET_MS = void 0;
const meeting_policy_1 = require("./meeting-policy");
exports.REMINDER_OFFSET_MS = 24 * 60 * 60 * 1000;
exports.REMINDER_KINDS = ['rsvp_nudge', 'meeting_reminder'];
function asRecord(value) {
    return value && typeof value === 'object'
        ? value
        : null;
}
function instant(value) {
    if (typeof value !== 'string' || !value.trim())
        return null;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
}
/**
 * A published meeting is still reminder-eligible. Cancellation is explicit
 * (`cancelledAt`) or, in the CMS, unpublishing the record.
 */
function isCancelledMeeting(meeting) {
    return Boolean(meeting.cancelledAt);
}
exports.isCancelledMeeting = isCancelledMeeting;
function reminderDeliveryKey(kind, meetingDocumentId, memberId, targetAt) {
    return `meeting-reminder:${kind}:${meetingDocumentId}:${String(memberId)}:${targetAt}`;
}
exports.reminderDeliveryKey = reminderDeliveryKey;
/** Current response per member for this meeting, ignoring malformed rows. */
function currentResponses(rsvps, meetingId) {
    const responses = new Map();
    for (const row of rsvps) {
        const record = asRecord(row);
        if (!record)
            continue;
        if ((0, meeting_policy_1.meetingIdOf)(record.meeting) !== meetingId)
            continue;
        const memberId = (0, meeting_policy_1.meetingIdOf)(record.member);
        const response = (0, meeting_policy_1.validateRsvpResponse)(record.response);
        if (memberId && response)
            responses.set(memberId, response);
    }
    return responses;
}
function eligibleMembers(meeting, members) {
    const seen = new Set();
    return members.filter((member) => {
        if (!(0, meeting_policy_1.isActiveMember)(member))
            return false;
        if (!(0, meeting_policy_1.matchesAudience)(member, meeting.audience))
            return false;
        const id = String(member.id);
        if (seen.has(id))
            return false;
        seen.add(id);
        return true;
    });
}
function plan(kind, meeting, member, targetAt) {
    const target = new Date(targetAt).toISOString();
    return {
        key: reminderDeliveryKey(kind, meeting.documentId, member.id, target),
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
function buildReminderPlan({ meeting, members, rsvps, now, }) {
    if (!meeting.documentId)
        return [];
    if (!(0, meeting_policy_1.isPublishedMeeting)(meeting) || isCancelledMeeting(meeting))
        return [];
    const start = instant(meeting.startsAt);
    if (start === null)
        return [];
    const nowMs = now.getTime();
    if (nowMs >= start)
        return [];
    const plans = [];
    const eligible = eligibleMembers(meeting, members);
    const responses = currentResponses(rsvps, String(meeting.id));
    const deadline = instant(meeting.rsvpDeadline);
    if (deadline !== null) {
        const nudgeAt = deadline - exports.REMINDER_OFFSET_MS;
        if (nowMs >= nudgeAt && nowMs < deadline) {
            for (const member of eligible) {
                if (!responses.has(String(member.id))) {
                    plans.push(plan('rsvp_nudge', meeting, member, nudgeAt));
                }
            }
        }
    }
    const reminderAt = start - exports.REMINDER_OFFSET_MS;
    if (nowMs >= reminderAt && nowMs < start) {
        for (const member of eligible) {
            const response = responses.get(String(member.id));
            if (response === 'going' || response === 'tentative') {
                plans.push(plan('meeting_reminder', meeting, member, reminderAt));
            }
        }
    }
    return plans.sort((a, b) => a.targetAt.localeCompare(b.targetAt) ||
        a.kind.localeCompare(b.kind) ||
        String(a.member.id).localeCompare(String(b.member.id)));
}
exports.buildReminderPlan = buildReminderPlan;
