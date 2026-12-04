import 'dotenv/config';
import * as Sentry from '@sentry/nestjs';
import { nodeProfilingIntegration } from '@sentry/profiling-node';

const SCRUB_HEADER_KEYS = ['authorization', 'cookie', 'x-auth-token'];
const SCRUB_BODY_KEY = /password|token|jwt|secret|ssn|authorization/i;

const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    release: process.env.SENTRY_RELEASE,
    sendDefaultPii: false,
    integrations: [nodeProfilingIntegration()],
    tracesSampleRate: 1.0,
    profileSessionSampleRate: 1.0,
    profileLifecycle: 'trace',
    beforeSend(event) {
      const headers = event.request?.headers;
      if (headers) {
        for (const key of Object.keys(headers)) {
          if (SCRUB_HEADER_KEYS.includes(key.toLowerCase())) {
            headers[key] = '[Filtered]';
          }
        }
      }

      const data = event.request?.data;
      if (data && typeof data === 'object') {
        const record = data as Record<string, unknown>;
        for (const key of Object.keys(record)) {
          if (SCRUB_BODY_KEY.test(key)) {
            record[key] = '[Filtered]';
          }
        }
      }

      const url = event.request?.url ?? '';
      if (url.includes('/api/health')) {
        return null;
      }

      return event;
    },
  });
}
