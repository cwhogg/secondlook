// Sentry — Edge runtime (middleware, edge API routes).
// The health-check endpoint runs on the edge, so this file captures
// anything thrown there. Loaded automatically by @sentry/nextjs.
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
