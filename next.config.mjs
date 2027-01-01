import { withSentryConfig } from "@sentry/nextjs"

// Pieces written for other product ideas (mindset therapy, skin checks, sleep
// testing, coaching), unpublished on 2026-12-13 by the owner's decision so the
// site is about one thing. Their files are kept as drafts; their old addresses
// go to the guides index.
const RETIRED_POSTS = [
  "chronic-illness-acceptance-stop-fighting-symptoms",
  "home-sleep-study-without-doctor-referral-2026-guide",
  "pots-nervous-system-reset-advanced-techniques",
  "long-covid-depression-different-symptoms",
  "pots-crash-day-mindset-tools-brain-fog",
  "teledermatology-vs-in-person-accuracy-comparison",
  "medical-gaslighting-long-covid-therapy-trauma",
  "act-therapy-pots-patients-troubleshooting",
  "meditation-pots-patients-modified-techniques",
  "skin-cancer-screening-without-dermatologist-faq",
  "coaching-support-between-sessions-faq",
  "primal-trust-solo-practice-execution-gap",
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      ...RETIRED_POSTS.map((slug) => ({ source: `/blog/${slug}`, destination: "/blog", permanent: true })),
      // The five-step form was replaced by the interview (app/start) on the
      // owner's decision, 2026-12-31. Its pages are kept in the repository
      // but no longer reachable: every address, and every old link to one,
      // opens the interview. Not permanent, so the form can be brought back.
      ...["/step-1", "/step-2", "/step-3", "/step-4", "/step-5"].map((source) => ({ source, destination: "/start", permanent: false })),
    ]
  },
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
