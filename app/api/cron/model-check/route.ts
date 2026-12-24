/**
 * GET /api/cron/model-check — daily: send a tiny request to every model in
 * lib/models.ts (plus the embedding model) and alert on any failure.
 *
 * Exists because gpt-4.1-nano was retired without warning on 2026-11-21 and
 * every diagnostic run failed silently at triage. Failures are logged as
 * [ALERT] lines and sent to Sentry.
 *
 * Since 2026-12-24 it also emails the owner (ALERT_EMAIL), because o3's
 * shutdown on 2026-12-11 was caught here every day for 13 days and reached
 * nobody. The email is sent when a model is failing (every day until fixed),
 * when an announced shutdown is within 30 days (MODEL_SHUTDOWNS; weekly, then
 * daily in the last week), and when a provider lists a model it did not list
 * before. It does not judge whether a new model is better for a stage: that
 * takes a benchmark run.
 *
 * Auth: Vercel Cron's `Authorization: Bearer <CRON_SECRET>`, or the admin
 * password (same pattern as /api/cron/session-rollup).
 */
import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import { requireAdmin } from '@/lib/admin/prod-runs';
import { Redis } from '@upstash/redis';
import { MODELS, MODEL_SHUTDOWNS, openaiStyle, openaiLimits } from '@/lib/models';
import { sendOwnerAlert } from '@/lib/accounts/email';
import { upcomingShutdowns, remindToday, notableModelId, newlyListed } from '@/lib/monitoring/model-watch';

export const runtime = 'nodejs';
// Never run at build time: the build would ping every model and send the alert email on each deploy.
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const EMBEDDING_MODEL = 'text-embedding-3-large';

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET || process.env.cron_secret;
  if (secret) {
    const auth = request.headers.get('authorization') || '';
    if (auth === `Bearer ${secret}`) return true;
  }
  return requireAdmin(request) === null;
}

interface CheckResult {
  model: string;
  roles: string[];
  ok: boolean;
  status?: number;
  error?: string;
}

async function checkClaude(model: string): Promise<Omit<CheckResult, 'roles'>> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY || '',
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, max_tokens: 5, messages: [{ role: 'user', content: 'ok' }] }),
  });
  return res.ok ? { model, ok: true } : { model, ok: false, status: res.status, error: (await res.text()).slice(0, 300) };
}

async function checkOpenAIChat(model: string): Promise<Omit<CheckResult, 'roles'>> {
  const reasoning = openaiStyle(model).reasoning;
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY || ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: 'ok' }],
      // Reasoning models spend tokens thinking before answering.
      ...openaiLimits(model, reasoning ? 500 : 5),
      ...(reasoning ? { reasoning_effort: 'low' } : {}),
    }),
  });
  return res.ok ? { model, ok: true } : { model, ok: false, status: res.status, error: (await res.text()).slice(0, 300) };
}

async function checkEmbedding(model: string): Promise<Omit<CheckResult, 'roles'>> {
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY || ''}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, input: 'ok', dimensions: 256 }),
  });
  return res.ok ? { model, ok: true } : { model, ok: false, status: res.status, error: (await res.text()).slice(0, 300) };
}

/** Model ids a provider lists now, or null when the list could not be read. */
async function listModels(provider: 'openai' | 'anthropic'): Promise<string[] | null> {
  try {
    const res =
      provider === 'openai'
        ? await fetch('https://api.openai.com/v1/models', {
            headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY || ''}` },
          })
        : await fetch('https://api.anthropic.com/v1/models?limit=1000', {
            headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY || '', 'anthropic-version': '2023-06-01' },
          });
    if (!res.ok) return null;
    const body = await res.json();
    const ids = (Array.isArray(body?.data) ? body.data : []).map((m: any) => String(m?.id || '')).filter(Boolean);
    return ids.filter((id: string) => notableModelId(provider, id));
  } catch {
    return null;
  }
}

const KNOWN_MODELS_KEY = 'modelcheck:known';

/** Models listed today that were not listed on an earlier run. The first run only remembers the list. */
async function newModels(): Promise<{ openai: string[]; anthropic: string[] }> {
  const none = { openai: [], anthropic: [] };
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return none;
  try {
    const redis = new Redis({ url, token });
    const [openai, anthropic] = await Promise.all([listModels('openai'), listModels('anthropic')]);
    const known = await redis.get<{ openai?: string[]; anthropic?: string[] }>(KNOWN_MODELS_KEY);
    const fresh = {
      openai: openai ? newlyListed(openai, known?.openai ?? null) : [],
      anthropic: anthropic ? newlyListed(anthropic, known?.anthropic ?? null) : [],
    };
    // A list that could not be read keeps what was known, so nothing is reported twice or lost.
    await redis.set(KNOWN_MODELS_KEY, {
      openai: openai ? [...new Set([...(known?.openai ?? []), ...openai])] : known?.openai,
      anthropic: anthropic ? [...new Set([...(known?.anthropic ?? []), ...anthropic])] : known?.anthropic,
    });
    return fresh;
  } catch (err: any) {
    console.error('[model-check] new-model lookup failed:', err?.message);
    return none;
  }
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const roles = new Map<string, string[]>();
  for (const [role, model] of Object.entries(MODELS)) {
    roles.set(model, [...(roles.get(model) || []), role]);
  }

  const checks: CheckResult[] = await Promise.all([
    ...[...roles.keys()].map(async (model) => {
      try {
        const r = model.startsWith('claude-') ? await checkClaude(model) : await checkOpenAIChat(model);
        return { ...r, roles: roles.get(model)! };
      } catch (err: any) {
        return { model, roles: roles.get(model)!, ok: false, error: err?.message || 'request failed' };
      }
    }),
    checkEmbedding(EMBEDDING_MODEL)
      .then((r) => ({ ...r, roles: ['embeddings'] }))
      .catch((err: any) => ({ model: EMBEDDING_MODEL, roles: ['embeddings'], ok: false, error: err?.message })),
  ]);

  const failed = checks.filter((c) => !c.ok);
  for (const f of failed) {
    console.error(`[ALERT] model-check: ${f.model} (${f.roles.join(', ')}) failed ${f.status ?? ''}: ${f.error}`);
  }
  if (failed.length) {
    Sentry.captureMessage(`model-check: ${failed.length} model(s) failing: ${failed.map((f) => f.model).join(', ')}`, {
      level: 'error',
      extra: { failed },
    });
  }

  const rolesOf = (model: string) => (roles.get(model) || []).join(', ');
  const shutdowns = upcomingShutdowns([...roles.keys()], MODEL_SHUTDOWNS, new Date());
  const released = await newModels();
  const anyReleased = released.openai.length + released.anthropic.length > 0;

  let emailed = false;
  if (failed.length || shutdowns.some((s) => remindToday(s.daysLeft)) || anyReleased) {
    const lines: string[] = [];
    if (failed.length) {
      lines.push('FAILING NOW: these models did not answer today. Every stage that uses one is failing or being skipped on the live site.', '');
      for (const f of failed) lines.push(`- ${f.model} (used for: ${f.roles.join(', ')}): ${f.status ?? ''} ${String(f.error || '').replace(/\s+/g, ' ').slice(0, 200)}`);
      lines.push('');
    }
    if (shutdowns.length) {
      lines.push('SHUTTING DOWN SOON: the provider has announced an end date for these models.', '');
      for (const s of shutdowns) {
        lines.push(`- ${s.model} (used for: ${rolesOf(s.model)}): ${s.date}, ${s.daysLeft >= 0 ? `${s.daysLeft} days left` : `${-s.daysLeft} days ago`}`);
      }
      lines.push('');
    }
    if (anyReleased) {
      lines.push('NEWLY LISTED MODELS: not listed on the previous check. Whether one suits a stage better needs a benchmark run.', '');
      if (released.openai.length) lines.push(`- OpenAI: ${released.openai.join(', ')}`);
      if (released.anthropic.length) lines.push(`- Anthropic: ${released.anthropic.join(', ')}`);
      lines.push('', 'In use now:');
      for (const [model, r] of roles) lines.push(`- ${model}: ${r.join(', ')}`);
      lines.push('');
    }
    lines.push('Models are set in lib/models.ts. Sent by the daily model check (/api/cron/model-check).');
    const subject = failed.length
      ? `SecondLook: ${failed.length} model${failed.length === 1 ? '' : 's'} failing (${failed.map((f) => f.model).join(', ')})`
      : shutdowns.some((s) => remindToday(s.daysLeft))
        ? `SecondLook: ${shutdowns[0].model} shuts down on ${shutdowns[0].date}`
        : 'SecondLook: new models released';
    emailed = await sendOwnerAlert(subject, lines.join('\n'));
    if (!emailed) console.error(`[ALERT] model-check: could not email the owner: ${subject}`);
  }

  return NextResponse.json({ ok: failed.length === 0, checked: checks.length, failed, shutdowns, released, emailed, checks });
}
