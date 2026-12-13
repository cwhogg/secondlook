// Sentry — Node runtime (server components + regular API routes).
// Loaded automatically by @sentry/nextjs when a Node handler runs.
// Captures uncaught exceptions inside API routes and server components.
//
// Activates only when SENTRY_DSN is set. Same env var value as
// NEXT_PUBLIC_SENTRY_DSN on the client, just exposed to server-side code.
import * as Sentry from "@sentry/nextjs"
import { waitUntil } from "@vercel/functions"
import { sentryPrivacyOptions } from "./lib/monitoring/sentry-scrub"

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN

if (dsn) {
  Sentry.init({
    dsn,
    ...sentryPrivacyOptions,
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
  })

  // On Vercel a function can be suspended as soon as its response is sent,
  // with the report still waiting to go out. The SDK holds the function open
  // only in the edge runtime (its vercelWaitUntil does nothing in Node), so
  // do it here: whenever a report is about to be sent, keep the function
  // alive until it has gone, for two seconds at most.
  Sentry.getClient()?.on("beforeSendEvent", () => {
    try {
      waitUntil(Sentry.flush(2000).catch(() => false))
    } catch {
      /* not inside a request: nothing to hold open */
    }
  })
}
