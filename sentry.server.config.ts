// Sentry — Node runtime (server components + regular API routes).
// Loaded automatically by @sentry/nextjs when a Node handler runs.
// Captures uncaught exceptions inside API routes and server components.
//
// Activates only when SENTRY_DSN is set. Same env var value as
// NEXT_PUBLIC_SENTRY_DSN on the client, just exposed to server-side code.
import * as Sentry from "@sentry/nextjs"
import { sentryPrivacyOptions } from "./lib/monitoring/sentry-scrub"

const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN

if (dsn) {
  Sentry.init({
    dsn,
    ...sentryPrivacyOptions,
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV,
  })
}
