// What every Sentry runtime (browser, server, edge) is allowed to send.
// Reports exist to find broken code, not to read anyone's case, so each one
// is cut down to the error, where it happened, and which page or route it
// was on. Used by sentry.client.config.ts, sentry.server.config.ts and
// sentry.edge.config.ts. Pure functions: see sentry-scrub.test.ts.
import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs"

const withoutQuery = (value: unknown) => (typeof value === "string" ? value.split(/[?#]/)[0] : value)

/** The trail of steps before an error: no log lines, and addresses without their search part. */
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  // Log lines can quote a case.
  if (crumb.category === "console") return null
  if (crumb.data) {
    // Lookups put medical search terms in the address; pages can carry a report id there.
    for (const key of ["url", "from", "to"]) if (key in crumb.data) crumb.data[key] = withoutQuery(crumb.data[key])
    delete crumb.data["http.query"]
    delete crumb.data["http.fragment"]
  }
  return crumb
}

/** The report itself: no request body, no search part of the address, and no headers except the browser type. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    event.request.url = withoutQuery(event.request.url) as string | undefined
    delete event.request.query_string
    delete event.request.data
    delete event.request.cookies
    // Headers carry the login cookie and, on admin routes, the admin password.
    const headers = event.request.headers || {}
    const browser = headers["user-agent"] || headers["User-Agent"]
    event.request.headers = browser ? { "User-Agent": browser } : {}
  }
  // The machine's name says nothing about the error.
  delete event.server_name
  return event
}

// Errors only: no tracesSampleRate is set, so no performance traces are sent.
// Traces would carry the address of every lookup, search terms included,
// whether or not anything failed.
export const sentryPrivacyOptions = {
  // No IP address, cookies, request bodies or model prompts.
  sendDefaultPii: false,
  beforeBreadcrumb: scrubBreadcrumb,
  beforeSend: scrubEvent,
}
