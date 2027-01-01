/**
 * Where interviews are kept.
 *
 *   iv:<id>     InterviewRecord JSON, 90 days (the same retention as a report
 *               without a login; owner's decision 2026-12-31). Abandoned
 *               interviews are kept too, so they can be read in admin.
 *   iv:index    sorted set of ids by creation time.
 *
 *   iv:fr:<id>  the first read of the opening words, one hour. Made while the
 *               visitor answers the age and sex question, and kept apart from
 *               the record so saving it can never overwrite an answer that
 *               is being saved at the same moment.
 *
 * Outside production the keys are ivdev:<id> / ivdev:index and last one day,
 * so interviews made while developing never mix with visitors' and clear
 * themselves. (Local development uses the production store's credentials.)
 *
 * The record holds each specialist's working notes and every question it
 * proposed. Those never go to the browser: routes send only what
 * `lib/interview/engine.ts` marks public.
 */
import { randomUUID } from 'crypto';
import { accountsRedis } from '../accounts/store';
import type { FirstRead } from './agents';
import type { InterviewRecord } from './types';

const PROD = process.env.VERCEL_ENV === 'production';
const PREFIX = PROD ? 'iv:' : 'ivdev:';
const INDEX = `${PREFIX}index`;
const TTL_SECONDS = PROD ? 60 * 60 * 24 * 90 : 60 * 60 * 24;

const key = (id: string) => `${PREFIX}${id}`;

// Used when no store is configured (a bare local checkout), so the interview
// still works for one process.
const memory = new Map<string, InterviewRecord>();

export function newInterviewId(): string {
  return `iv_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export function isInterviewId(value: unknown): value is string {
  return typeof value === 'string' && /^iv_[a-f0-9]{20}$/.test(value);
}

export async function saveInterview(record: InterviewRecord): Promise<void> {
  record.updatedAt = new Date().toISOString();
  const redis = accountsRedis();
  if (!redis) {
    memory.set(record.id, record);
    return;
  }
  await redis.set(key(record.id), JSON.stringify(record), { ex: TTL_SECONDS });
  await redis.zadd(INDEX, { score: Date.parse(record.createdAt) || Date.now(), member: record.id });
}

export async function getInterview(id: string): Promise<InterviewRecord | null> {
  if (!isInterviewId(id)) return null;
  const redis = accountsRedis();
  if (!redis) return memory.get(id) ?? null;
  const raw = await redis.get(key(id));
  if (!raw) return null;
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) as InterviewRecord;
  } catch {
    return null;
  }
}

/** Newest first, for the admin list. Ids whose record has expired are pruned from the index. */
export async function listInterviews(offset = 0, limit = 50): Promise<{ total: number; records: InterviewRecord[] }> {
  const redis = accountsRedis();
  if (!redis) {
    const all = [...memory.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { total: all.length, records: all.slice(offset, offset + limit) };
  }
  const total = (await redis.zcard(INDEX)) || 0;
  const ids = ((await redis.zrange<string[]>(INDEX, offset, offset + limit - 1, { rev: true })) || []).map(String);
  if (ids.length === 0) return { total, records: [] };
  const pipe = redis.pipeline();
  for (const id of ids) pipe.get(key(id));
  const raws = await pipe.exec();
  const records: InterviewRecord[] = [];
  const gone: string[] = [];
  raws.forEach((raw, i) => {
    if (!raw) return void gone.push(ids[i]);
    try {
      records.push((typeof raw === 'string' ? JSON.parse(raw) : raw) as InterviewRecord);
    } catch {
      gone.push(ids[i]);
    }
  });
  if (gone.length) redis.zrem(INDEX, ...gone).catch(() => {});
  return { total, records };
}

// ------------------------------------------------------------------ first read

/** `text` is a fingerprint of the words that were read, so a read of older words is never used. */
export interface StoredFirstRead {
  text: string;
  read: FirstRead;
}

const FIRST_READ_TTL_SECONDS = 60 * 60;
const firstReadKey = (id: string) => `${PREFIX}fr:${id}`;
const firstReads = new Map<string, StoredFirstRead>();

export async function saveFirstRead(id: string, value: StoredFirstRead): Promise<void> {
  const redis = accountsRedis();
  if (!redis) {
    firstReads.set(id, value);
    return;
  }
  await redis.set(firstReadKey(id), JSON.stringify(value), { ex: FIRST_READ_TTL_SECONDS });
}

export async function getFirstRead(id: string): Promise<StoredFirstRead | null> {
  if (!isInterviewId(id)) return null;
  const redis = accountsRedis();
  if (!redis) return firstReads.get(id) ?? null;
  const raw = await redis.get(firstReadKey(id));
  if (!raw) return null;
  try {
    const value = (typeof raw === 'string' ? JSON.parse(raw) : raw) as StoredFirstRead;
    return value && typeof value.text === 'string' && value.read ? value : null;
  } catch {
    return null;
  }
}
