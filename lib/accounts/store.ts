/**
 * Account storage (Upstash Redis, the same database as saved runs).
 *
 *   acct:<id>              AccountRecord (no expiry)
 *   acct:email:<sha256>    account id, keyed by a hash of the lower-cased email
 *   acct:index             sorted set, score = createdAt ms
 *   asess:<sha256(token)>  { accountId } — sign-in session, 30 days, renewed on use
 *   areset:<sha256(token)> account id — password-reset link, 1 hour, single use
 *   claim:<requestId>      account id — "attach this run when it finishes", 24 hours
 *   aevt:<id>              list of AccountEvent JSON, newest first, capped
 *   astat:<YYYY-MM-DD>     hash of daily counters for the admin funnel
 *   arl:<kind>:<key>       rate-limit counter
 *
 * Tokens are stored hashed: reading the database does not yield a usable
 * session or reset link.
 */
import { countsAsUpdate } from '../assistant/followup';
import { Redis } from '@upstash/redis';
import { createHash, randomBytes, randomUUID } from 'crypto';
import type { AccountEvent, AccountRecord, AccountStat, SavedIntake } from '../types/account';

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const RESET_TTL_SECONDS = 60 * 60;
const CLAIM_TTL_SECONDS = 60 * 60 * 24;
const MAX_EVENTS = 300;
const MAX_ACTIVE_DAYS = 400;
/** Accounts with no signed-in visit for this long are deleted (privacy policy, "Retention"). */
export const INACTIVE_DELETE_DAYS = 365;
export const INACTIVE_WARN_DAYS = 335;

let cached: Redis | null = null;
export function accountsRedis(): Redis | null {
  if (cached) return cached;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  cached = new Redis({ url, token });
  return cached;
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
const acctKey = (id: string) => `acct:${id}`;
const emailKey = (email: string) => `acct:email:${sha(normalizeEmail(email))}`;
const today = () => new Date().toISOString().slice(0, 10);

function parse<T>(raw: unknown): T | null {
  if (raw == null) return null;
  if (typeof raw === 'object') return raw as T; // the client may already have parsed JSON
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return null;
  }
}

// ---- accounts ----

export async function getAccount(id: string): Promise<AccountRecord | null> {
  const redis = accountsRedis();
  if (!redis) return null;
  return parse<AccountRecord>(await redis.get(acctKey(id)));
}

export async function getAccountByEmail(email: string): Promise<AccountRecord | null> {
  const redis = accountsRedis();
  if (!redis) return null;
  const id = await redis.get<string>(emailKey(email));
  return id ? getAccount(String(id)) : null;
}

export async function saveAccount(account: AccountRecord): Promise<void> {
  const redis = accountsRedis();
  if (!redis) throw new Error('storage not configured');
  await redis.set(acctKey(account.id), JSON.stringify(account));
}

/** Creates the account, or returns null when the email is already taken. */
export async function createAccount(input: {
  email: string;
  passwordHash: string;
  consentVersion: string;
}): Promise<AccountRecord | null> {
  const redis = accountsRedis();
  if (!redis) throw new Error('storage not configured');
  const id = `acct_${randomUUID()}`;
  // NX makes the email claim atomic: two simultaneous sign-ups cannot both win.
  const claimed = await redis.set(emailKey(input.email), id, { nx: true });
  if (claimed !== 'OK') return null;
  const now = new Date().toISOString();
  const account: AccountRecord = {
    id,
    email: input.email.trim(),
    passwordHash: input.passwordHash,
    createdAt: now,
    lastSeenAt: now,
    consentVersion: input.consentVersion,
    adultConfirmedAt: now,
    runIds: [],
    activeDays: [today()],
  };
  await saveAccount(account);
  await redis.zadd('acct:index', { score: Date.now(), member: id });
  return account;
}

/**
 * Record a signed-in visit. Returns true when this is the first visit on a
 * new calendar day after the account's first day (a "return").
 */
export async function touchAccount(account: AccountRecord): Promise<boolean> {
  const day = today();
  const isNewDay = account.activeDays[account.activeDays.length - 1] !== day;
  // Write at most once a day unless a deletion warning needs clearing.
  if (!isNewDay && !account.inactivityWarnedAt) return false;
  account.lastSeenAt = new Date().toISOString();
  if (isNewDay) account.activeDays = [...account.activeDays, day].slice(-MAX_ACTIVE_DAYS);
  delete account.inactivityWarnedAt;
  await saveAccount(account);
  return isNewDay;
}

export async function listAccountIds(): Promise<string[]> {
  const redis = accountsRedis();
  if (!redis) return [];
  return ((await redis.zrange<string[]>('acct:index', 0, -1, { rev: true })) || []).map(String);
}

/** Removes the account, its sessions' usefulness, events and email claim. Saved runs are deleted by the caller. */
export async function deleteAccountRecord(account: AccountRecord): Promise<void> {
  const redis = accountsRedis();
  if (!redis) throw new Error('storage not configured');
  await redis.del(acctKey(account.id), emailKey(account.email), `aevt:${account.id}`);
  await redis.zrem('acct:index', account.id);
  // Sessions point at an account id that no longer exists, so they stop working at once.
}

// ---- sessions ----

export async function createSession(account: AccountRecord): Promise<string> {
  const redis = accountsRedis();
  if (!redis) throw new Error('storage not configured');
  const token = randomBytes(32).toString('base64url');
  await redis.set(
    `asess:${sha(token)}`,
    JSON.stringify({ accountId: account.id, v: account.sessionVersion || 0 }),
    { ex: SESSION_TTL_SECONDS },
  );
  return token;
}

/** The account a session token belongs to, or null (unknown, expired, or made before a password reset). */
export async function getSessionAccount(token: string): Promise<AccountRecord | null> {
  const redis = accountsRedis();
  if (!redis || !token) return null;
  const key = `asess:${sha(token)}`;
  const s = parse<{ accountId: string; v?: number }>(await redis.get(key));
  if (!s?.accountId) return null;
  const account = await getAccount(s.accountId);
  if (!account || (account.sessionVersion || 0) !== (s.v || 0)) return null;
  redis.expire(key, SESSION_TTL_SECONDS).catch(() => {});
  return account;
}

export async function deleteSession(token: string): Promise<void> {
  const redis = accountsRedis();
  if (!redis || !token) return;
  await redis.del(`asess:${sha(token)}`);
}

// ---- password reset ----

export async function createResetToken(accountId: string): Promise<string> {
  const redis = accountsRedis();
  if (!redis) throw new Error('storage not configured');
  const token = randomBytes(32).toString('base64url');
  await redis.set(`areset:${sha(token)}`, accountId, { ex: RESET_TTL_SECONDS });
  return token;
}

/** Returns the account id and invalidates the token. */
export async function consumeResetToken(token: string): Promise<string | null> {
  const redis = accountsRedis();
  if (!redis || !token) return null;
  const id = await redis.getdel<string>(`areset:${sha(token)}`);
  return id ? String(id) : null;
}

// ---- attaching a run that has not finished yet ----

export async function setRunClaim(requestId: string, accountId: string): Promise<void> {
  const redis = accountsRedis();
  if (!redis) return;
  await redis.set(`claim:${requestId}`, accountId, { ex: CLAIM_TTL_SECONDS });
}

export async function getRunClaim(requestId: string): Promise<string | null> {
  const redis = accountsRedis();
  if (!redis) return null;
  const id = await redis.get<string>(`claim:${requestId}`);
  return id ? String(id) : null;
}

/**
 * Put a run at the front of the account's list (idempotent). A report saved
 * after "Update my analysis" was pressed uses one of the account's updates
 * (lib/assistant/followup.ts): counted here, when the report exists, so an
 * update that was started and abandoned, or that failed, costs nothing.
 */
export async function addRunToAccount(accountId: string, runId: string, runCreatedAt?: string): Promise<void> {
  const account = await getAccount(accountId);
  if (!account || account.runIds.includes(runId)) return;
  account.runIds = [runId, ...account.runIds];
  const updated = countsAsUpdate(account.pendingUpdate, runId, runCreatedAt);
  if (updated) {
    account.updatesUsed = (account.updatesUsed ?? 0) + 1;
    delete account.pendingUpdate;
  }
  await saveAccount(account);
  await logAccountEvent(accountId, 'run_saved', runId);
  if (updated) {
    await bumpStat('analysis_update_done');
    await logAccountEvent(accountId, 'analysis_update_done', runId);
  }
}

export async function saveIntake(accountId: string, intake: Omit<SavedIntake, 'savedAt'>): Promise<void> {
  const account = await getAccount(accountId);
  if (!account) return;
  account.intake = { ...intake, savedAt: new Date().toISOString() };
  await saveAccount(account);
}

// ---- tracking ----

/** Daily counter for the admin funnel. Best-effort. */
export async function bumpStat(stat: AccountStat, by = 1): Promise<void> {
  const redis = accountsRedis();
  if (!redis || by <= 0) return;
  await redis.hincrby(`astat:${today()}`, stat, by).catch(() => {});
}

export async function readStats(days: number): Promise<{ day: string; counts: Record<string, number> }[]> {
  const redis = accountsRedis();
  if (!redis) return [];
  const out: { day: string; counts: Record<string, number> }[] = [];
  for (let i = 0; i < days; i++) {
    const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    const raw = (await redis.hgetall<Record<string, number>>(`astat:${day}`)) || {};
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) counts[k] = Number(v) || 0;
    out.push({ day, counts });
  }
  return out;
}

export async function logAccountEvent(accountId: string, type: AccountEvent['type'], detail?: string): Promise<void> {
  const redis = accountsRedis();
  if (!redis) return;
  const evt: AccountEvent = { at: new Date().toISOString(), type, ...(detail ? { detail } : {}) };
  try {
    await redis.lpush(`aevt:${accountId}`, JSON.stringify(evt));
    await redis.ltrim(`aevt:${accountId}`, 0, MAX_EVENTS - 1);
  } catch {
    /* tracking never blocks the visitor */
  }
}

export async function readAccountEvents(accountId: string): Promise<AccountEvent[]> {
  const redis = accountsRedis();
  if (!redis) return [];
  const raw = (await redis.lrange(`aevt:${accountId}`, 0, MAX_EVENTS - 1)) || [];
  return raw.map((r) => parse<AccountEvent>(r)).filter((e): e is AccountEvent => !!e);
}

// ---- rate limits ----

/** Fixed-window counter. Returns false once `max` is exceeded within `windowSeconds`. */
export async function allow(kind: string, key: string, max: number, windowSeconds: number): Promise<boolean> {
  const redis = accountsRedis();
  if (!redis) return true;
  try {
    const k = `arl:${kind}:${sha(key).slice(0, 32)}`;
    const n = await redis.incr(k);
    if (n === 1) await redis.expire(k, windowSeconds);
    return n <= max;
  } catch {
    return true; // a storage hiccup should not lock people out
  }
}
