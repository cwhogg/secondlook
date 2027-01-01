/**
 * The browser's side of the interview: what is kept on the device, and the
 * calls to the interview routes. No React here.
 *
 * The interview in progress lives in localStorage under `sl_interview`, so a
 * reload or "save and finish later" picks it up. When it ends, what was said
 * is written into the intake's own keys (step1Data ... step5Data) and the
 * analysis page runs as it always has.
 */
import type { InterviewAnswer, InterviewLab, OpeningAnswers, PanelMember, PublicRound, RedFlagCategory } from './types';

export const AGREEMENT_VERSION = '2026-12-31-interview-start-v1';
export const AGREEMENT_LINE =
  'By pressing Start my case, or adding documents, you agree that AI models will read what you write and add here, and to our terms and privacy policy. SecondLook does not diagnose.';
export const STORAGE_KEY = 'sl_interview';

export type Phase = 'upload' | 'opening' | 'wait' | 'question' | 'documents';

export interface ClientDocument {
  name: string;
  labs: InterviewLab[];
  text?: string;
}

export interface ClientInterview {
  id: string;
  door: 'story' | 'documents';
  opening: string;
  openingAnswers: OpeningAnswers;
  /** The tailored opening question, once the panel call has returned. */
  tailored: { question: string; options: string[] } | null;
  panel: PanelMember[];
  rounds: PublicRound[];
  answers: Record<string, Omit<InterviewAnswer, 'at'>>;
  documents: ClientDocument[];
  phase: Phase;
  /** Index within the opening questions, or within the current round. */
  index: number;
  /** The round being asked, or waited for. */
  round: number;
  urgentShown: RedFlagCategory[];
  finished?: boolean;
}

export function loadInterview(): ClientInterview | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && typeof v.id === 'string' && Array.isArray(v.rounds) ? (v as ClientInterview) : null;
  } catch {
    return null;
  }
}

export function saveInterview(v: ClientInterview): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
  } catch {
    /* storage unavailable: the interview still works for this page view */
  }
}

/**
 * Removes everything a previous case left on this device, so a new case
 * starts clean. The old form's "start a new analysis" left the added notes
 * (step5Data) and the saved reading behind, which then joined the next case.
 */
export function clearPreviousCase(): void {
  try {
    for (const k of ['step1Data', 'step2Data', 'step3Data', 'step4Data', 'step5Data', 'step6Data', 'step5PreviewParse', 'mappedSymptoms', 'extractedSymptomCount', 'sl_last_run', 'sl_pending_run', STORAGE_KEY]) {
      localStorage.removeItem(k);
    }
    for (const k of ['analysisResults', 'analysisInputsKey', 'originalAnalysisResults', 'clinicalRequestId', 'pendingAnalysisRequestId', 'pendingAnalysisStartedAt', 'feedbackShown', 'sl_intake_start']) {
      sessionStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string })?.error || `Something went wrong (${res.status}).`);
  return json as T;
}

export function apiStart(opening: string, door: 'story' | 'documents') {
  let sessionId: string | undefined;
  try {
    sessionId = localStorage.getItem('sl_session_id') || undefined;
  } catch {
    /* ignore */
  }
  return post<{ id: string; urgent: RedFlagCategory | null }>('/api/interview/start', { opening, door, sessionId, agreementVersion: AGREEMENT_VERSION });
}

export const apiPanel = (id: string, openingAnswers: OpeningAnswers, opening?: string) =>
  post<{ panel: PanelMember[]; tailored: { question: string; options: string[] } | null }>(`/api/interview/${id}/panel`, { openingAnswers, ...(opening ? { opening } : {}) });

export const apiAnswer = (id: string, body: { openingAnswers?: OpeningAnswers; answers?: Omit<InterviewAnswer, 'at'>[] }) =>
  post<{ ok: boolean; urgent: RedFlagCategory | null }>(`/api/interview/${id}/answer`, body);

export const apiDocument = (id: string, doc: { name: string; text?: string; labs?: InterviewLab[] }) => post<{ ok: boolean }>(`/api/interview/${id}/document`, doc);

export const apiFinish = (id: string, body: { openingAnswers?: OpeningAnswers; answers?: Omit<InterviewAnswer, 'at'>[] }) =>
  post<{ keys: Record<string, unknown>; unknown: string[]; truncated: boolean }>(`/api/interview/${id}/finish`, body);

export type RoundEvent =
  | { type: 'round-started'; round: number }
  | { type: 'specialist-done'; by: string; label: string; questionCount: number; enough: boolean; focus?: string; leading?: { name: string; likelihood: number }[] }
  | { type: 'specialist-failed'; by: string; label: string }
  | { type: 'choosing' }
  | { type: 'round'; round: PublicRound }
  | { type: 'error'; error: string };

/**
 * Asks for a round and reports each event as it arrives. Resolves with the
 * round, or null when the interview is already complete.
 */
export async function apiRound(
  id: string,
  body: { round: number; openingAnswers?: OpeningAnswers; answers?: Omit<InterviewAnswer, 'at'>[] },
  onEvent: (e: RoundEvent) => void,
  signal?: AbortSignal,
): Promise<PublicRound | null> {
  const res = await fetch(`/api/interview/${id}/round`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (res.status === 409) return null;
  if (!res.ok || !res.body) {
    const json = await res.json().catch(() => ({}));
    throw new Error((json as { error?: string })?.error || `The panel could not be reached (${res.status}).`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let round: PublicRound | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buffer.indexOf('\n\n')) >= 0) {
      const frame = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      if (!frame.startsWith('data: ')) continue;
      let event: RoundEvent;
      try {
        event = JSON.parse(frame.slice(6));
      } catch {
        continue;
      }
      if (event.type === 'error') throw new Error(event.error);
      if (event.type === 'round') round = event.round;
      onEvent(event);
    }
  }
  if (!round) throw new Error('The panel did not finish this round.');
  return round;
}

/**
 * Starts a new interview: clears what a previous case left on this device,
 * records the agreement, and keeps the new interview in storage.
 */
export async function beginInterview(opening: string, door: 'story' | 'documents'): Promise<{ interview: ClientInterview; urgent: RedFlagCategory | null }> {
  const { id, urgent } = await apiStart(opening.trim(), door);
  clearPreviousCase();
  const interview: ClientInterview = {
    id,
    door,
    opening: opening.trim(),
    openingAnswers: {},
    tailored: null,
    panel: [],
    rounds: [],
    answers: {},
    documents: [],
    phase: door === 'documents' ? 'upload' : 'opening',
    index: 0,
    round: 1,
    urgentShown: urgent ? [urgent] : [],
  };
  saveInterview(interview);
  return { interview, urgent };
}
