/**
 * Strapi adapter and scheduler for meeting reminders.
 *
 * The job stays a plain function so it can be driven with a controlled clock
 * and a test mail transport. This module only connects it to live CMS records,
 * the persistent delivery ledger, the email plugin, and Strapi's cron service.
 */

import type { PortalMember } from './meeting-policy';
import {
  DEFAULT_CLAIM_LEASE_MINUTES,
  DEFAULT_RECONCILE_LIMIT,
  DEFAULT_REMINDER_BATCH_SIZE,
  DELIVERY_STATUSES,
  type ClaimFailure,
  type ClaimResult,
  type DeliveryStatus,
  type ExistingDelivery,
  type ListClaimsOptions,
  type MailMessage,
  type MailTransport,
  type MarkFailedResult,
  type ReconcileAction,
  type ReconcileClaimsSummary,
  type ReminderClaim,
  type ReminderLogger,
  type ReminderRunSummary,
  type ReminderStore,
  reconcileMeetingReminderClaims,
  runMeetingReminders,
} from './meeting-reminder-job';
import {
  listMembers,
  listPublishedMeetings,
  type MeetingStore,
} from './meeting-store';

export const DEFAULT_REMINDER_CRON = '0 */15 * * * *';
export const DELIVERY_UID =
  'api::meeting-reminder-delivery.meeting-reminder-delivery';
export const DELIVERY_TABLE = 'meeting_reminder_deliveries';
export const DELIVERY_UNIQUE_INDEX =
  'meeting_reminder_deliveries_delivery_key_unique';

interface LedgerQueryBuilder {
  select: (...columns: string[]) => LedgerQueryBuilder;
  where: (condition: Record<string, unknown>) => LedgerQueryBuilder;
  whereNotNull: (column: string) => LedgerQueryBuilder;
  whereNot: (condition: Record<string, unknown>) => LedgerQueryBuilder;
  groupBy: (column: string) => LedgerQueryBuilder;
  havingRaw: (sql: string) => LedgerQueryBuilder;
  orderByRaw: (sql: string) => LedgerQueryBuilder;
  orderBy: (column: string, direction?: string) => LedgerQueryBuilder;
  first: () => Promise<Record<string, unknown> | undefined>;
  del: () => Promise<number>;
}

interface LedgerConnection {
  (table: string): LedgerQueryBuilder;
  raw?: (sql: string) => Promise<unknown>;
  schema?: {
    hasTable?: (table: string) => Promise<boolean>;
    hasIndex?: (table: string, indexName: string) => Promise<boolean>;
  };
}

interface EmailService {
  send?: (options: Record<string, unknown>) => Promise<unknown>;
}

interface EmailPlugin {
  services?: Record<string, EmailService>;
  service?: (name: string) => EmailService;
}

export interface ReminderStrapi extends MeetingStore {
  plugins?: Record<string, EmailPlugin>;
  plugin?: (name: string) => EmailPlugin | null;
  log?: ReminderLogger;
  cron?: {
    add?: (tasks: Record<string, unknown>) => unknown;
  };
}

export interface ScheduledReminderOptions {
  now?: Date;
  env?: NodeJS.ProcessEnv;
}

function emailServiceOf(strapi: ReminderStrapi): EmailService | null {
  const plugin =
    (typeof strapi.plugin === 'function' ? strapi.plugin('email') : null) ??
    strapi.plugins?.['email'];

  if (!plugin) return null;
  if (typeof plugin.service === 'function') {
    return plugin.service('email') ?? null;
  }
  return plugin.services?.['email'] ?? null;
}

export function createStrapiMailer(
  strapi: ReminderStrapi,
  env: NodeJS.ProcessEnv = process.env,
): MailTransport | null {
  const service = emailServiceOf(strapi);
  if (!service || typeof service.send !== 'function') return null;

  const from = env.SMTP_DEFAULT_FROM;
  return {
    send: async (message: MailMessage) => {
      await service.send?.({
        ...message,
        ...(from ? { from } : {}),
      });
    },
  };
}

function deliveryRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : null;
}

function deliveryText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * Normalize a ledger row.
 *
 * A row written before claims existed has no status. Those rows were only
 * created after a successful send, so a missing status means **sent** and
 * keeps existing delivered history authoritative across the schema change.
 */
function normalizeDelivery(value: unknown): ExistingDelivery | null {
  const row = deliveryRecord(value);
  if (!row || typeof row.deliveryKey !== 'string') return null;

  const status =
    typeof row.status === 'string' &&
    (DELIVERY_STATUSES as readonly string[]).includes(row.status)
      ? (row.status as DeliveryStatus)
      : 'sent';

  return {
    id: row.id as number | string | undefined,
    deliveryKey: row.deliveryKey,
    status,
    claimedAt: deliveryText(row.claimedAt),
    sentAt: deliveryText(row.sentAt),
    recipient: deliveryText(row.recipient),
  };
}

export function createStrapiReminderStore(
  strapi: ReminderStrapi,
): ReminderStore {
  const meetingStore = strapi as unknown as MeetingStore;
  const deliveryQuery = strapi.db.query(DELIVERY_UID);

  const findByKey = async (deliveryKey: string) =>
    normalizeDelivery(
      await deliveryQuery.findOne({
        where: { deliveryKey },
      }),
    );

  const createClaim = async (claim: ReminderClaim) => {
    await deliveryQuery.create?.({
      data: {
        ...claim,
        status: 'claimed',
        sentAt: null,
        failedAt: null,
        failureKind: null,
        lastError: null,
      },
    });
  };

  return {
    listMeetings: () => listPublishedMeetings(meetingStore),
    listMembers: () => listMembers(meetingStore) as Promise<PortalMember[]>,
    listRsvps: () =>
      strapi.db.query('api::meeting-rsvp.meeting-rsvp').findMany({
        populate: ['meeting', 'member'],
      }),
    findDelivery: findByKey,
    claimDelivery: async (claim: ReminderClaim): Promise<ClaimResult> => {
      try {
        await createClaim(claim);
        return { outcome: 'claimed', claim };
      } catch (error) {
        let existing = await findByKey(claim.deliveryKey);
        if (!existing) throw error;

        // A definitively failed send is safe to retry. Remove that row and
        // race for the same unique key again; the database still allows only
        // one claimant.
        if (existing.status === 'failed' && existing.id !== undefined) {
          const released = await deliveryQuery.delete?.({
            where: { id: existing.id, status: 'failed' },
          });

          if (released) {
            try {
              await createClaim(claim);
              return { outcome: 'claimed', claim };
            } catch (retryError) {
              const after = await findByKey(claim.deliveryKey);
              if (!after) throw retryError;
              return { outcome: 'existing', delivery: after };
            }
          }

          existing = (await findByKey(claim.deliveryKey)) ?? existing;
        }

        return { outcome: 'existing', delivery: existing };
      }
    },
    markDelivered: async (
      deliveryKey: string,
      attemptId: string,
      sentAt: string,
    ): Promise<boolean> => {
      const updated = await deliveryQuery.update?.({
        where: { deliveryKey, attemptId, status: 'claimed' },
        data: {
          status: 'sent',
          sentAt,
          failedAt: null,
          failureKind: null,
          lastError: null,
        },
      });
      return normalizeDelivery(updated)?.status === 'sent';
    },
    markFailed: async (
      deliveryKey: string,
      attemptId: string,
      failure: ClaimFailure,
    ): Promise<MarkFailedResult> => {
      const status = failure.kind === 'definitive' ? 'failed' : 'unknown';
      const updated = await deliveryQuery.update?.({
        where: { deliveryKey, attemptId, status: 'claimed' },
        data: {
          status,
          failedAt: failure.failedAt,
          failureKind: failure.kind,
          lastError: failure.message.slice(0, 1000),
        },
      });
      return normalizeDelivery(updated)?.status === status ? status : 'lost';
    },
    listClaims: async (
      options: ListClaimsOptions,
    ): Promise<ExistingDelivery[]> => {
      const rows = await deliveryQuery.findMany({
        where: {
          status: { $in: ['claimed', 'unknown'] },
          claimedAt: { $lt: options.claimedBefore },
        },
        sort: ['claimedAt:asc'],
        limit: options.limit,
      });

      return rows
        .map(normalizeDelivery)
        .filter((row): row is ExistingDelivery => Boolean(row));
    },
    markClaimSent: async (
      delivery: ExistingDelivery,
      sentAt: string,
    ): Promise<boolean> => {
      if (delivery.id === undefined) return false;
      const updated = await deliveryQuery.update?.({
        where: { id: delivery.id, status: delivery.status },
        data: {
          status: 'sent',
          sentAt,
          failedAt: null,
          failureKind: null,
          lastError: null,
        },
      });
      return normalizeDelivery(updated)?.status === 'sent';
    },
    releaseClaim: async (delivery: ExistingDelivery): Promise<boolean> => {
      if (delivery.id === undefined) return false;
      const deleted = await deliveryQuery.delete?.({
        where: { id: delivery.id, status: delivery.status },
      });
      return Boolean(deleted);
    },
  };
}

/**
 * Ensure the delivery key is actually unique in the database.
 *
 * Strapi's content-type `unique` option is not sufficient on every supported
 * database/version: a local SQLite database can be created without the index.
 * The claim protocol depends on the database rejecting a second insert, so the
 * bootstrap checks the real index and creates it when missing.
 *
 * Duplicate physical rows for one logical key are never deleted automatically.
 * A duplicate can mean a previous crash between send and commit, a manual
 * restore, or two environments merged into one database; deleting a row could
 * erase the only evidence that a member was already mailed, and keeping the
 * wrong one could send a second message. The check therefore fails closed: it
 * changes nothing, reports the affected keys, and the caller does not schedule
 * the job. An operator backs up and reconciles the table deliberately, using the
 * steps in README.md when the key duplicates are understood.
 */
export async function ensureMeetingReminderDeliveryUniqueKey(
  strapi: ReminderStrapi,
): Promise<boolean> {
  const connection = (strapi.db as unknown as { connection?: LedgerConnection })
    .connection;

  if (!connection || typeof connection !== 'function') return false;

  try {
    if (!(await connection.schema?.hasTable?.(DELIVERY_TABLE))) {
      return false;
    }

    if (
      connection.schema?.hasIndex &&
      (await connection.schema.hasIndex(DELIVERY_TABLE, DELIVERY_UNIQUE_INDEX))
    ) {
      return true;
    }

    if (!connection.raw) return false;

    const duplicateRows = (await connection(DELIVERY_TABLE)
      .select('delivery_key')
      .whereNotNull('delivery_key')
      .groupBy('delivery_key')
      .havingRaw('count(*) > 1')) as unknown as Array<Record<string, unknown>>;

    if (duplicateRows.length > 0) {
      const keys = duplicateRows
        .map((row) =>
          typeof row.delivery_key === 'string'
            ? row.delivery_key
            : '(unreadable key)',
        )
        .slice(0, 10);
      strapi.log?.error?.(
        `[meeting-reminders] ${duplicateRows.length} duplicate delivery key(s) in ${DELIVERY_TABLE}: ${keys.join(', ')}${
          duplicateRows.length > keys.length ? ', …' : ''
        }. The unique index was not created and the reminder job was not scheduled. No ledger rows were changed. Back up the table, verify which row matches the mail provider for each key, resolve the duplicates explicitly, then restart Strapi. See README.md, "Meeting reminder email job".`,
      );
      return false;
    }

    await connection.raw(
      `CREATE UNIQUE INDEX IF NOT EXISTS ${DELIVERY_UNIQUE_INDEX} ON ${DELIVERY_TABLE} (delivery_key)`,
    );
    strapi.log?.info?.(
      '[meeting-reminders] delivery ledger unique key is ready',
    );
    return true;
  } catch (error) {
    strapi.log?.error?.(
      '[meeting-reminders] could not ensure the delivery ledger unique key:',
      error,
    );
    return false;
  }
}

function positiveInteger(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function nonNegativeInteger(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function baseUrlFromEnv(env: NodeJS.ProcessEnv): string {
  return (
    env.FRONTEND_URL || env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'
  );
}

/**
 * Actual job entry point used by cron and by an operator running a check.
 *
 * A dry run never sends and never records, so it is safe against the live
 * ledger. A real run requires the email plugin; if the transport is missing the
 * run fails before scanning so nothing is silently marked as delivered.
 */
export async function runScheduledMeetingReminders(
  strapi: ReminderStrapi,
  options: ScheduledReminderOptions = {},
): Promise<ReminderRunSummary> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const dryRun = env.MEETING_REMINDERS_DRY_RUN === 'true';
  const mailer = createStrapiMailer(strapi, env);

  if (!mailer && !dryRun) {
    throw new Error(
      'Email service is not available; meeting reminders were not sent.',
    );
  }

  const summary = await runMeetingReminders({
    store: createStrapiReminderStore(strapi),
    mailer: mailer ?? { send: async () => undefined },
    now,
    dryRun,
    limit:
      positiveInteger(env.MEETING_REMINDERS_BATCH_SIZE) ??
      DEFAULT_REMINDER_BATCH_SIZE,
    claimLeaseMinutes:
      positiveInteger(env.MEETING_REMINDERS_CLAIM_LEASE_MINUTES) ??
      DEFAULT_CLAIM_LEASE_MINUTES,
    baseUrl: baseUrlFromEnv(env),
    log: strapi.log,
  });

  strapi.log?.info?.(
    `[meeting-reminders] ${dryRun ? 'dry run' : 'run'} complete: ${summary.candidates} due, ${summary.sent} sent, ${summary.wouldSend} would send, ${summary.skippedDuplicate} already sent, ${summary.inProgress} in progress, ${summary.ambiguousClaims} ambiguous claims, ${summary.unknown} unknown sends, ${summary.failed} failed, ${summary.ledgerFailures} ledger failures, ${summary.deferred} deferred`,
  );

  return summary;
}

/**
 * Explicit, bounded operator reconciliation for claims left by a crash or an
 * ambiguous SMTP failure. This is intentionally separate from a normal run and
 * never replays a claim unless the operator chooses `mark-sent` or `release`.
 */
export interface ScheduledReconcileOptions {
  action: ReconcileAction;
  olderThanMinutes?: number;
  limit?: number;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}

export async function runScheduledMeetingReminderReconciliation(
  strapi: ReminderStrapi,
  options: ScheduledReconcileOptions,
): Promise<ReconcileClaimsSummary> {
  const env = options.env ?? process.env;
  const summary = await reconcileMeetingReminderClaims({
    store: createStrapiReminderStore(strapi),
    action: options.action,
    now: options.now ?? new Date(),
    olderThanMinutes:
      options.olderThanMinutes ??
      nonNegativeInteger(env.MEETING_REMINDERS_RECONCILE_OLDER_THAN_MINUTES) ??
      60,
    limit:
      options.limit ??
      positiveInteger(env.MEETING_REMINDERS_RECONCILE_LIMIT) ??
      DEFAULT_RECONCILE_LIMIT,
    log: strapi.log,
  });

  strapi.log?.warn?.(
    `[meeting-reminders] claim reconciliation ${summary.action}: scanned ${summary.scanned}, updated ${summary.updated}, failed ${summary.failed} (older than ${summary.olderThanMinutes} minutes, limit ${summary.limit})`,
  );

  return summary;
}

export interface CronRegistration {
  scheduled: boolean;
  reason?: 'disabled' | 'cron-unavailable' | 'ledger-unavailable';
  expression?: string;
}

/**
 * Register the fixed schedule only when the operator enables it.
 *
 * The default is off so deploying this code cannot mail production recipients
 * until the operator has configured SMTP and intentionally opted in.
 */
export function registerMeetingReminderCron(
  strapi: Pick<ReminderStrapi, 'cron'> & Partial<ReminderStrapi>,
  env: NodeJS.ProcessEnv = process.env,
): CronRegistration {
  if (env.MEETING_REMINDERS_ENABLED !== 'true') {
    return { scheduled: false, reason: 'disabled' };
  }

  if (!strapi.cron || typeof strapi.cron.add !== 'function') {
    return { scheduled: false, reason: 'cron-unavailable' };
  }

  const expression =
    env.MEETING_REMINDERS_CRON?.trim() || DEFAULT_REMINDER_CRON;

  strapi.cron.add({
    meetingReminders: {
      task: async () => {
        await runScheduledMeetingReminders(strapi as ReminderStrapi, { env });
      },
      options: expression,
    },
  });

  return { scheduled: true, expression };
}
