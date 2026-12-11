import { NextRequest, NextResponse, type NextFetchEvent } from 'next/server'
import { aiAgentOf } from '@/lib/admin/ai-agents'
import { recordAiFetch } from '@/lib/admin/ai-fetch-store'

// Edge-runtime guard for the entire /admin/* surface. Any unauthenticated
// visit redirects to /admin/login with ?from= so the user lands back where
// they were after sign-in. When TESTING_PASSWORD is unset (dev mode), the
// guard is a no-op so local iteration stays friction-free.
//
// Cookie value = the shared admin password verbatim. httpOnly + Secure +
// SameSite=lax. Same secret as the x-admin-password header; pages get
// session continuity for free, scripts continue using the header.

const COOKIE_NAME = 'sl_admin_session'

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

function adminGate(req: NextRequest) {
  const expected = process.env.TESTING_PASSWORD
  if (!expected) return NextResponse.next()

  const cookie = req.cookies.get(COOKIE_NAME)?.value
  if (cookie && timingSafeEqualStr(cookie, expected)) {
    return NextResponse.next()
  }

  const url = req.nextUrl.clone()
  url.pathname = '/admin/login'
  url.search = `?from=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`
  return NextResponse.redirect(url)
}

// Every page request passes through here. Admin pages are gated as before;
// for everything else the only work is to count fetches by AI assistants and
// crawlers (see lib/admin/ai-agents.ts), after the response is on its way.
export function middleware(req: NextRequest, event: NextFetchEvent) {
  const path = req.nextUrl.pathname
  const isAdmin = path === '/admin' || path.startsWith('/admin/')
  if (isAdmin) return /^\/admin\/login(\/|$)/.test(path) ? NextResponse.next() : adminGate(req)

  const agent = aiAgentOf(req.headers.get('user-agent'))
  if (agent) event.waitUntil(recordAiFetch(agent.name, path))
  return NextResponse.next()
}

export const config = {
  // Pages, plus robots.txt, sitemap.xml and llms.txt. Not API routes (admin
  // API routes keep their own requireAdmin() check: a redirect would lose a
  // POST body), not build assets, not images or fonts.
  matcher: ['/((?!api/|_next/|.*\\.(?:png|jpe?g|gif|svg|ico|webp|avif|css|js|map|woff2?|ttf|otf|json)$).*)'],
}
