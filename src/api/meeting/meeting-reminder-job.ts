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

import crypto from 'node:crypto';

import type { PortalMember } from './meeting-policy';
import type {
  ReminderKind,
  ReminderMeeting,
  ReminderPlan,
} from './meeting-reminder-policy';
import { buildReminderPlan } from './meeting-reminder-policy';

export const DEFAULT_REMINDER_BATCH_SIZE = 250;
export const DEFAULT_CLAIM_LEASE_MINUTES = 30;
export const DEFAULT_RECONCILE_LIMIT = 10;

export const DELIVERY_STATUSES = [
  'claimed',
  'sent',
  'failed',
  'unknown',
] as const;

export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export interface ReminderClaim {
  deliveryKey: string;
  meetingDocumentId: string;
  memberId: string;
  kind: ReminderKind;
  scheduledFor: string;
  recipient: string;
  claimedAt: string;
  attemptId: string;
}

export interface ExistingDelivery {
  id?: number | string;
  deliveryKey: string;
  status: DeliveryStatus;
  claimedAt: string | null;
  sentAt: string | null;
  recipient: string | null;
}

export interface ClaimFailure {
  kind: 'definitive' | 'unknown';
  failedAt: string;
  message: string;
}

export type ClaimResult =
  | { outcome: 'claimed'; claim: ReminderClaim }
  | { outcome: 'existing'; delivery: ExistingDelivery };

export type MarkFailedResult = 'failed' | 'unknown' | 'lost';

export interface ListClaimsOptions {
  claimedBefore: string;
  limit: number;
}

export interface ReminderStore {
  listMeetings: () => Promise<unknown[]>;
  listMembers: () => Promise<PortalMember[]>;
  listRsvps: () => Promise<unknown[]>;
  findDelivery: (deliveryKey: string) => Promise<ExistingDelivery | null>;
  claimDelivery: (claim: ReminderClaim) => Promise<ClaimResult>;
  markDelivered: (
    deliveryKey: string,
    attemptId: string,
    sentAt: string,
  ) => Promise<boolean>;
  markFailed: (
    deliveryKey: string,
    attemptId: string,
    failure: ClaimFailure,
  ) => Promise<MarkFailedResult>;
  listClaims: (options: ListClaimsOptions) => Promise<ExistingDelivery[]>;
  markClaimSent: (
    delivery: ExistingDelivery,
    sentAt: string,
  ) => Promise<boolean>;
  releaseClaim: (delivery: ExistingDelivery) => Promise<boolean>;
}

export interface MailMessage {
  to: string;
  from?: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  send: (message: MailMessage) => Promise<unknown>;
}

export interface ReminderLogger {
  info?: (...args: unknown[]) => void;
  warn?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

export interface RunMeetingRemindersOptions {
  store: ReminderStore;
  mailer: MailTransport;
  now?: Date;
  dryRun?: boolean;
  limit?: number;
  baseUrl?: string;
  log?: ReminderLogger;
  claimLeaseMinutes?: number;
  newAttemptId?: () => string;
}

export interface ReminderRunSummary {
  dryRun: boolean;
  meetingsScanned: number;
  candidates: number;
  deferred: number;
  sent: number;
  wouldSend: number;
  skippedDuplicate: number;
  inProgress: number;
  ambiguousClaims: number;
  unknown: number;
  failed: number;
  ledgerFailures: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null;
}

function asMember(value: unknown): PortalMember | null {
  const record = asRecord(value);
  if (!record || record.id === undefined || record.id === null) return null;

  return {
    id: record.id as number | string,
    username: typeof record.username === 'string' ? record.username : null,
    email: typeof record.email === 'string' ? record.email : null,
    fullName: typeof record.fullName === 'string' ? record.fullName : null,
    blocked: record.blocked === true,
    membershipCategories: record.membershipCategories,
  };
}

function asMeeting(value: unknown): ReminderMeeting | null {
  const record = asRecord(value);
  if (!record || typeof record.documentId !== 'string') return null;
  return record as ReminderMeeting;
}

function meetingIdOf(value: unknown): string | null {
  const record = asRecord(value);
  const id = record?.id;
  if (typeof id === 'string' || typeof id === 'number') return String(id);
  return null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInstant(
  value: string | null | undefined,
  timeZone: string,
): string {
  if (typeof value !== 'string' || !value.trim()) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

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
  } catch {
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

function meetingPageUrl(baseUrl: string, documentId: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/dashboard/meetings/${encodeURIComponent(documentId)}`;
}

function recipientName(member: PortalMember): string {
  const fullName =
    typeof member.fullName === 'string' ? member.fullName.trim() : '';
  if (fullName) return fullName;
  const username =
    typeof member.username === 'string' ? member.username.trim() : '';
  return username || 'member';
}

/**
 * Render one fixed-offset message. Only fields already resolved for this
 * recipient are included; the message never carries a roster or another
 * member's response.
 */
export function renderReminderEmail(
  plan: ReminderPlan,
  baseUrl: string,
): MailMessage {
  const title = (plan.meeting.title ?? 'Meeting').trim() || 'Meeting';
  const timeZone = plan.meeting.timeZone?.trim() || 'UTC';
  const meetingUrl = meetingPageUrl(baseUrl, plan.meeting.documentId ?? '');
  const greeting = `Hello ${recipientName(plan.member)},`;
  const location = plan.meeting.location?.trim();
  const joinUrl = plan.meeting.joinUrl?.trim();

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
      to: plan.member.email ?? '',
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
    to: plan.member.email ?? '',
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

function rsvpRowsByMeeting(rows: readonly unknown[]) {
  const grouped = new Map<string, unknown[]>();

  for (const row of rows) {
    const record = asRecord(row);
    if (!record) continue;
    const meetingId = meetingIdOf(record.meeting);
    if (!meetingId) continue;
    const existing = grouped.get(meetingId) ?? [];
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

function isDefinitiveMailFailure(error: unknown): boolean {
  const record = asRecord(error);
  if (!record) return false;

  const code = typeof record.code === 'string' ? record.code.toUpperCase() : '';
  if (DEFINITIVE_MAIL_CODES.has(code)) return true;

  const responseCode = Number(record.responseCode);
  return Number.isInteger(responseCode) && responseCode >= 500;
}

function claimIsRecent(
  delivery: ExistingDelivery,
  now: Date,
  leaseMinutes: number,
): boolean {
  if (!delivery.claimedAt) return false;
  const claimedAt = Date.parse(delivery.claimedAt);
  if (Number.isNaN(claimedAt)) return false;
  return now.getTime() - claimedAt < leaseMinutes * 60 * 1000;
}

export type ReconcileAction = 'report' | 'mark-sent' | 'release';

export interface ReconcileClaimsOptions {
  store: ReminderStore;
  action: ReconcileAction;
  now?: Date;
  olderThanMinutes?: number;
  limit?: number;
  log?: ReminderLogger;
}

export interface ReconcileClaimsSummary {
  action: ReconcileAction;
  olderThanMinutes: number;
  limit: number;
  scanned: number;
  updated: number;
  failed: number;
}

function boundedPositiveInteger(
  value: number | undefined,
  fallback: number,
  maximum: number,
): number {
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
export async function reconcileMeetingReminderClaims(
  options: ReconcileClaimsOptions,
): Promise<ReconcileClaimsSummary> {
  const now = options.now ?? new Date();
  const olderThanMinutes =
    typeof options.olderThanMinutes === 'number' &&
    Number.isFinite(options.olderThanMinutes) &&
    options.olderThanMinutes >= 0
      ? Math.floor(options.olderThanMinutes)
      : 60;
  const limit = boundedPositiveInteger(
    options.limit,
    DEFAULT_RECONCILE_LIMIT,
    100,
  );
  const claimedBefore = new Date(
    now.getTime() - olderThanMinutes * 60 * 1000,
  ).toISOString();

  const claims = await options.store.listClaims({ claimedBefore, limit });
  const summary: ReconcileClaimsSummary = {
    action: options.action,
    olderThanMinutes,
    limit,
    scanned: claims.length,
    updated: 0,
    failed: 0,
  };

  for (const claim of claims) {
    const detail = `${claim.deliveryKey} (${claim.status}, claimed ${claim.claimedAt ?? 'unknown'})`;

    if (options.action === 'report') {
      options.log?.warn?.(`[meeting-reminders] ambiguous claim: ${detail}`);
      continue;
    }

    try {
      const changed =
        options.action === 'mark-sent'
          ? await options.store.markClaimSent(claim, now.toISOString())
          : await options.store.releaseClaim(claim);
      if (changed) {
        summary.updated += 1;
        options.log?.info?.(
          `[meeting-reminders] ${options.action} reconciled ${detail}`,
        );
      } else {
        summary.failed += 1;
        options.log?.error?.(
          `[meeting-reminders] ${options.action} did not match ${detail}`,
        );
      }
    } catch (error) {
      summary.failed += 1;
      options.log?.error?.(
        `[meeting-reminders] ${options.action} failed for ${detail}:`,
        error,
      );
    }
  }

  return summary;
}

export async function runMeetingReminders(
  options: RunMeetingRemindersOptions,
): Promise<ReminderRunSummary> {
  const now = options.now ?? new Date();
  const dryRun = options.dryRun === true;
  const baseUrl =
    options.baseUrl || process.env.FRONTEND_URL || 'http://localhost:3000';
  const limit =
    typeof options.limit === 'number' &&
    Number.isFinite(options.limit) &&
    options.limit > 0
      ? Math.floor(options.limit)
      : undefined;

  const meetings = (await options.store.listMeetings())
    .map(asMeeting)
    .filter((meeting): meeting is ReminderMeeting => Boolean(meeting));
  const members = (await options.store.listMembers())
    .map(asMember)
    .filter((member): member is PortalMember => Boolean(member));
  const rsvpRows = await options.store.listRsvps();
  const rsvpsByMeeting = rsvpRowsByMeeting(rsvpRows);

  const plans: ReminderPlan[] = [];
  for (const meeting of meetings) {
    const meetingId = meetingIdOf(meeting);
    const rsvps = meetingId ? (rsvpsByMeeting.get(meetingId) ?? []) : [];
    plans.push(
      ...buildReminderPlan({
        meeting,
        members,
        rsvps,
        now,
      }),
    );
  }

  plans.sort(
    (a, b) =>
      a.targetAt.localeCompare(b.targetAt) ||
      String(a.meeting.documentId).localeCompare(
        String(b.meeting.documentId),
      ) ||
      a.kind.localeCompare(b.kind) ||
      String(a.member.id).localeCompare(String(b.member.id)),
  );

  const summary: ReminderRunSummary = {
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

  const claimLeaseMinutes =
    typeof options.claimLeaseMinutes === 'number' &&
    Number.isFinite(options.claimLeaseMinutes) &&
    options.claimLeaseMinutes > 0
      ? options.claimLeaseMinutes
      : DEFAULT_CLAIM_LEASE_MINUTES;
  const newAttemptId = options.newAttemptId ?? (() => crypto.randomUUID());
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
    if (!plan) continue;

    if (dryRun) {
      let existing: ExistingDelivery | null = null;
      try {
        existing = await options.store.findDelivery(plan.key);
      } catch (error) {
        summary.ledgerFailures += 1;
        options.log?.error?.(
          'Meeting reminder ledger read failed; dry-run candidate skipped:',
          error,
        );
        continue;
      }

      if (existing?.status === 'sent') {
        summary.skippedDuplicate += 1;
        continue;
      }
      if (
        existing?.status === 'claimed' &&
        claimIsRecent(existing, now, claimLeaseMinutes)
      ) {
        summary.inProgress += 1;
        continue;
      }
      if (existing) {
        summary.ambiguousClaims += 1;
        continue;
      }

      if (!plan.member.email) {
        summary.failed += 1;
        options.log?.warn?.(
          `[meeting-reminders] eligible member ${String(plan.member.id)} has no email address; ${plan.kind} skipped`,
        );
        continue;
      }

      attempts += 1;
      summary.wouldSend += 1;
      options.log?.info?.(
        `[meeting-reminders] dry run: would send ${plan.kind} for ${plan.meeting.documentId} to ${plan.member.email}`,
      );
      continue;
    }

    if (!plan.member.email) {
      summary.failed += 1;
      options.log?.warn?.(
        `[meeting-reminders] eligible member ${String(plan.member.id)} has no email address; ${plan.kind} skipped`,
      );
      continue;
    }

    const claim: ReminderClaim = {
      deliveryKey: plan.key,
      meetingDocumentId: plan.meeting.documentId as string,
      memberId: String(plan.member.id),
      kind: plan.kind,
      scheduledFor: plan.targetAt,
      recipient: plan.member.email,
      claimedAt: nowIso,
      attemptId: newAttemptId(),
    };

    let claimResult: ClaimResult;
    try {
      claimResult = await options.store.claimDelivery(claim);
    } catch (error) {
      summary.ledgerFailures += 1;
      options.log?.error?.(
        'Meeting reminder claim failed; delivery skipped:',
        error,
      );
      continue;
    }

    if (claimResult.outcome === 'existing') {
      const existing = claimResult.delivery;
      if (existing.status === 'sent') {
        summary.skippedDuplicate += 1;
      } else if (
        existing.status === 'claimed' &&
        claimIsRecent(existing, now, claimLeaseMinutes)
      ) {
        summary.inProgress += 1;
        options.log?.info?.(
          `[meeting-reminders] another run holds the claim for ${plan.key}`,
        );
      } else {
        summary.ambiguousClaims += 1;
        options.log?.error?.(
          `[meeting-reminders] ambiguous claim ${plan.key} (${existing.status}, claimed ${existing.claimedAt ?? 'unknown'}); not replayed automatically. Use the bounded claims reconciliation command.`,
        );
      }
      continue;
    }

    attempts += 1;

    try {
      await options.mailer.send(renderReminderEmail(plan, baseUrl));
    } catch (error) {
      const definitive = isDefinitiveMailFailure(error);
      const failure: ClaimFailure = {
        kind: definitive ? 'definitive' : 'unknown',
        failedAt: nowIso,
        message: error instanceof Error ? error.message : String(error),
      };

      try {
        const marked = await options.store.markFailed(
          plan.key,
          claim.attemptId,
          failure,
        );
        if (marked === 'lost') {
          summary.ledgerFailures += 1;
          options.log?.error?.(
            `Meeting reminder claim disappeared after a failed send (${plan.key}); not retrying automatically.`,
          );
        } else if (definitive) {
          summary.failed += 1;
        } else {
          summary.unknown += 1;
        }
      } catch (markError) {
        summary.ledgerFailures += 1;
        options.log?.error?.(
          `Meeting reminder failed send could not be recorded (${plan.key}); claim remains ambiguous and will not be replayed automatically:`,
          markError,
        );
      }

      options.log?.error?.(
        `Meeting reminder delivery failed (${plan.kind} ${plan.key}, ${definitive ? 'definitive' : 'unknown'}):`,
        error,
      );
      continue;
    }

    summary.sent += 1;

    try {
      const marked = await options.store.markDelivered(
        plan.key,
        claim.attemptId,
        nowIso,
      );
      if (!marked) {
        summary.ledgerFailures += 1;
        options.log?.error?.(
          `Meeting reminder was sent but its claim no longer matches (${plan.key}); not retrying automatically. Reconcile the claim explicitly.`,
        );
      }
    } catch (error) {
      summary.ledgerFailures += 1;
      options.log?.error?.(
        `Meeting reminder was sent but the delivery ledger update failed (${plan.key}); the claim is ambiguous and will not be replayed automatically:`,
        error,
      );
    }
  }

  return summary;
}
