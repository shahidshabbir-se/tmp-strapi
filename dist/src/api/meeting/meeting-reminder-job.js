"use strict";
/**
 * Meeting reminder delivery.
 *
 * The job gets a fresh snapshot of meetings, members and RSVPs, asks the pure
 * policy which messages are due, then claims each message in the persistent
 * ledger before sending through an injected transport. The database unique key
 * makes the claim atomic across processes, so overlapping runs cannot both send
 * the same message. Delivered rows are final; definitively failed rows are
 * retryable; claimed and unknown rows require explicit operator reconciliation
 * because SMTP cannot commit atomically with the database.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runMeetingReminders = exports.reconcileMeetingReminderClaims = exports.renderReminderEmail = exports.DELIVERY_STATUSES = exports.DEFAULT_RECONCILE_LIMIT = exports.DEFAULT_CLAIM_LEASE_MINUTES = exports.DEFAULT_REMINDER_BATCH_SIZE = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
const meeting_reminder_policy_1 = require("./meeting-reminder-policy");
exports.DEFAULT_REMINDER_BATCH_SIZE = 250;
exports.DEFAULT_CLAIM_LEASE_MINUTES = 30;
exports.DEFAULT_RECONCILE_LIMIT = 10;
exports.DELIVERY_STATUSES = [
    'claimed',
    'sent',
    'failed',
    'unknown',
];
function asRecord(value) {
    return value && typeof value === 'object'
        ? value
        : null;
}
function asMember(value) {
    const record = asRecord(value);
    if (!record || record.id === undefined || record.id === null)
        return null;
    return {
        id: record.id,
        username: typeof record.username === 'string' ? record.username : null,
        email: typeof record.email === 'string' ? record.email : null,
        fullName: typeof record.fullName === 'string' ? record.fullName : null,
        blocked: record.blocked === true,
        membershipCategories: record.membershipCategories,
    };
}
function asMeeting(value) {
    const record = asRecord(value);
    if (!record || typeof record.documentId !== 'string')
        return null;
    return record;
}
function meetingIdOf(value) {
    const record = asRecord(value);
    const id = record === null || record === void 0 ? void 0 : record.id;
    if (typeof id === 'string' || typeof id === 'number')
        return String(id);
    return null;
}
function escapeHtml(value) {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function formatInstant(value, timeZone) {
    if (typeof value !== 'string' || !value.trim())
        return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime()))
        return '';
    try {
        return new Intl.DateTimeFormat('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            timeZoneName: 'short',
            timeZone,
        }).format(date);
    }
    catch {
        return new Intl.DateTimeFormat('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            timeZoneName: 'short',
            timeZone: 'UTC',
        }).format(date);
    }
}
function meetingPageUrl(baseUrl, documentId) {
    return `${baseUrl.replace(/\/+$/, '')}/dashboard/meetings/${encodeURIComponent(documentId)}`;
}
function recipientName(member) {
    const fullName = typeof member.fullName === 'string' ? member.fullName.trim() : '';
    if (fullName)
        return fullName;
    const username = typeof member.username === 'string' ? member.username.trim() : '';
    return username || 'member';
}
/**
 * Render one fixed-offset message. Only fields already resolved for this
 * recipient are included; the message never carries a roster or another
 * member's response.
 */
function renderReminderEmail(plan, baseUrl) {
    var _a, _b, _c, _d, _e, _f, _g;
    const title = ((_a = plan.meeting.title) !== null && _a !== void 0 ? _a : 'Meeting').trim() || 'Meeting';
    const timeZone = ((_b = plan.meeting.timeZone) === null || _b === void 0 ? void 0 : _b.trim()) || 'UTC';
    const meetingUrl = meetingPageUrl(baseUrl, (_c = plan.meeting.documentId) !== null && _c !== void 0 ? _c : '');
    const greeting = `Hello ${recipientName(plan.member)},`;
    const location = (_d = plan.meeting.location) === null || _d === void 0 ? void 0 : _d.trim();
    const joinUrl = (_e = plan.meeting.joinUrl) === null || _e === void 0 ? void 0 : _e.trim();
    if (plan.kind === 'rsvp_nudge') {
        const deadline = formatInstant(plan.meeting.rsvpDeadline, timeZone);
        const subject = `Response needed: ${title}`;
        const lines = [
            greeting,
            '',
            `You have not responded to "${title}".`,
            deadline ? `Please respond by ${deadline} (${timeZone}).` : '',
            '',
            'Choose Going, Tentative, or Not going:',
            meetingUrl,
            '',
            'If you already responded, you can ignore this message.',
        ].filter((line) => line !== '');
        return {
            to: (_f = plan.member.email) !== null && _f !== void 0 ? _f : '',
            subject,
            text: lines.join('\n'),
            html: [
                `<p>${escapeHtml(greeting)}</p>`,
                `<p>You have not responded to <strong>${escapeHtml(title)}</strong>.</p>`,
                deadline
                    ? `<p>Please respond by ${escapeHtml(deadline)} (${escapeHtml(timeZone)}).</p>`
                    : '',
                `<p>Choose Going, Tentative, or Not going:</p>`,
                `<p><a href="${escapeHtml(meetingUrl)}">Open the meeting</a></p>`,
                `<p>If you already responded, you can ignore this message.</p>`,
            ]
                .filter(Boolean)
                .join(''),
        };
    }
    const starts = formatInstant(plan.meeting.startsAt, timeZone);
    const subject = `Meeting reminder: ${title}`;
    const details = [
        starts ? `Starts: ${starts} (${timeZone})` : '',
        location ? `Location: ${location}` : '',
        joinUrl ? `Join: ${joinUrl}` : '',
    ].filter(Boolean);
    const lines = [
        greeting,
        '',
        `This is a reminder for "${title}".`,
        '',
        ...details,
        '',
        'Open the meeting for the agenda, materials, and your attendance plans:',
        meetingUrl,
    ];
    return {
        to: (_g = plan.member.email) !== null && _g !== void 0 ? _g : '',
        subject,
        text: lines.join('\n'),
        html: [
            `<p>${escapeHtml(greeting)}</p>`,
            `<p>This is a reminder for <strong>${escapeHtml(title)}</strong>.</p>`,
            starts
                ? `<p>Starts: ${escapeHtml(starts)} (${escapeHtml(timeZone)})</p>`
                : '',
            location ? `<p>Location: ${escapeHtml(location)}</p>` : '',
            joinUrl
                ? `<p>Join: <a href="${escapeHtml(joinUrl)}">${escapeHtml(joinUrl)}</a></p>`
                : '',
            `<p><a href="${escapeHtml(meetingUrl)}">Open the meeting</a> for the agenda, materials, and your attendance plans.</p>`,
        ]
            .filter(Boolean)
            .join(''),
    };
}
exports.renderReminderEmail = renderReminderEmail;
function rsvpRowsByMeeting(rows) {
    var _a;
    const grouped = new Map();
    for (const row of rows) {
        const record = asRecord(row);
        if (!record)
            continue;
        const meetingId = meetingIdOf(record.meeting);
        if (!meetingId)
            continue;
        const existing = (_a = grouped.get(meetingId)) !== null && _a !== void 0 ? _a : [];
        existing.push(row);
        grouped.set(meetingId, existing);
    }
    return grouped;
}
/**
 * Errors that prove the message was not accepted by the mail server.
 *
 * Timeouts, dropped sockets and any other transport error are deliberately
 * treated as unknown: SMTP cannot atomically commit with the database, so an
 * automatic replay could send a second copy after the server accepted the
 * first one.
 */
const DEFINITIVE_MAIL_CODES = new Set([
    'ECONNREFUSED',
    'ENOTFOUND',
    'EAI_AGAIN',
    'EAUTH',
    'EENVELOPE',
    'EMESSAGE',
    'EDNS',
    'ECONNECTION',
    'ERR_INVALID_ARG_TYPE',
    'ERR_INVALID_URL',
]);
function isDefinitiveMailFailure(error) {
    const record = asRecord(error);
    if (!record)
        return false;
    const code = typeof record.code === 'string' ? record.code.toUpperCase() : '';
    if (DEFINITIVE_MAIL_CODES.has(code))
        return true;
    const responseCode = Number(record.responseCode);
    return Number.isInteger(responseCode) && responseCode >= 500;
}
function claimIsRecent(delivery, now, leaseMinutes) {
    if (!delivery.claimedAt)
        return false;
    const claimedAt = Date.parse(delivery.claimedAt);
    if (Number.isNaN(claimedAt))
        return false;
    return now.getTime() - claimedAt < leaseMinutes * 60 * 1000;
}
function boundedPositiveInteger(value, fallback, maximum) {
    if (value === undefined || !Number.isFinite(value) || value <= 0) {
        return fallback;
    }
    return Math.min(Math.floor(value), maximum);
}
/**
 * Explicitly reconcile stale ambiguous claims.
 *
 * A normal job run never replays a claim it did not create. This bounded action
 * is the operator's decision: `mark-sent` asserts the message was delivered,
 * `release` asserts it was not sent and allows a later run to claim it again,
 * and `report` only lists the matching rows. Claims younger than the requested
 * age and the configured limit are left untouched.
 */
async function reconcileMeetingReminderClaims(options) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k;
    const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
    const olderThanMinutes = typeof options.olderThanMinutes === 'number' &&
        Number.isFinite(options.olderThanMinutes) &&
        options.olderThanMinutes >= 0
        ? Math.floor(options.olderThanMinutes)
        : 60;
    const limit = boundedPositiveInteger(options.limit, exports.DEFAULT_RECONCILE_LIMIT, 100);
    const claimedBefore = new Date(now.getTime() - olderThanMinutes * 60 * 1000).toISOString();
    const claims = await options.store.listClaims({ claimedBefore, limit });
    const summary = {
        action: options.action,
        olderThanMinutes,
        limit,
        scanned: claims.length,
        updated: 0,
        failed: 0,
    };
    for (const claim of claims) {
        const detail = `${claim.deliveryKey} (${claim.status}, claimed ${(_b = claim.claimedAt) !== null && _b !== void 0 ? _b : 'unknown'})`;
        if (options.action === 'report') {
            (_d = (_c = options.log) === null || _c === void 0 ? void 0 : _c.warn) === null || _d === void 0 ? void 0 : _d.call(_c, `[meeting-reminders] ambiguous claim: ${detail}`);
            continue;
        }
        try {
            const changed = options.action === 'mark-sent'
                ? await options.store.markClaimSent(claim, now.toISOString())
                : await options.store.releaseClaim(claim);
            if (changed) {
                summary.updated += 1;
                (_f = (_e = options.log) === null || _e === void 0 ? void 0 : _e.info) === null || _f === void 0 ? void 0 : _f.call(_e, `[meeting-reminders] ${options.action} reconciled ${detail}`);
            }
            else {
                summary.failed += 1;
                (_h = (_g = options.log) === null || _g === void 0 ? void 0 : _g.error) === null || _h === void 0 ? void 0 : _h.call(_g, `[meeting-reminders] ${options.action} did not match ${detail}`);
            }
        }
        catch (error) {
            summary.failed += 1;
            (_k = (_j = options.log) === null || _j === void 0 ? void 0 : _j.error) === null || _k === void 0 ? void 0 : _k.call(_j, `[meeting-reminders] ${options.action} failed for ${detail}:`, error);
        }
    }
    return summary;
}
exports.reconcileMeetingReminderClaims = reconcileMeetingReminderClaims;
async function runMeetingReminders(options) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3;
    const now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
    const dryRun = options.dryRun === true;
    const baseUrl = options.baseUrl || process.env.FRONTEND_URL || 'http://localhost:3000';
    const limit = typeof options.limit === 'number' &&
        Number.isFinite(options.limit) &&
        options.limit > 0
        ? Math.floor(options.limit)
        : undefined;
    const meetings = (await options.store.listMeetings())
        .map(asMeeting)
        .filter((meeting) => Boolean(meeting));
    const members = (await options.store.listMembers())
        .map(asMember)
        .filter((member) => Boolean(member));
    const rsvpRows = await options.store.listRsvps();
    const rsvpsByMeeting = rsvpRowsByMeeting(rsvpRows);
    const plans = [];
    for (const meeting of meetings) {
        const meetingId = meetingIdOf(meeting);
        const rsvps = meetingId ? ((_b = rsvpsByMeeting.get(meetingId)) !== null && _b !== void 0 ? _b : []) : [];
        plans.push(...(0, meeting_reminder_policy_1.buildReminderPlan)({
            meeting,
            members,
            rsvps,
            now,
        }));
    }
    plans.sort((a, b) => a.targetAt.localeCompare(b.targetAt) ||
        String(a.meeting.documentId).localeCompare(String(b.meeting.documentId)) ||
        a.kind.localeCompare(b.kind) ||
        String(a.member.id).localeCompare(String(b.member.id)));
    const summary = {
        dryRun,
        meetingsScanned: meetings.length,
        candidates: plans.length,
        deferred: 0,
        sent: 0,
        wouldSend: 0,
        skippedDuplicate: 0,
        inProgress: 0,
        ambiguousClaims: 0,
        unknown: 0,
        failed: 0,
        ledgerFailures: 0,
    };
    const claimLeaseMinutes = typeof options.claimLeaseMinutes === 'number' &&
        Number.isFinite(options.claimLeaseMinutes) &&
        options.claimLeaseMinutes > 0
        ? options.claimLeaseMinutes
        : exports.DEFAULT_CLAIM_LEASE_MINUTES;
    const newAttemptId = (_c = options.newAttemptId) !== null && _c !== void 0 ? _c : (() => node_crypto_1.default.randomUUID());
    const nowIso = now.toISOString();
    // The batch limit caps real delivery attempts, not ledger checks. Already
    // sent candidates are skipped without consuming the batch, otherwise a
    // backlog larger than the limit would keep re-checking the same first rows
    // and never reach the deferred ones.
    let attempts = 0;
    for (let index = 0; index < plans.length; index += 1) {
        if (limit !== undefined && attempts >= limit) {
            summary.deferred = plans.length - index;
            break;
        }
        const plan = plans[index];
        if (!plan)
            continue;
        if (dryRun) {
            let existing = null;
            try {
                existing = await options.store.findDelivery(plan.key);
            }
            catch (error) {
                summary.ledgerFailures += 1;
                (_e = (_d = options.log) === null || _d === void 0 ? void 0 : _d.error) === null || _e === void 0 ? void 0 : _e.call(_d, 'Meeting reminder ledger read failed; dry-run candidate skipped:', error);
                continue;
            }
            if ((existing === null || existing === void 0 ? void 0 : existing.status) === 'sent') {
                summary.skippedDuplicate += 1;
                continue;
            }
            if ((existing === null || existing === void 0 ? void 0 : existing.status) === 'claimed' &&
                claimIsRecent(existing, now, claimLeaseMinutes)) {
                summary.inProgress += 1;
                continue;
            }
            if (existing) {
                summary.ambiguousClaims += 1;
                continue;
            }
            if (!plan.member.email) {
                summary.failed += 1;
                (_g = (_f = options.log) === null || _f === void 0 ? void 0 : _f.warn) === null || _g === void 0 ? void 0 : _g.call(_f, `[meeting-reminders] eligible member ${String(plan.member.id)} has no email address; ${plan.kind} skipped`);
                continue;
            }
            attempts += 1;
            summary.wouldSend += 1;
            (_j = (_h = options.log) === null || _h === void 0 ? void 0 : _h.info) === null || _j === void 0 ? void 0 : _j.call(_h, `[meeting-reminders] dry run: would send ${plan.kind} for ${plan.meeting.documentId} to ${plan.member.email}`);
            continue;
        }
        if (!plan.member.email) {
            summary.failed += 1;
            (_l = (_k = options.log) === null || _k === void 0 ? void 0 : _k.warn) === null || _l === void 0 ? void 0 : _l.call(_k, `[meeting-reminders] eligible member ${String(plan.member.id)} has no email address; ${plan.kind} skipped`);
            continue;
        }
        const claim = {
            deliveryKey: plan.key,
            meetingDocumentId: plan.meeting.documentId,
            memberId: String(plan.member.id),
            kind: plan.kind,
            scheduledFor: plan.targetAt,
            recipient: plan.member.email,
            claimedAt: nowIso,
            attemptId: newAttemptId(),
        };
        let claimResult;
        try {
            claimResult = await options.store.claimDelivery(claim);
        }
        catch (error) {
            summary.ledgerFailures += 1;
            (_o = (_m = options.log) === null || _m === void 0 ? void 0 : _m.error) === null || _o === void 0 ? void 0 : _o.call(_m, 'Meeting reminder claim failed; delivery skipped:', error);
            continue;
        }
        if (claimResult.outcome === 'existing') {
            const existing = claimResult.delivery;
            if (existing.status === 'sent') {
                summary.skippedDuplicate += 1;
            }
            else if (existing.status === 'claimed' &&
                claimIsRecent(existing, now, claimLeaseMinutes)) {
                summary.inProgress += 1;
                (_q = (_p = options.log) === null || _p === void 0 ? void 0 : _p.info) === null || _q === void 0 ? void 0 : _q.call(_p, `[meeting-reminders] another run holds the claim for ${plan.key}`);
            }
            else {
                summary.ambiguousClaims += 1;
                (_s = (_r = options.log) === null || _r === void 0 ? void 0 : _r.error) === null || _s === void 0 ? void 0 : _s.call(_r, `[meeting-reminders] ambiguous claim ${plan.key} (${existing.status}, claimed ${(_t = existing.claimedAt) !== null && _t !== void 0 ? _t : 'unknown'}); not replayed automatically. Use the bounded claims reconciliation command.`);
            }
            continue;
        }
        attempts += 1;
        try {
            await options.mailer.send(renderReminderEmail(plan, baseUrl));
        }
        catch (error) {
            const definitive = isDefinitiveMailFailure(error);
            const failure = {
                kind: definitive ? 'definitive' : 'unknown',
                failedAt: nowIso,
                message: error instanceof Error ? error.message : String(error),
            };
            try {
                const marked = await options.store.markFailed(plan.key, claim.attemptId, failure);
                if (marked === 'lost') {
                    summary.ledgerFailures += 1;
                    (_v = (_u = options.log) === null || _u === void 0 ? void 0 : _u.error) === null || _v === void 0 ? void 0 : _v.call(_u, `Meeting reminder claim disappeared after a failed send (${plan.key}); not retrying automatically.`);
                }
                else if (definitive) {
                    summary.failed += 1;
                }
                else {
                    summary.unknown += 1;
                }
            }
            catch (markError) {
                summary.ledgerFailures += 1;
                (_x = (_w = options.log) === null || _w === void 0 ? void 0 : _w.error) === null || _x === void 0 ? void 0 : _x.call(_w, `Meeting reminder failed send could not be recorded (${plan.key}); claim remains ambiguous and will not be replayed automatically:`, markError);
            }
            (_z = (_y = options.log) === null || _y === void 0 ? void 0 : _y.error) === null || _z === void 0 ? void 0 : _z.call(_y, `Meeting reminder delivery failed (${plan.kind} ${plan.key}, ${definitive ? 'definitive' : 'unknown'}):`, error);
            continue;
        }
        summary.sent += 1;
        try {
            const marked = await options.store.markDelivered(plan.key, claim.attemptId, nowIso);
            if (!marked) {
                summary.ledgerFailures += 1;
                (_1 = (_0 = options.log) === null || _0 === void 0 ? void 0 : _0.error) === null || _1 === void 0 ? void 0 : _1.call(_0, `Meeting reminder was sent but its claim no longer matches (${plan.key}); not retrying automatically. Reconcile the claim explicitly.`);
            }
        }
        catch (error) {
            summary.ledgerFailures += 1;
            (_3 = (_2 = options.log) === null || _2 === void 0 ? void 0 : _2.error) === null || _3 === void 0 ? void 0 : _3.call(_2, `Meeting reminder was sent but the delivery ledger update failed (${plan.key}); the claim is ambiguous and will not be replayed automatically:`, error);
        }
    }
    return summary;
}
exports.runMeetingReminders = runMeetingReminders;
