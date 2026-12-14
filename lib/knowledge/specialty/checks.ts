/**
 * The code checks on a knowledge-base statement (gate 2, first half). They do
 * not judge medicine. They enforce that a statement is anchored in its source:
 *
 *  - its quote appears in the fetched source text, word for word (spacing,
 *    quotation marks, dashes and letter case aside);
 *  - every number in the statement appears in that quote.
 *
 * A model then reads each surviving statement against the source (gate 2,
 * second half), and a second, independent pass repeats both (gate 4).
 * Pure functions, no I/O: see checks.test.ts.
 */

/** Words and numbers only, lower case: what must match between a quote and its source. */
export function tokens(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[­​]/g, '') // soft hyphen, zero-width space
    .replace(/(\d),(?=\d{3}\b)/g, '$1') // 8,000 → 8000
    .match(/[\p{L}\p{N}]+(?:\.\d+)?/gu) || [];
}

/** True when the quote's words occur in the source in the same order, with nothing between them. */
export function quoteInSource(quote: string, sourceTokens: string[] | string): boolean {
  const q = tokens(quote);
  if (q.length < 4) return false;
  const src = typeof sourceTokens === 'string' ? tokens(sourceTokens) : sourceTokens;
  const first = q[0];
  for (let i = 0; i <= src.length - q.length; i++) {
    if (src[i] !== first) continue;
    let j = 1;
    while (j < q.length && src[i + j] === q[j]) j++;
    if (j === q.length) return true;
  }
  return false;
}

const WORD_NUMBERS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
};

/**
 * Quantities as written: 8,000 / 8000 / 12.5 / 60% / ≥10 → comparable digits.
 * Digits inside a name or identifier (HLA-B27, c.644A>G, type 2A, CD4) are not
 * quantities on their own and are skipped.
 */
export function numbersIn(text: string): string[] {
  return (text.normalize('NFKC').match(/(?<![A-Za-z\d.>])\d[\d,]*(?:\.\d+)?(?![A-Za-z\d>])/g) || [])
    .map((n) => n.replace(/,/g, '').replace(/\.0+$/, ''))
    .filter((n) => n.length > 0);
}

/**
 * Numbers in the statement that are not anchored in the source.
 * A number passes when it is in the quote (as digits, or as a word up to
 * twelve). Failing that, it passes only as a label the source itself uses:
 * a year that appears in the source, or the same word-and-number pair
 * ("panel 1", "aquaporin 4", "type 2") appearing in the source.
 */
export function numbersMissingFromQuote(statement: string, quote: string, sourceTokens?: string[]): string[] {
  const inQuote = new Set(numbersIn(quote));
  for (const w of tokens(quote)) if (WORD_NUMBERS[w]) inQuote.add(WORD_NUMBERS[w]);
  // A number inside an identifier in the quote ("HLA-B27") still counts as present.
  const quoteDigits = new Set(quote.normalize('NFKC').match(/\d+(?:\.\d+)?/g) || []);
  const missing = numbersIn(statement).filter((n) => !inQuote.has(n) && !quoteDigits.has(n));
  if (missing.length === 0 || !sourceTokens) return missing;
  const st = tokens(statement);
  const pairs = new Set<string>();
  for (let i = 1; i < sourceTokens.length; i++) pairs.add(`${sourceTokens[i - 1]} ${sourceTokens[i]}`);
  const inSource = new Set(sourceTokens);
  return missing.filter((n) => {
    const year = /^(19|20)\d\d$/.test(n);
    if (year && inSource.has(n)) return false;
    // Every place the number occurs in the statement must be a label the source uses.
    const at = st.map((t, i) => (t === n ? i : -1)).filter((i) => i >= 0);
    return !(at.length > 0 && at.every((i) => i > 0 && !/^\d/.test(st[i - 1]) && pairs.has(`${st[i - 1]} ${n}`)));
  });
}

export interface StatementLike {
  text: string;
  quote: string;
}

/** Why a statement fails the code check, or null when it passes. */
export function statementProblem(s: StatementLike, sourceTokens: string[]): string | null {
  const text = (s.text || '').trim();
  const quote = (s.quote || '').trim();
  if (text.length < 15) return 'statement too short to stand alone';
  if (tokens(quote).length < 4) return 'no supporting passage given';
  if (!quoteInSource(quote, sourceTokens)) return 'supporting passage not found in the source text';
  const missing = numbersMissingFromQuote(text, quote, sourceTokens);
  if (missing.length) return `number not in the supporting passage or used as a label in the source: ${missing.join(', ')}`;
  return null;
}

/** Split an item's statements into those that pass the code check and those that do not. */
export function codeCheckStatements<T extends StatementLike>(
  statements: T[],
  sourceText: string,
): { kept: T[]; removed: Array<{ statement: T; reason: string }> } {
  const src = tokens(sourceText);
  const kept: T[] = [];
  const removed: Array<{ statement: T; reason: string }> = [];
  for (const s of statements) {
    const problem = statementProblem(s, src);
    if (problem) removed.push({ statement: s, reason: problem });
    else kept.push(s);
  }
  return { kept, removed };
}

/** True when two titles are the same work: every meaningful word of the shorter is in the longer. */
export function sameTitle(a: string, b: string): boolean {
  const words = (s: string) => tokens(s).filter((w) => w.length >= 4);
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length);
  if (x.length < 3) return tokens(a).join(' ') === tokens(b).join(' ');
  const longer = new Set(y);
  return x.filter((w) => longer.has(w)).length / x.length >= 0.85;
}
