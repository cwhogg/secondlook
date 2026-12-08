// Which drug labels to read. A label search returns every label that mentions
// the term, and most of them are generic copies of one drug (dozens of
// "chlorpromazine hydrochloride" labels ahead of the single label for another
// drug). This picks one name per active ingredient so each drug is read once.
// Pure functions, no I/O: see drug-names.test.ts.

// Salt and form words that differ between labels of the same active ingredient.
const SALT_WORDS = new Set([
  'hydrochloride', 'hcl', 'hci', 'dihydrochloride', 'hydrobromide', 'sodium', 'disodium', 'potassium', 'calcium', 'magnesium',
  'sulfate', 'acetate', 'maleate', 'tartrate', 'bitartrate', 'mesylate', 'citrate', 'phosphate', 'succinate', 'besylate',
  'bromide', 'chloride', 'fumarate', 'nitrate', 'tromethamine', 'anhydrous', 'monohydrate', 'dihydrate',
]);

/** One key per active ingredient. Used only to avoid reading the same drug twice; an unlisted salt just reads it twice. */
export function ingredientKey(genericName: string): string {
  const words = genericName.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean);
  const kept = words.filter((w) => !SALT_WORDS.has(w));
  return (kept.length > 0 ? kept : words).join(' ');
}

/**
 * From the label counts per generic name (most labels first), the generic
 * names to read: the first name seen for each active ingredient, up to `max`.
 */
export function distinctIngredients(counts: Array<{ term: string }>, max: number): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const c of counts) {
    const term = String(c?.term || '').trim();
    const key = ingredientKey(term);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    names.push(term);
    if (names.length === max) break;
  }
  return names;
}
