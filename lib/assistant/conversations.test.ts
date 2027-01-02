import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conversationTitle, FIRST_CONVERSATION, isConversationId, listConversations, messagesOf } from './conversations.ts';
import type { AssistantMessage } from '../types/assistant.ts';

const m = (id: string, role: 'user' | 'assistant', at: string, extra: Partial<AssistantMessage> = {}): AssistantMessage => ({ id, role, at, ...extra });

test('messages saved before conversations were separate form the first conversation', () => {
  const messages = [m('1', 'user', '2027-01-01T10:00:00Z', { text: 'Why is this first?' }), m('2', 'assistant', '2027-01-01T10:00:20Z')];
  const list = listConversations(messages);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, FIRST_CONVERSATION);
  assert.equal(list[0].title, 'Why is this first?');
  assert.equal(list[0].questions, 1);
  assert.equal(messagesOf(messages, FIRST_CONVERSATION).length, 2);
});

test('conversations are listed most recently used first, each with its own messages', () => {
  const messages = [
    m('1', 'user', '2027-01-01T10:00:00Z', { text: 'Old question' }),
    m('2', 'assistant', '2027-01-01T10:00:20Z'),
    m('3', 'user', '2027-01-02T09:00:00Z', { text: 'What does this test involve?', about: 'Recommended test: EMG', conversationId: 'c_aaaaaaaa1111' }),
    m('4', 'assistant', '2027-01-02T09:00:20Z', { conversationId: 'c_aaaaaaaa1111' }),
    m('5', 'user', '2027-01-03T09:00:00Z', { text: 'A follow-up in the first one' }),
  ];
  const list = listConversations(messages);
  assert.deepEqual(list.map((c) => c.id), [FIRST_CONVERSATION, 'c_aaaaaaaa1111']);
  assert.equal(list[1].title, 'Recommended test: EMG'); // named by the item it was started from
  assert.equal(list[0].questions, 2);
  assert.deepEqual(messagesOf(messages, 'c_aaaaaaaa1111').map((x) => x.id), ['3', '4']);
});

test('a long first question is shortened for the list', () => {
  const title = conversationTitle({ text: 'x'.repeat(200) });
  assert.ok(title.length <= 64 && title.endsWith('…'));
  assert.equal(conversationTitle(undefined), 'Conversation');
});

test('only well-formed conversation ids are accepted', () => {
  assert.ok(isConversationId('first'));
  assert.ok(isConversationId('c_0123456789abcdef'));
  assert.ok(!isConversationId('c_short'));
  assert.ok(!isConversationId('../acase'));
  assert.ok(!isConversationId(undefined));
});
