// IndexNow: tells Bing (and the other engines that share the protocol) that
// a page is new or has changed, so it is crawled in hours, not weeks. Bing's
// index is one of the sources AI assistants search. The key is public by
// design: it is served at /<key>.txt to prove the site sent the request.
// /api/cron/indexnow runs daily and sends only what it has not sent before.
// No imports here, so the test can load it: see indexnow.test.ts.
export const INDEXNOW_KEY = '1352d369c6d0d409c08d0dd4db62ee99';
export const INDEXNOW_SITE = 'https://www.secondlookdx.com';

export interface IndexNowEntry {
  url: string;
  /** Sent once per url and version: "<url>|<day it last changed>". */
  marker: string;
}

/** The entries not yet sent. Pure: see indexnow.test.ts. */
export function pendingEntries(entries: IndexNowEntry[], sentMarkers: Iterable<string>): IndexNowEntry[] {
  const sent = new Set(sentMarkers);
  return entries.filter((e) => !sent.has(e.marker));
}

/** Send a batch. Resolves to the HTTP status; 200 and 202 both mean accepted. */
export async function submitToIndexNow(urls: string[]): Promise<number> {
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: 'www.secondlookdx.com', key: INDEXNOW_KEY, keyLocation: `${INDEXNOW_SITE}/${INDEXNOW_KEY}.txt`, urlList: urls }),
    signal: AbortSignal.timeout(15_000),
  });
  return res.status;
}
