/**
 * The code check on an answer. It does not judge medicine; it enforces
 * where each statement is allowed to come from.
 *
 *  - a statement must cite at least one item that exists;
 *  - "case" statements cite the visitor's record (C…) only;
 *  - "condition" statements cite a looked-up source (S…);
 *  - every number in a statement must appear in an item it cites;
 *  - "general" statements may not carry numbers or claims about treatment
 *    or outcome (those must be sourced).
 */
import type { RecordItem, RemovedStatement, SourceItem, Statement } from '../types/assistant';

/**
 * Numbers as they would be written: 8,000 / 8000 / 12.5 / 60% → comparable
 * digits. Digits inside a name or identifier (N215S, c.644A>G, NCT07235709)
 * are not quantities and are skipped.
 */
function numbers(text: string): string[] {
  return (text.match(/(?<![A-Za-z\d.>])\d[\d,]*(?:\.\d+)?(?![A-Za-z\d>])/g) || [])
    .map((n) => n.replace(/,/g, '').replace(/\.0+$/, ''))
    .filter((n) => n.length > 0);
}
const WORD_NUMBERS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };

/** Claims that must be sourced, however they are phrased. */
const SOURCED_CLAIM = /\b(?:prognos\w*|life expectancy|surviv\w*|mortality|cure[sd]?|curable|approved|fda|clinical trials?|efficacy|effective|response rate|remission|percent|per cent|risk of|chance of|likelihood of|will (?:progress|worsen|improve|need)|typically (?:progress|live))\b|%/i;

export function codeCheck(
  statements: Statement[],
  record: RecordItem[],
  sources: SourceItem[],
): { kept: Statement[]; removed: RemovedStatement[] } {
  const byId = new Map<string, string>();
  for (const r of record) byId.set(r.id, `${r.label} ${r.text}`);
  for (const s of sources) byId.set(s.id, `${s.title} ${s.date || ''} ${s.text}`);

  const kept: Statement[] = [];
  const removed: RemovedStatement[] = [];
  const drop = (s: Statement, reason: string) => removed.push({ ...s, removedBy: 'code', reason });

  for (const raw of statements) {
    const text = String(raw.text || '').trim();
    if (!text) continue;
    const cites = [...new Set((raw.cites || []).map(String))].filter((c) => byId.has(c));
    const s: Statement = { kind: raw.kind, text, cites };
    const citesRecord = cites.some((c) => c.startsWith('C'));
    const citesSource = cites.some((c) => c.startsWith('S'));

    if (s.kind === 'not-established') {
      kept.push({ ...s, cites: [] });
      continue;
    }
    if (s.kind === 'general') {
      if (numbers(text).length > 0 || SOURCED_CLAIM.test(text)) drop(s, 'an unsourced statement carried a number or a claim about outcome or treatment');
      else kept.push({ ...s, cites: [] });
      continue;
    }
    if (cites.length === 0) {
      drop(s, 'no item behind the statement');
      continue;
    }
    if (s.kind === 'case' && citesSource) {
      drop(s, 'a statement about the visitor cited a looked-up source');
      continue;
    }
    if (s.kind === 'condition' && !citesSource) {
      drop(s, 'a statement about the condition did not cite a looked-up source');
      continue;
    }
    if (s.kind !== 'case' && s.kind !== 'condition') {
      drop(s, 'unknown kind of statement');
      continue;
    }
    // Every number must be findable in something the statement cites.
    const cited = cites.map((c) => byId.get(c) || '').join(' ').toLowerCase();
    const citedNumbers = new Set(numbers(cited));
    const missing = numbers(text).filter((n) => {
      if (citedNumbers.has(n)) return false;
      // "two tests" in the answer vs "2 tests" in the source, and the reverse
      const asWord = Object.entries(WORD_NUMBERS).find(([, d]) => d === n)?.[0];
      return !(asWord && new RegExp(`\\b${asWord}\\b`).test(cited));
    });
    if (missing.length > 0) {
      drop(s, `number not found in the cited item: ${missing.slice(0, 3).join(', ')}`);
      continue;
    }
    void citesRecord;
    kept.push(s);
  }
  return { kept, removed };
}
