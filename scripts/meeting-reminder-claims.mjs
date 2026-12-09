#!/usr/bin/env node

/**
 * Explicit operator reconciliation for meeting reminder claims.
 *
 * A normal reminder run never replays a claim it did not create. This command
 * is the deliberate next step after a crash or an ambiguous SMTP error:
 *
 *   pnpm --dir apps/strapi build
 *   pnpm --dir apps/strapi reminders:claims --action=report
 *   pnpm --dir apps/strapi reminders:claims --action=mark-sent --limit=1
 *   pnpm --dir apps/strapi reminders:claims --action=release --limit=1
 *
 * `mark-sent` asserts the operator verified delivery. `release` asserts the
 * message was not delivered, so a later normal run may claim it again.
 */

import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { prepareReconciliationEnv } from './reconciliation-env.mjs';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const actions = new Set(['report', 'mark-sent', 'release']);

function argumentsMap(argv) {
  const values = new Map();
  for (const argument of argv) {
    if (!argument.startsWith('--')) continue;
    const [key, ...rest] = argument.slice(2).split('=');
    values.set(key, rest.join('='));
  }
  return values;
}

function integerOption(value) {
  if (value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

const args = argumentsMap(process.argv.slice(2));
const action = args.get('action') ?? 'report';
if (!actions.has(action)) {
  console.error(
    `Unknown action "${action}". Use report, mark-sent, or release.`,
  );
  process.exitCode = 1;
} else {
  const runtimePath = path.join(
    appDir,
    'dist',
    'src',
    'api',
    'meeting',
    'meeting-reminder-runtime.js',
  );
  if (!existsSync(runtimePath)) {
    console.error('Build Strapi first: pnpm --dir apps/strapi build');
    process.exitCode = 1;
  } else {
    process.chdir(appDir);
    // Loading the CMS runs the normal bootstrap. This command is a bounded,
    // operator-driven reconciliation, so it must not start the reminder cron
    // even when the deployment normally enables it.
    process.env.MEETING_REMINDERS_ENABLED = prepareReconciliationEnv(
      process.env,
    ).MEETING_REMINDERS_ENABLED;
    console.log(
      '[meeting-reminders] cron registration is disabled for this command',
    );
    const require = createRequire(path.join(appDir, 'package.json'));
    const { compileStrapi, createStrapi } = require('@strapi/strapi');
    const appContext = await compileStrapi({
      appDir,
      autoReload: false,
      serveAdminPanel: false,
    });
    const strapi = createStrapi({
      ...appContext,
      autoReload: false,
      serveAdminPanel: false,
    });

    try {
      await strapi.load();
      const runtime = require(runtimePath);
      const summary = await runtime.runScheduledMeetingReminderReconciliation(
        strapi,
        {
          action,
          olderThanMinutes: integerOption(args.get('older-than-minutes')),
          limit: integerOption(args.get('limit')),
          now: new Date(),
          env: process.env,
        },
      );
      console.log(JSON.stringify(summary, null, 2));
    } catch (error) {
      console.error(
        '[meeting-reminders] claim reconciliation failed:',
        error instanceof Error ? error.stack : error,
      );
      process.exitCode = 1;
    } finally {
      await strapi.destroy();
    }
  }
}
