/**
 * What the daily model check (app/api/cron/model-check) tells the owner
 * beyond "a model stopped answering": announced shutdowns that are getting
 * close, and models a provider has newly released.
 *
 * It cannot say whether a newer model is the better choice for a stage:
 * that takes a benchmark run. It only makes sure a person hears about it.
 */

export interface UpcomingShutdown {
  model: string;
  date: string;
  daysLeft: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Models in use whose announced shutdown is within `withinDays` (or already past). */
export function upcomingShutdowns(
  inUse: string[],
  shutdowns: Record<string, string>,
  today: Date,
  withinDays = 30,
): UpcomingShutdown[] {
  const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return inUse
    .filter((model) => shutdowns[model])
    .map((model) => ({
      model,
      date: shutdowns[model],
      daysLeft: Math.round((Date.parse(`${shutdowns[model]}T00:00:00Z`) - start) / DAY_MS),
    }))
    .filter((s) => s.daysLeft <= withinDays)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

/** A warning is repeated once a week, then every day in the last week. */
export function remindToday(daysLeft: number): boolean {
  return daysLeft <= 7 || daysLeft % 7 === 0;
}

// Not text models, so never a candidate for a pipeline stage.
const NOT_TEXT = /embed|tts|whisper|audio|realtime|image|dall-e|moderation|transcri|sora|babbage|davinci/i;
// OpenAI lists each model under its plain id and again under dated snapshots.
const DATED_SNAPSHOT = /-\d{4}-\d{2}-\d{2}$|-\d{8}$/;

/** Whether a listed model id is worth telling the owner about. */
export function notableModelId(provider: 'openai' | 'anthropic', id: string): boolean {
  if (NOT_TEXT.test(id)) return false;
  if (provider === 'openai' && DATED_SNAPSHOT.test(id)) return false;
  return true;
}

/**
 * Ids listed now that were not listed before. With no earlier list (the first
 * run) nothing is new: the list is only remembered.
 */
export function newlyListed(listed: string[], known: string[] | null): string[] {
  if (!known) return [];
  const seen = new Set(known);
  return [...new Set(listed)].filter((id) => !seen.has(id)).sort();
}
