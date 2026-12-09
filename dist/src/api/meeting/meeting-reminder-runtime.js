"use strict";
/**
 * Strapi adapter and scheduler for meeting reminders.
 *
 * The job stays a plain function so it can be driven with a controlled clock
 * and a test mail transport. This module only connects it to live CMS records,
 * the persistent delivery ledger, the email plugin, and Strapi's cron service.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerMeetingReminderCron = exports.runScheduledMeetingReminderReconciliation = exports.runScheduledMeetingReminders = exports.ensureMeetingReminderDeliveryUniqueKey = exports.createStrapiReminderStore = exports.createStrapiMailer = exports.DELIVERY_UNIQUE_INDEX = exports.DELIVERY_TABLE = exports.DELIVERY_UID = exports.DEFAULT_REMINDER_CRON = void 0;
const meeting_reminder_job_1 = require("./meeting-reminder-job");
const meeting_store_1 = require("./meeting-store");
exports.DEFAULT_REMINDER_CRON = '0 */15 * * * *';
exports.DELIVERY_UID = 'api::meeting-reminder-delivery.meeting-reminder-delivery';
exports.DELIVERY_TABLE = 'meeting_reminder_deliveries';
exports.DELIVERY_UNIQUE_INDEX = 'meeting_reminder_deliveries_delivery_key_unique';
function emailServiceOf(strapi) {
    var _a, _b, _c, _d, _e;
    const plugin = (_a = (typeof strapi.plugin === 'function' ? strapi.plugin('email') : null)) !== null && _a !== void 0 ? _a : (_b = strapi.plugins) === null || _b === void 0 ? void 0 : _b['email'];
    if (!plugin)
        return null;
    if (typeof plugin.service === 'function') {
        return (_c = plugin.service('email')) !== null && _c !== void 0 ? _c : null;
    }
    return (_e = (_d = plugin.services) === null || _d === void 0 ? void 0 : _d['email']) !== null && _e !== void 0 ? _e : null;
}
function createStrapiMailer(strapi, env = process.env) {
    const service = emailServiceOf(strapi);
    if (!service || typeof service.send !== 'function')
        return null;
    const from = env.SMTP_DEFAULT_FROM;
    return {
        send: async (message) => {
            var _a;
            await ((_a = service.send) === null || _a === void 0 ? void 0 : _a.call(service, {
                ...message,
                ...(from ? { from } : {}),
            }));
        },
    };
}
exports.createStrapiMailer = createStrapiMailer;
function deliveryRecord(value) {
    return value && typeof value === 'object'
        ? value
        : null;
}
function deliveryText(value) {
    return typeof value === 'string' && value.trim() ? value : null;
}
/**
 * Normalize a ledger row.
 *
 * A row written before claims existed has no status. Those rows were only
 * created after a successful send, so a missing status means **sent** and
 * keeps existing delivered history authoritative across the schema change.
 */
function normalizeDelivery(value) {
    const row = deliveryRecord(value);
    if (!row || typeof row.deliveryKey !== 'string')
        return null;
    const status = typeof row.status === 'string' &&
        meeting_reminder_job_1.DELIVERY_STATUSES.includes(row.status)
        ? row.status
        : 'sent';
    return {
        id: row.id,
        deliveryKey: row.deliveryKey,
        status,
        claimedAt: deliveryText(row.claimedAt),
        sentAt: deliveryText(row.sentAt),
        recipient: deliveryText(row.recipient),
    };
}
function createStrapiReminderStore(strapi) {
    const meetingStore = strapi;
    const deliveryQuery = strapi.db.query(exports.DELIVERY_UID);
    const findByKey = async (deliveryKey) => normalizeDelivery(await deliveryQuery.findOne({
        where: { deliveryKey },
    }));
    const createClaim = async (claim) => {
        var _a;
        await ((_a = deliveryQuery.create) === null || _a === void 0 ? void 0 : _a.call(deliveryQuery, {
            data: {
                ...claim,
                status: 'claimed',
                sentAt: null,
                failedAt: null,
                failureKind: null,
                lastError: null,
            },
        }));
    };
    return {
        listMeetings: () => (0, meeting_store_1.listPublishedMeetings)(meetingStore),
        listMembers: () => (0, meeting_store_1.listMembers)(meetingStore),
        listRsvps: () => strapi.db.query('api::meeting-rsvp.meeting-rsvp').findMany({
            populate: ['meeting', 'member'],
        }),
        findDelivery: findByKey,
        claimDelivery: async (claim) => {
            var _a, _b;
            try {
                await createClaim(claim);
                return { outcome: 'claimed', claim };
            }
            catch (error) {
                let existing = await findByKey(claim.deliveryKey);
                if (!existing)
                    throw error;
                // A definitively failed send is safe to retry. Remove that row and
                // race for the same unique key again; the database still allows only
                // one claimant.
                if (existing.status === 'failed' && existing.id !== undefined) {
                    const released = await ((_a = deliveryQuery.delete) === null || _a === void 0 ? void 0 : _a.call(deliveryQuery, {
                        where: { id: existing.id, status: 'failed' },
                    }));
                    if (released) {
                        try {
                            await createClaim(claim);
                            return { outcome: 'claimed', claim };
                        }
                        catch (retryError) {
                            const after = await findByKey(claim.deliveryKey);
                            if (!after)
                                throw retryError;
                            return { outcome: 'existing', delivery: after };
                        }
                    }
                    existing = (_b = (await findByKey(claim.deliveryKey))) !== null && _b !== void 0 ? _b : existing;
                }
                return { outcome: 'existing', delivery: existing };
            }
        },
        markDelivered: async (deliveryKey, attemptId, sentAt) => {
            var _a, _b;
            const updated = await ((_a = deliveryQuery.update) === null || _a === void 0 ? void 0 : _a.call(deliveryQuery, {
                where: { deliveryKey, attemptId, status: 'claimed' },
                data: {
                    status: 'sent',
                    sentAt,
                    failedAt: null,
                    failureKind: null,
                    lastError: null,
                },
            }));
            return ((_b = normalizeDelivery(updated)) === null || _b === void 0 ? void 0 : _b.status) === 'sent';
        },
        markFailed: async (deliveryKey, attemptId, failure) => {
            var _a, _b;
            const status = failure.kind === 'definitive' ? 'failed' : 'unknown';
            const updated = await ((_a = deliveryQuery.update) === null || _a === void 0 ? void 0 : _a.call(deliveryQuery, {
                where: { deliveryKey, attemptId, status: 'claimed' },
                data: {
                    status,
                    failedAt: failure.failedAt,
                    failureKind: failure.kind,
                    lastError: failure.message.slice(0, 1000),
                },
            }));
            return ((_b = normalizeDelivery(updated)) === null || _b === void 0 ? void 0 : _b.status) === status ? status : 'lost';
        },
        listClaims: async (options) => {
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
                .filter((row) => Boolean(row));
        },
        markClaimSent: async (delivery, sentAt) => {
            var _a, _b;
            if (delivery.id === undefined)
                return false;
            const updated = await ((_a = deliveryQuery.update) === null || _a === void 0 ? void 0 : _a.call(deliveryQuery, {
                where: { id: delivery.id, status: delivery.status },
                data: {
                    status: 'sent',
                    sentAt,
                    failedAt: null,
                    failureKind: null,
                    lastError: null,
                },
            }));
            return ((_b = normalizeDelivery(updated)) === null || _b === void 0 ? void 0 : _b.status) === 'sent';
        },
        releaseClaim: async (delivery) => {
            var _a;
            if (delivery.id === undefined)
                return false;
            const deleted = await ((_a = deliveryQuery.delete) === null || _a === void 0 ? void 0 : _a.call(deliveryQuery, {
                where: { id: delivery.id, status: delivery.status },
            }));
            return Boolean(deleted);
        },
    };
}
exports.createStrapiReminderStore = createStrapiReminderStore;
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
async function ensureMeetingReminderDeliveryUniqueKey(strapi) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
    const connection = strapi.db
        .connection;
    if (!connection || typeof connection !== 'function')
        return false;
    try {
        if (!(await ((_b = (_a = connection.schema) === null || _a === void 0 ? void 0 : _a.hasTable) === null || _b === void 0 ? void 0 : _b.call(_a, exports.DELIVERY_TABLE)))) {
            return false;
        }
        if (((_c = connection.schema) === null || _c === void 0 ? void 0 : _c.hasIndex) &&
            (await connection.schema.hasIndex(exports.DELIVERY_TABLE, exports.DELIVERY_UNIQUE_INDEX))) {
            return true;
        }
        if (!connection.raw)
            return false;
        const duplicateRows = (await connection(exports.DELIVERY_TABLE)
            .select('delivery_key')
            .whereNotNull('delivery_key')
            .groupBy('delivery_key')
            .havingRaw('count(*) > 1'));
        if (duplicateRows.length > 0) {
            const keys = duplicateRows
                .map((row) => typeof row.delivery_key === 'string'
                ? row.delivery_key
                : '(unreadable key)')
                .slice(0, 10);
            (_e = (_d = strapi.log) === null || _d === void 0 ? void 0 : _d.error) === null || _e === void 0 ? void 0 : _e.call(_d, `[meeting-reminders] ${duplicateRows.length} duplicate delivery key(s) in ${exports.DELIVERY_TABLE}: ${keys.join(', ')}${duplicateRows.length > keys.length ? ', …' : ''}. The unique index was not created and the reminder job was not scheduled. No ledger rows were changed. Back up the table, verify which row matches the mail provider for each key, resolve the duplicates explicitly, then restart Strapi. See README.md, "Meeting reminder email job".`);
            return false;
        }
        await connection.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${exports.DELIVERY_UNIQUE_INDEX} ON ${exports.DELIVERY_TABLE} (delivery_key)`);
        (_g = (_f = strapi.log) === null || _f === void 0 ? void 0 : _f.info) === null || _g === void 0 ? void 0 : _g.call(_f, '[meeting-reminders] delivery ledger unique key is ready');
        return true;
    }
    catch (error) {
        (_j = (_h = strapi.log) === null || _h === void 0 ? void 0 : _h.error) === null || _j === void 0 ? void 0 : _j.call(_h, '[meeting-reminders] could not ensure the delivery ledger unique key:', error);
        return false;
    }
}
exports.ensureMeetingReminderDeliveryUniqueKey = ensureMeetingReminderDeliveryUniqueKey;
function positiveInteger(value) {
    if (value === undefined || value.trim() === '')
        return undefined;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}
function nonNegativeInteger(value) {
    if (value === undefined || value.trim() === '')
        return undefined;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}
function baseUrlFromEnv(env) {
    return (env.FRONTEND_URL || env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000');
}
/**
 * Actual job entry point used by cron and by an operator running a check.
 *
 * A dry run never sends and never records, so it is safe against the live
 * ledger. A real run requires the email plugin; if the transport is missing the
 * run fails before scanning so nothing is silently marked as delivered.
 */
async function runScheduledMeetingReminders(strapi, options = {}) {
    var _a, _b, _c, _d, _e, _f;
    const env = (_a = options.env) !== null && _a !== void 0 ? _a : process.env;
    const now = (_b = options.now) !== null && _b !== void 0 ? _b : new Date();
    const dryRun = env.MEETING_REMINDERS_DRY_RUN === 'true';
    const mailer = createStrapiMailer(strapi, env);
    if (!mailer && !dryRun) {
        throw new Error('Email service is not available; meeting reminders were not sent.');
    }
    const summary = await (0, meeting_reminder_job_1.runMeetingReminders)({
        store: createStrapiReminderStore(strapi),
        mailer: mailer !== null && mailer !== void 0 ? mailer : { send: async () => undefined },
        now,
        dryRun,
        limit: (_c = positiveInteger(env.MEETING_REMINDERS_BATCH_SIZE)) !== null && _c !== void 0 ? _c : meeting_reminder_job_1.DEFAULT_REMINDER_BATCH_SIZE,
        claimLeaseMinutes: (_d = positiveInteger(env.MEETING_REMINDERS_CLAIM_LEASE_MINUTES)) !== null && _d !== void 0 ? _d : meeting_reminder_job_1.DEFAULT_CLAIM_LEASE_MINUTES,
        baseUrl: baseUrlFromEnv(env),
        log: strapi.log,
    });
    (_f = (_e = strapi.log) === null || _e === void 0 ? void 0 : _e.info) === null || _f === void 0 ? void 0 : _f.call(_e, `[meeting-reminders] ${dryRun ? 'dry run' : 'run'} complete: ${summary.candidates} due, ${summary.sent} sent, ${summary.wouldSend} would send, ${summary.skippedDuplicate} already sent, ${summary.inProgress} in progress, ${summary.ambiguousClaims} ambiguous claims, ${summary.unknown} unknown sends, ${summary.failed} failed, ${summary.ledgerFailures} ledger failures, ${summary.deferred} deferred`);
    return summary;
}
exports.runScheduledMeetingReminders = runScheduledMeetingReminders;
async function runScheduledMeetingReminderReconciliation(strapi, options) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    const env = (_a = options.env) !== null && _a !== void 0 ? _a : process.env;
    const summary = await (0, meeting_reminder_job_1.reconcileMeetingReminderClaims)({
        store: createStrapiReminderStore(strapi),
        action: options.action,
        now: (_b = options.now) !== null && _b !== void 0 ? _b : new Date(),
        olderThanMinutes: (_d = (_c = options.olderThanMinutes) !== null && _c !== void 0 ? _c : nonNegativeInteger(env.MEETING_REMINDERS_RECONCILE_OLDER_THAN_MINUTES)) !== null && _d !== void 0 ? _d : 60,
        limit: (_f = (_e = options.limit) !== null && _e !== void 0 ? _e : positiveInteger(env.MEETING_REMINDERS_RECONCILE_LIMIT)) !== null && _f !== void 0 ? _f : meeting_reminder_job_1.DEFAULT_RECONCILE_LIMIT,
        log: strapi.log,
    });
    (_h = (_g = strapi.log) === null || _g === void 0 ? void 0 : _g.warn) === null || _h === void 0 ? void 0 : _h.call(_g, `[meeting-reminders] claim reconciliation ${summary.action}: scanned ${summary.scanned}, updated ${summary.updated}, failed ${summary.failed} (older than ${summary.olderThanMinutes} minutes, limit ${summary.limit})`);
    return summary;
}
exports.runScheduledMeetingReminderReconciliation = runScheduledMeetingReminderReconciliation;
/**
 * Register the fixed schedule only when the operator enables it.
 *
 * The default is off so deploying this code cannot mail production recipients
 * until the operator has configured SMTP and intentionally opted in.
 */
function registerMeetingReminderCron(strapi, env = process.env) {
    var _a;
    if (env.MEETING_REMINDERS_ENABLED !== 'true') {
        return { scheduled: false, reason: 'disabled' };
    }
    if (!strapi.cron || typeof strapi.cron.add !== 'function') {
        return { scheduled: false, reason: 'cron-unavailable' };
    }
    const expression = ((_a = env.MEETING_REMINDERS_CRON) === null || _a === void 0 ? void 0 : _a.trim()) || exports.DEFAULT_REMINDER_CRON;
    strapi.cron.add({
        meetingReminders: {
            task: async () => {
                await runScheduledMeetingReminders(strapi, { env });
            },
            options: expression,
        },
    });
    return { scheduled: true, expression };
}
exports.registerMeetingReminderCron = registerMeetingReminderCron;
