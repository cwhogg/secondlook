import { randomUUID } from 'crypto';
import { z } from 'zod';
import { waitUntil } from '@vercel/functions';
import { allow, bumpStat, logAccountEvent } from '@/lib/accounts/store';
import { json, sameOrigin } from '@/lib/accounts/session';
import { ownedRun } from '@/lib/assistant/access';
import { answerQuestion } from '@/lib/assistant/answer';
import { conversationOf, FIRST_CONVERSATION, isConversationId } from '@/lib/assistant/conversations';
import { buildRecordItems } from '@/lib/assistant/record';
import { getAssistantCase, updateAssistantCase } from '@/lib/assistant/store';
import type { AskEvent, AssistantMessage } from '@/lib/types/assistant';

export const runtime = 'nodejs';
export const maxDuration = 300;

const Body = z.object({
  question: z.string().trim().min(2).max(1500),
  about: z.string().trim().max(300).optional(),
  /** Which conversation about this report the question belongs to. A new id starts a new one. */
  conversation: z.string().max(40).refine(isConversationId).optional(),
});

/** Ask a question about a saved report. Streams status lines, then the checked answer. */
export async function POST(request: Request, { params }: { params: { runId: string } }) {
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const owned = await ownedRun(request, params.runId);
  if ('error' in owned) return owned.error;
  const { account, run } = owned;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: 'invalid' }, 400);
  const okHour = await allow('ask-hour', account.id, 30, 3600);
  const okDay = await allow('ask-day', account.id, 100, 86400);
  if (!okHour || !okDay) return json({ error: 'rate-limited' }, 429);

  const { question, about } = parsed.data;
  const conversationId = parsed.data.conversation ?? FIRST_CONVERSATION;
  const existing = await getAssistantCase(account.id, run.id);
  const record = buildRecordItems(run, existing.additions, existing.followups);
  // Each conversation stands alone: the answer sees the earlier questions of this one only.
  const history = existing.messages
    .filter((m) => !m.error && conversationOf(m) === conversationId)
    .map((m) => ({ role: m.role, text: m.role === 'user' ? m.text || '' : (m.statements || []).map((s) => s.text).join(' ') }));

  const userMessage: AssistantMessage = { id: `msg_${randomUUID()}`, role: 'user', at: new Date().toISOString(), conversationId, text: question, ...(about ? { about } : {}) };

  const encoder = new TextEncoder();
  const ctl: { current: ReadableStreamDefaultController<Uint8Array> | null } = { current: null };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      ctl.current = controller;
    },
    cancel() {
      ctl.current = null;
    },
  });
  const send = (event: AskEvent) => {
    if (!ctl.current) return;
    try {
      ctl.current.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
    } catch {
      ctl.current = null;
    }
  };

  // Decoupled from the stream: the answer is saved to the conversation even
  // if the visitor leaves the page while it is being written.
  const work = (async () => {
    let answer: AssistantMessage;
    try {
      answer = await answerQuestion({ question, about, record, history, onStatus: (text) => send({ type: 'status', text }) });
    } catch (err: any) {
      console.error('[assistant] answer failed:', err?.message);
      answer = { id: `msg_${randomUUID()}`, role: 'assistant', at: new Date().toISOString(), error: 'failed' };
    }
    answer.conversationId = conversationId;
    try {
      await updateAssistantCase(account.id, run.id, (c) => {
        c.messages.push(userMessage, answer);
      });
      await bumpStat('assistant_question');
      if (about) await bumpStat('assistant_ask_about');
      if (!answer.error) {
        await bumpStat('assistant_statements_kept', answer.statements?.length || 0);
        await bumpStat('assistant_statements_removed', answer.removed?.length || 0);
        if (answer.statements?.some((s) => s.kind === 'not-established')) await bumpStat('assistant_not_established');
      }
      await logAccountEvent(account.id, 'assistant_question', about);
    } catch (err: any) {
      console.error('[assistant] saving the exchange failed:', err?.message);
    }
    if (answer.error) {
      send({ type: 'error', error: 'I could not finish that answer. Nothing was shown that had not been checked. Please try again.' });
    } else {
      const { removed, lookups, ...visible } = answer;
      send({ type: 'answer', message: visible });
    }
    const c = ctl.current;
    ctl.current = null;
    if (c) {
      try {
        c.close();
      } catch {
        /* already closed */
      }
    }
  })();
  waitUntil(work);

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
