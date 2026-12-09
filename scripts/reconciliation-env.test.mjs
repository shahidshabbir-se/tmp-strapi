import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { registerMeetingReminderCron } from '../src/api/meeting/meeting-reminder-runtime.ts';
import { prepareReconciliationEnv } from './reconciliation-env.mjs';

describe('Reminder claim reconciliation environment', () => {
  it('never lets the loaded CMS start the reminder cron', () => {
    const env = prepareReconciliationEnv({
      MEETING_REMINDERS_ENABLED: 'true',
      MEETING_REMINDERS_CRON: '0 */15 * * * *',
    });

    assert.strictEqual(env.MEETING_REMINDERS_ENABLED, 'false');

    let registered = false;
    const cron = {
      add: () => {
        registered = true;
      },
    };
    const result = registerMeetingReminderCron({ cron }, env);

    assert.deepStrictEqual(result, { scheduled: false, reason: 'disabled' });
    assert.strictEqual(registered, false);
  });
});
