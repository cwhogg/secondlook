// Where a visitor came from, as shown on /admin/runs and /admin/sessions. The browser notes it on
// the first visit (lib/session-tracker.ts) and sends it with the analysis
// request; these functions tidy what arrives and turn it into one short label.
// Pure functions, no I/O: see visit-source.test.ts.

/** How the visitor first reached the site. An empty object means "recorded, and nothing was found": a direct visit. */
export interface VisitSource {
  /** The page that linked to us, without its query string. Absent for a direct visit or when the other site hides it. */
  referrer?: string;
  /** Campaign tags on the link they followed (utm_source, utm_medium, utm_campaign…). */
  utm?: Record<string, string>;
  /** The first page of ours they opened. */
  landing?: string;
}

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '');

/**
 * Keep only what a source may hold, from whatever the browser sent. Returns
 * undefined when nothing was sent at all (an older page, a script), so that
 * "not recorded" stays distinct from "direct".
 */
export function cleanVisitSource(raw: unknown, ownHost?: string | null): VisitSource | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const input = raw as Record<string, unknown>;
  const source: VisitSource = {};

  if (typeof input.referrer === 'string') {
    try {
      const url = new URL(input.referrer);
      const own = ownHost ? bareHost(url.host) === bareHost(ownHost) : false;
      if (/^https?:$/.test(url.protocol) && !own) source.referrer = `${url.origin}${url.pathname}`.slice(0, 300);
    } catch {
      /* not an address: leave it out */
    }
  }

  if (input.utm && typeof input.utm === 'object' && !Array.isArray(input.utm)) {
    const utm: Record<string, string> = {};
    for (const [key, value] of Object.entries(input.utm as Record<string, unknown>).slice(0, 8)) {
      if (/^utm_[a-z_]{1,30}$/.test(key) && typeof value === 'string' && value.trim()) utm[key] = value.trim().slice(0, 120);
    }
    if (Object.keys(utm).length > 0) source.utm = utm;
  }

  if (typeof input.landing === 'string' && input.landing.startsWith('/')) {
    source.landing = input.landing.split(/[?#]/)[0].slice(0, 200);
  }
  return source;
}

/**
 * The source of a visit-tracking record (/admin/sessions), which stores the
 * same facts under its own names. Older records have no `landing`; the first
 * page is then read from the visit's opening event, while it is still kept.
 */
export function sessionSource(
  record: { referrer?: string; utmParams?: Record<string, string>; landing?: string; events?: Array<{ type: string; path?: string }> },
  ownHost?: string | null,
): VisitSource {
  const landing = record.landing || record.events?.find((e) => e.type === 'session-start')?.path;
  return cleanVisitSource({ referrer: record.referrer, utm: record.utmParams, landing }, ownHost) || {};
}

/** One line for the runs table: "google.com · landed on /blog/…", "twitter / social · campaign", "Direct". Null when not recorded. */
export function sourceLabel(source: VisitSource | undefined): string | null {
  if (!source) return null;
  const parts: string[] = [];
  const utm = source.utm || {};
  let host = '';
  try {
    host = source.referrer ? bareHost(new URL(source.referrer).host) : '';
  } catch {
    /* keep empty */
  }
  if (utm.utm_source) parts.push([utm.utm_source, utm.utm_medium].filter(Boolean).join(' / '));
  else parts.push(host || 'Direct');
  if (utm.utm_campaign) parts.push(utm.utm_campaign);
  if (source.landing && source.landing !== '/') parts.push(`landed on ${source.landing}`);
  return parts.join(' · ');
}

/** The source without its campaign or first page, for counting visits by source: "google.com", "chatgpt.com", "Direct". */
export function sourceGroup(source: VisitSource | undefined): string {
  const first = (sourceLabel(source) || 'Not recorded').split(' · ')[0].split(' / ')[0];
  // One row for a site's desktop and mobile addresses.
  return first.replace(/^(m|l|lm|noai)\./, '');
}
