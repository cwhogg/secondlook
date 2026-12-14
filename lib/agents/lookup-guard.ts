/**
 * The check on every search a specialist sends outside (PubMed, MedlinePlus,
 * ClinVar, LitVar2). A specialist writes its own queries, so a query could
 * carry part of the visitor's account. The rule (CLAUDE.md, "Lookups carry
 * medical terms only") is enforced here in code, before anything is sent:
 *
 *  - short: at most 12 words and 120 characters;
 *  - a search term, not a sentence: no sentence punctuation, no first-person words;
 *  - no ages and no dates;
 *  - no run of four or more words copied from what the visitor wrote.
 *
 * A refused query is never sent; the refusal is logged with the run and the
 * specialist is told why. Pure functions, no I/O: see lookup-guard.test.ts.
 */
import type { PatientCase } from '../types';

export const MAX_QUERY_WORDS = 12;
export const MAX_QUERY_CHARS = 120;
/** A copied run this long is treated as the visitor's wording, not a medical term. */
const COPIED_RUN = 4;

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

// Lower-case forms only (plus a sentence-initial "My"/"I'm"): "type I", "ME/CFS" and "HER-2" are medical terms.
const FIRST_PERSON = /\b(?:my|me|mine|myself|we|our|ours|he|she|his|her|him|they|their)\b|\b(?:My|I'm|I've|I am|I have|I had)\b/;
const AGE = /\b\d{1,3}\s*[- ]?\s*(?:years?|yrs?|yo|y\/o|months?|mos?|weeks?|wks?|days?)\b(?:\s*[- ]?\s*old)?|\b(?:aged?|age of)\s*\d{1,3}\b|\b\d{1,3}\s*[- ]year[- ]old\b/i;
const DATE =
  /\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(?:\d{1,2},?\s+)?(?:19|20)\d{2}\b|\b(?:last|this|next)\s+(?:week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b(?:yesterday|today|tomorrow)\b/i;
/** A full stop, question mark, exclamation mark or semicolon that ends a clause (not the dot inside "c.644A>G" or "p.N215S"). */
const SENTENCE = /[?!;\n]|\.(?:\s|$)/;

/** Everything the visitor typed that could be recognised if repeated: their phrases, complaint, own theory and history entries. */
export function visitorTexts(patientCase: PatientCase): string[] {
  const h = patientCase.medicalHistory;
  return [
    ...patientCase.symptoms.map((s) => s.originalPhrase),
    ...patientCase.symptoms.map((s) => s.userCorrection || ''),
    patientCase.chiefComplaint?.description || '',
    patientCase.patientHypothesis || '',
    ...(h?.pastMedicalHistory || []),
    ...(h?.familyHistory || []),
    ...(h?.recentTests || []),
    ...(h?.testingHistory || []),
    h?.medicalCare || '',
  ].filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
}

/** Why a query may not be sent, or null when it may. */
export function outgoingQueryProblem(query: string, visitor: string[]): string | null {
  const q = (query || '').trim();
  if (!q) return 'empty query';
  if (q.length > MAX_QUERY_CHARS) return `longer than ${MAX_QUERY_CHARS} characters`;
  const qWords = words(q);
  if (qWords.length > MAX_QUERY_WORDS) return `more than ${MAX_QUERY_WORDS} words`;
  if (SENTENCE.test(q)) return 'reads as a sentence, not a search term';
  if (FIRST_PERSON.test(q)) return 'contains a personal pronoun';
  if (AGE.test(q)) return 'contains an age';
  if (DATE.test(q)) return 'contains a date';
  if (qWords.length >= COPIED_RUN) {
    const runs = new Set<string>();
    for (let i = 0; i + COPIED_RUN <= qWords.length; i++) runs.add(qWords.slice(i, i + COPIED_RUN).join(' '));
    for (const text of visitor) {
      const w = words(text);
      for (let i = 0; i + COPIED_RUN <= w.length; i++) {
        if (runs.has(w.slice(i, i + COPIED_RUN).join(' '))) return "repeats the patient's own wording";
      }
    }
  }
  return null;
}
