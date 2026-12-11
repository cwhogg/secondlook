import { withSentryConfig } from "@sentry/nextjs"

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: false,
  },
  experimental: {
    outputFileTracingIncludes: {
      '/api/admin/eval-case': ['./scripts/benchmark-data/en.jsonl'],
      // Reads the published posts at run time to tell Bing which pages changed.
      '/api/cron/indexnow': ['./content/**/*'],
    },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Prevent results-page URLs (containing requestId that grants
          // access to /api/get-analysis/[requestId]) from leaking via the
          // Referer header to any external site linked from the report.
          { key: 'Referrer-Policy', value: 'no-referrer' },
          // Defense-in-depth: block clickjacking of any page (results,
          // feedback modal, admin) and content-type sniffing.
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ]
  },
}

// Wrap in withSentryConfig so Sentry is loaded in the browser, server and
// edge builds. Source maps (which make Sentry's stack traces point at the
// original code) are uploaded only when SENTRY_AUTH_TOKEN is set, together
// with SENTRY_ORG and SENTRY_PROJECT; the build reads all three from the
// environment. Without the token the build behaves exactly as before.
const sentryWebpackPluginOptions = {
  silent: true, // suppresses the "Successfully uploaded source maps" chatter
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
}

export default withSentryConfig(nextConfig, sentryWebpackPluginOptions)
