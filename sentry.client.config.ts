// Sentry — browser-side error capture.
// Loaded automatically by @sentry/nextjs on any page that renders in the
// browser. Errors thrown in React components and unhandled promise
// rejections show up in the Sentry dashboard.
//
// Activates only when NEXT_PUBLIC_SENTRY_DSN is set — that way local dev
// and preview builds without the env var stay silent instead of throwing
// misleading "DSN not configured" warnings.
//
// No session replay: the screens show health information. Do not add
// replayIntegration().
import * as Sentry from "@sentry/nextjs"
import { sentryPrivacyOptions } from "./lib/monitoring/sentry-scrub"

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN

if (dsn) {
  Sentry.init({
    dsn,
    ...sentryPrivacyOptions,
    // Environments should match the Vercel deployment tier.
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.NODE_ENV,
    // Ignore noisy browser errors we can't do anything about.
    ignoreErrors: [
      "ResizeObserver loop limit exceeded",
      "ResizeObserver loop completed with undelivered notifications",
      "Non-Error promise rejection captured",
      // Facebook's Android in-app browser injects a performance logger
      // (navigation_performance_logger_android) that calls a native Java
      // bridge on beforeunload; it throws once the bridge is torn down.
      "Java object is gone",
    ],
  })
}
