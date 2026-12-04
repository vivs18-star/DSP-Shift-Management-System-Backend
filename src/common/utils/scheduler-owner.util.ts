/**
 * PM2 cluster mode (ecosystem.config.js uses `instances: "max"`) starts one
 * process per core, and each would otherwise register every @Cron handler —
 * so a job scheduled once per minute runs N times per minute.
 *
 * Only worker 0 owns the scheduler. Processes with no NODE_APP_INSTANCE are not
 * under PM2 at all (local dev, Docker, the e2e suite, and the CLI scripts that
 * bootstrap AppModule), and must keep running every job.
 */
export function isSchedulerOwner(): boolean {
  const instance = process.env.NODE_APP_INSTANCE;
  if (instance === undefined || instance.trim() === '') return true;
  return instance.trim() === '0';
}

/** Startup line so it is obvious from the logs which worker holds the crons. */
export function describeSchedulerOwnership(): string {
  const instance = process.env.NODE_APP_INSTANCE;
  if (instance === undefined || instance.trim() === '') {
    return 'Scheduler: enabled (single-process mode, no NODE_APP_INSTANCE)';
  }
  return isSchedulerOwner()
    ? `Scheduler: enabled (owner worker, NODE_APP_INSTANCE=${instance})`
    : `Scheduler: disabled on this worker (NODE_APP_INSTANCE=${instance})`;
}
