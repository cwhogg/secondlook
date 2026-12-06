// Display only. Works out which conditions on the results page to show as
// "closely related", from the clusters the pipeline already produces
// (`differentialClusters`). It never changes the list, its order or its
// scores: the page shows the same cards, plus a note saying which of them
// share one presentation and what tells them apart.
// Pure functions, no I/O: see related-groups.test.ts.

export interface ListedCondition {
  /** The name shown on the card. */
  name: string;
  /** The pipeline's own name for it, when the card shows a longer display name. */
  canonicalName?: string;
  /** Knowledge-base variants appended below the ranked list are never grouped. */
  expansionSource?: string;
}

export interface ClusterInput {
  clusterName: string;
  diagnoses: string[];
  sharedFeatures?: string[];
  distinguishingTests?: string[];
}

export interface RelatedGroup {
  name: string;
  /** Positions in the list, in list order. */
  members: number[];
  sharedFeatures: string[];
  distinguishingTests: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const GENERIC = new Set(['disease', 'diseases', 'syndrome', 'syndromes', 'disorder', 'disorders', 'type', 'with', 'and', 'the', 'related', 'form']);
/** The words of a name that carry its meaning. */
const keyWords = (s: string) => norm(s).split(' ').filter((w) => w.length >= 4 && !GENERIC.has(w));

export function relatedGroups(conditions: ListedCondition[], clusters: ClusterInput[] | undefined): RelatedGroup[] {
  if (!Array.isArray(clusters) || clusters.length === 0) return [];
  const namesOf = (c: ListedCondition) => [c.name, c.canonicalName].filter(Boolean).map((n) => norm(n as string));
  const taken = new Set<number>();
  const groups: RelatedGroup[] = [];

  for (const cluster of clusters) {
    const wanted = (cluster.diagnoses || []).map(norm).filter(Boolean);
    const members: number[] = [];
    conditions.forEach((c, i) => {
      if (c.expansionSource || taken.has(i)) return;
      if (namesOf(c).some((n) => wanted.includes(n))) members.push(i);
    });
    // A condition belongs to one group only: the first cluster that names it.
    if (members.length < 2) continue;
    members.forEach((i) => taken.add(i));
    groups.push({
      name: cluster.clusterName,
      members,
      sharedFeatures: cluster.sharedFeatures || [],
      distinguishingTests: cluster.distinguishingTests || [],
    });
  }

  // A broader label for the same thing ("X, type A or type B" beside "X type A"
  // and "X type B") is often left out of the cluster. Add an ungrouped
  // condition to a group when every meaningful word of its name already
  // appears in the names of that group's members.
  conditions.forEach((c, i) => {
    if (c.expansionSource || taken.has(i)) return;
    const words = keyWords(c.name);
    if (words.length === 0) return;
    for (const g of groups) {
      const vocabulary = new Set(g.members.flatMap((m) => [conditions[m].name, conditions[m].canonicalName || ''].flatMap(keyWords)));
      if (words.every((w) => vocabulary.has(w))) {
        g.members.push(i);
        g.members.sort((a, b) => a - b);
        taken.add(i);
        break;
      }
    }
  });

  return groups;
}
