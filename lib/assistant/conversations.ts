/**
 * A report can have several conversations. They are not stored as a list:
 * each message carries the id of its conversation, and the list is worked
 * out from the messages, so there is one source of truth. Messages saved
 * before conversations were separate carry no id and form the first one.
 *
 * Pure, so the page and the routes share it and it can be tested.
 */
import type { AssistantMessage, ConversationSummary } from '../types/assistant';

/** The conversation that messages without an id belong to. */
export const FIRST_CONVERSATION = 'first';

export const isConversationId = (value: unknown): value is string =>
  typeof value === 'string' && (value === FIRST_CONVERSATION || /^c_[a-z0-9]{8,32}$/.test(value));

export const conversationOf = (m: Pick<AssistantMessage, 'conversationId'>): string => m.conversationId ?? FIRST_CONVERSATION;

/** What a conversation is called in the list: the item it was started from, or its first question. */
export function conversationTitle(first: Pick<AssistantMessage, 'text' | 'about'> | undefined): string {
  const text = (first?.about || first?.text || '').replace(/\s+/g, ' ').trim();
  if (!text) return 'Conversation';
  return text.length > 64 ? `${text.slice(0, 61).trimEnd()}…` : text;
}

/** The conversations in a set of messages, most recently used first. */
export function listConversations(messages: AssistantMessage[]): ConversationSummary[] {
  const byId = new Map<string, AssistantMessage[]>();
  for (const m of messages) {
    const id = conversationOf(m);
    byId.set(id, [...(byId.get(id) ?? []), m]);
  }
  return [...byId.entries()]
    .map(([id, all]) => {
      const asked = all.filter((m) => m.role === 'user');
      return {
        id,
        title: conversationTitle(asked[0]),
        startedAt: all[0].at,
        updatedAt: all[all.length - 1].at,
        questions: asked.length,
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export const messagesOf = <M extends Pick<AssistantMessage, 'conversationId'>>(messages: M[], id: string): M[] =>
  messages.filter((m) => conversationOf(m) === id);
