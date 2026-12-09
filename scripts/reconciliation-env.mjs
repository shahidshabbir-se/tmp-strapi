/**
 * Environment for the one-shot reminder claim reconciliation command.
 *
 * `strapi.load()` runs the normal bootstrap, which registers the reminder cron
 * when `MEETING_REMINDERS_ENABLED=true`. A reconciliation command must never
 * start a scheduler: the operator asked for one bounded report or update, and a
 * second process running the job could mail members while they inspect claims.
 * The CLI therefore forces the switch off for its own process before loading.
 */

/** @param {NodeJS.ProcessEnv} env */
export function prepareReconciliationEnv(env) {
  return { ...env, MEETING_REMINDERS_ENABLED: 'false' };
}
