#!/usr/bin/env node
/**
 * Links each disease profile to its entry in the Mondo catalogue and copies over
 * identification data only: catalogue names (as aliases), OMIM numbers, causative
 * genes, and the numbered subtypes that sit under a group entry.
 *
 * It never touches symptoms, criteria, findings or any other clinical content.
 *
 * Why: most profiles were built from Orphanet and could be found only under their
 * Orphanet name. A specialist who looked one up by its OMIM name or by its gene got
 * nothing back, and the answer was then scored without its profile.
 *
 * Sources (both already used by this repo, both git-ignored downloads):
 *   scripts/mondo-data/mondo.json           (scripts/build-mondo-assets.mjs fetches it)
 *   scripts/orphanet-data/en_product6.xml   (Orphanet's disorder-to-gene file; optional)
 *
 * How a profile is linked, in order. A link that cannot be confirmed is not made:
 *   1. The profile's name is a catalogue name (label or exact synonym) of one entry.
 *   2. One of its aliases is, and the profile's Orphanet or OMIM number agrees.
 *   3. Its Orphanet or OMIM number points at an entry whose name says the same thing:
 *      every word of the shorter name is in the longer one. Numbers alone are not trusted: several hundred
 *      profiles carry a wrong Orphanet number.
 *
 * Usage:
 *   node scripts/kb-catalogue-links.mjs --dry-run    counts only, writes nothing
 *   node scripts/kb-catalogue-links.mjs              writes the profiles
 * Then: node scripts/compile-kb.js
 * A report of every link and every corrected number goes to data/kb-catalogue-links-report.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DISEASES_DIR = path.join(ROOT, 'lib', 'knowledge', 'diseases');
const MONDO_FILE = path.join(ROOT, 'scripts', 'mondo-data', 'mondo.json');
const GENES_FILE = path.join(ROOT, 'scripts', 'orphanet-data', 'en_product6.xml');
const REPORT_FILE = path.join(ROOT, 'data', 'kb-catalogue-links-report.json');
const DRY_RUN = process.argv.includes('--dry-run');

// ---------- names ----------

/** Same squashing findDiseaseByName uses, plus accents. */
export const squash = (s) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const STOP = new Set(['syndrome', 'disease', 'disorder', 'the', 'and', 'with', 'due', 'type', 'related', 'associated', 'form', 'deficiency']);
const contentWords = (s) => new Set(
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)),
);
/** Share of the shorter name's words found in the other name. */
export function wordOverlap(a, b) {
  const A = contentWords(a), B = contentWords(b);
  if (!A.size || !B.size) return 0;
  const [small, big] = A.size <= B.size ? [A, B] : [B, A];
  let hit = 0;
  for (const w of small) if (big.has(w)) hit++;
  return hit / small.size;
}
/** Shared words over all words. */
function jaccard(a, b) {
  const A = contentWords(a), B = contentWords(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const w of A) if (B.has(w)) hit++;
  return hit / (A.size + B.size - hit);
}
/**
 * Two names for one condition, as far as words can tell: every word of the shorter is in the longer, and they
 * share at least half their words. "X-linked intellectual disability, Raymond type" and "..., Siderius type"
 * fail on the first test. That matters because a guessed number is usually wrong by one entry in the same family.
 */
const sameCondition = (a, b) => wordOverlap(a, b) === 1 && jaccard(a, b) >= 0.5;

const numberTokens = (s) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => /^(\d+[a-z]?|i{1,3}|iv|v|vi{1,3}|ix|x)$/.test(w)).sort().join(' ');
const sameNumbers = (a, b) => numberTokens(a) === numberTokens(b);

// ---------- Mondo ----------

function loadMondo() {
  const g = JSON.parse(fs.readFileSync(MONDO_FILE, 'utf8')).graphs[0];
  const short = (u) => u.split('/').pop();
  const labelOf = new Map(g.nodes.map((n) => [short(n.id), n.lbl]));
  const nodes = new Map();
  for (const n of g.nodes) {
    const id = short(n.id);
    if (!id.startsWith('MONDO_') || !n.lbl || n.meta?.deprecated) continue;
    const exactMatches = (n.meta?.basicPropertyValues || []).filter((b) => b.pred.endsWith('core#exactMatch')).map((b) => b.val);
    const synonyms = (n.meta?.synonyms || []).filter((s) => s.pred === 'hasExactSynonym');
    nodes.set(id, {
      id: id.replace('_', ':'),
      label: n.lbl,
      names: [n.lbl, ...synonyms.filter((s) => !/ABBREVIATION/.test(s.synonymType || '')).map((s) => s.val)],
      abbreviations: synonyms.filter((s) => /ABBREVIATION/.test(s.synonymType || '')).map((s) => s.val),
      omim: exactMatches.filter((v) => v.includes('omim.org/entry/')).map((v) => v.split('/').pop()).filter((x) => /^\d{6}$/.test(x)),
      orpha: exactMatches.filter((v) => v.includes('Orphanet_')).map((v) => v.split('_').pop()),
      genes: [],
      children: [],
    });
  }
  for (const e of g.edges) {
    const s = short(e.sub), o = short(e.obj);
    if (e.pred === 'is_a' && nodes.has(s) && nodes.has(o)) nodes.get(o).children.push(s);
    // RO_0004003: has material basis in germline mutation in
    if (short(e.pred) === 'RO_0004003' && nodes.has(s) && labelOf.get(o)) nodes.get(s).genes.push(labelOf.get(o));
  }
  return nodes;
}

/** Orphanet number -> genes that cause the disorder (not modifiers, candidates or biomarkers). */
function loadOrphanetGenes() {
  const out = new Map();
  if (!fs.existsSync(GENES_FILE)) return out;
  const xml = fs.readFileSync(GENES_FILE, 'utf8');
  for (const block of xml.split('<Disorder id=').slice(1)) {
    const code = block.match(/<OrphaCode>(\d+)<\/OrphaCode>/)?.[1];
    if (!code) continue;
    const genes = new Set();
    for (const assoc of block.split('<DisorderGeneAssociation>').slice(1)) {
      const symbol = assoc.match(/<Symbol>([^<]+)<\/Symbol>/)?.[1];
      const type = assoc.match(/<DisorderGeneAssociationType[^>]*>\s*<Name[^>]*>([^<]+)<\/Name>/)?.[1] || '';
      if (symbol && /^Disease-causing/.test(type)) genes.add(symbol);
    }
    if (genes.size) out.set(code, [...genes]);
  }
  return out;
}

// ---------- link ----------

function main() {
  if (!fs.existsSync(MONDO_FILE)) {
    console.error(`Missing ${MONDO_FILE}. Run scripts/build-mondo-assets.mjs first.`);
    process.exit(1);
  }
  const nodes = loadMondo();
  const orphanetGenes = loadOrphanetGenes();
  const byName = new Map(), byOrpha = new Map(), byOmim = new Map();
  const add = (m, k, v) => (m.get(k) || m.set(k, new Set()).get(k)).add(v);
  for (const [id, n] of nodes) {
    for (const nm of n.names) if (squash(nm).length >= 6) add(byName, squash(nm), id);
    for (const o of n.orpha) add(byOrpha, o, id);
    for (const o of n.omim) add(byOmim, o, id);
  }

  const files = fs.readdirSync(DISEASES_DIR).filter((f) => f.endsWith('.json'));
  const profiles = files.map((f) => ({ file: f, p: JSON.parse(fs.readFileSync(path.join(DISEASES_DIR, f), 'utf8')) }));
  const digits = (v) => (v ? String(v).replace(/\D/g, '') : '');
  const orphaUse = new Map();
  for (const { p } of profiles) if (digits(p.orphanetId)) orphaUse.set(digits(p.orphanetId), (orphaUse.get(digits(p.orphanetId)) || 0) + 1);

  const how = {};
  const linkOf = new Map(), methodOf = new Map(); // file -> mondo key, and how it was found
  for (const { file, p } of profiles) {
    const orpha = digits(p.orphanetId), omim = digits(p.omimId);
    const idNodes = new Set([...(byOrpha.get(orpha) || []), ...(byOmim.get(omim) || [])]);
    const pickOne = (ids) => {
      if (ids.size === 1) return [...ids][0];
      const agreeing = [...ids].filter((i) => idNodes.has(i));
      return agreeing.length === 1 ? agreeing[0] : null;
    };
    let link = null, method = 'none';
    const nameIds = byName.get(squash(p.name));
    if (nameIds && (link = pickOne(nameIds))) method = 'name';
    if (!link) {
      const aliasIds = new Set();
      for (const a of p.aliases || []) for (const i of byName.get(squash(a)) || []) if (idNodes.has(i)) aliasIds.add(i);
      if (aliasIds.size === 1) { link = [...aliasIds][0]; method = 'alias + number'; }
    }
    if (!link) {
      const mine = [p.name, ...(p.aliases || [])];
      const fits = [...idNodes].filter((i) => {
        const n = nodes.get(i);
        const viaOrpha = n.orpha.includes(orpha), viaOmim = n.omim.includes(omim);
        if (!viaOmim && (orphaUse.get(orpha) || 0) > 3) return false; // a number pasted onto many profiles
        // On an OMIM number alone, "X" must not be linked to "X, type 1": the subtype numbers have to agree too.
        const ok = (x, y) => sameCondition(x, y) && (viaOrpha || sameNumbers(x, y));
        return n.names.some((y) => mine.some((x) => ok(x, y)));
      });
      if (fits.length === 1) { link = fits[0]; method = 'number + similar name'; }
    }
    how[method] = (how[method] || 0) + 1;
    if (link) { linkOf.set(file, link); methodOf.set(file, method); }
  }

  const SUBTYPE_LIMIT = 150;
  const descendants = (key) => {
    const seen = new Set(), stack = [...nodes.get(key).children];
    while (stack.length) { const c = stack.pop(); if (seen.has(c)) continue; seen.add(c); stack.push(...nodes.get(c).children); }
    return [...seen];
  };

  // One catalogue entry, one profile. When several profiles reach the same entry, the one named after it keeps
  // the link; a profile that got there by its number alone (a variant of the condition, or a wider group that
  // was given the condition's number) would otherwise take on its names, numbers and gene.
  const claims = new Map();
  for (const [file, key] of linkOf) (claims.get(key) || claims.set(key, []).get(key)).push(file);
  let released = 0;
  for (const filesOfNode of claims.values()) {
    if (filesOfNode.length < 2) continue;
    const named = filesOfNode.filter((f) => methodOf.get(f) === 'name');
    const node = nodes.get(filesOfNode.length ? linkOf.get(filesOfNode[0]) : '');
    const closeness = (f) => { const p = profiles.find((x) => x.file === f).p; return Math.max(...node.names.map((y) => jaccard(p.name, y))); };
    const closest = [...filesOfNode].sort((a, b) => closeness(b) - closeness(a))[0];
    for (const f of filesOfNode) {
      if (named.length ? named.includes(f) : f === closest) continue;
      linkOf.delete(f); how[methodOf.get(f)]--; how['none (entry already has a profile)'] = (how['none (entry already has a profile)'] || 0) + 1; released++;
    }
  }

  // Which profile stands for a catalogue entry (for "has its own profile" on a subtype).
  const profileOfNode = new Map();
  for (const { file, p } of profiles) {
    const k = linkOf.get(file);
    if (k && !profileOfNode.has(k)) profileOfNode.set(k, p.id);
  }

  // Names already taken by some profile: a new alias must not point two ways.
  const taken = new Map(); // squashed -> profile id
  for (const { p } of profiles) for (const nm of [p.name, ...(p.aliases || [])]) if (!taken.has(squash(nm))) taken.set(squash(nm), p.id);
  const wanted = new Map(); // squashed -> set of profile ids that would add it
  for (const { file, p } of profiles) {
    const n = nodes.get(linkOf.get(file));
    if (!n) continue;
    for (const nm of [...n.names, ...n.abbreviations]) add(wanted, squash(nm), p.id);
  }

  const report = { builtAt: new Date().toISOString(), linkedBy: how, corrected: [], omimDisagreements: [], links: {} };
  const totals = { linked: 0, aliasesAdded: 0, profilesGainingAliases: 0, omimFilled: 0, withOmimIds: 0, withGenes: 0, singleGene: 0, withSubtypes: 0, subtypes: 0, subtypeListsCutToChildren: 0, subtypeListsDropped: 0, orphaCorrected: 0, omimCorrected: 0, written: 0 };

  for (const { file, p } of profiles) {
    const key = linkOf.get(file);
    const n = nodes.get(key);
    if (!n) continue;
    totals.linked++;
    report.links[p.id] = n.id;

    // names
    const newAliases = [];
    for (const nm of [...n.names, ...n.abbreviations]) {
      const s = squash(nm);
      if (s.length < 5) continue;                       // "NN", "MAC": too short to be safe
      if (taken.has(s)) continue;                       // this or another profile already answers to it
      if (wanted.get(s).size > 1) continue;             // two profiles would claim it
      if (newAliases.some((a) => squash(a) === s)) continue;
      newAliases.push(nm);
    }
    if (newAliases.length) { totals.aliasesAdded += newAliases.length; totals.profilesGainingAliases++; }

    // numbers. A number on the profile is replaced only when it is demonstrably wrong: the profile is named
    // after this catalogue entry, the entry has exactly one such number, and the profile's own number belongs
    // to nothing with a similar name (or to nothing at all, or is pasted onto many profiles).
    const mine = [p.name, ...(p.aliases || [])];
    const pointsElsewhere = (ids) => ![...(ids || [])].some((i) => nodes.get(i).names.some((y) => mine.some((x) => wordOverlap(x, y) >= 0.6)));
    const named = methodOf.get(file) === 'name';
    const omim = digits(p.omimId), orpha = digits(p.orphanetId);
    let omimId = p.omimId, orphanetId = p.orphanetId;
    if (!omim && n.omim.length === 1) { omimId = n.omim[0]; totals.omimFilled++; }
    else if (omim && n.omim.length && !n.omim.includes(omim)) {
      if (named && n.omim.length === 1 && pointsElsewhere(byOmim.get(omim))) {
        report.corrected.push({ id: p.id, name: p.name, field: 'omimId', was: p.omimId, now: n.omim[0] });
        omimId = n.omim[0]; totals.omimCorrected++;
      } else report.omimDisagreements.push({ id: p.id, profile: omim, catalogue: n.omim });
    }
    if (named && n.orpha.length === 1 && orpha !== n.orpha[0] && ((orphaUse.get(orpha) || 0) > 3 || pointsElsewhere(byOrpha.get(orpha)))) {
      report.corrected.push({ id: p.id, name: p.name, field: 'orphanetId', was: p.orphanetId || null, now: `ORPHA:${n.orpha[0]}` });
      orphanetId = `ORPHA:${n.orpha[0]}`; totals.orphaCorrected++;
    }

    // genes: the catalogue's own gene link, plus Orphanet's causative genes for the entry's Orphanet number
    const genes = [...new Set([...n.genes, ...n.orpha.flatMap((o) => orphanetGenes.get(o) || [])])].sort();

    // Entries below this one that are conditions in their own right (an OMIM number or a causative gene).
    // All of them when that is still a list of subtypes; the direct children when the whole branch is too large;
    // nothing when even that is: an entry with more than SUBTYPE_LIMIT children is a chapter of the catalogue,
    // not a condition with subtypes, and its list would tell a reader nothing.
    const isCondition = (c) => c.omim.length || c.genes.length;
    const below = descendants(key).map((c) => nodes.get(c)).filter(isCondition);
    const direct = n.children.map((c) => nodes.get(c)).filter(isCondition);
    const chosen = below.length <= SUBTYPE_LIMIT ? below : direct.length <= SUBTYPE_LIMIT ? direct : [];
    if (below.length > SUBTYPE_LIMIT) totals[direct.length <= SUBTYPE_LIMIT ? 'subtypeListsCutToChildren' : 'subtypeListsDropped']++;
    const subtypes = chosen
      .map((c) => {
        const own = profileOfNode.get(c.id.replace(':', '_'));
        return {
          name: c.label,
          ...(c.omim.length ? { omimId: c.omim[0] } : {}),
          ...(c.genes.length ? { genes: [...new Set(c.genes)].sort() } : {}),
          ...(own && own !== p.id ? { profileId: own } : {}),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));

    if (n.omim.length) totals.withOmimIds++;
    if (genes.length) totals.withGenes++;
    if (genes.length === 1) totals.singleGene++;
    if (subtypes.length) { totals.withSubtypes++; totals.subtypes += subtypes.length; }

    // Rebuild with the identification fields together, everything else untouched and in place.
    const next = {};
    for (const [k, v] of Object.entries(p)) {
      if (['mondoId', 'omimIds', 'genes', 'subtypes', 'omimId', 'orphanetId'].includes(k)) continue;
      if (k === 'aliases') { next.aliases = [...(p.aliases || []), ...newAliases]; continue; }
      next[k] = v;
      if (k === 'icd10Codes') {
        if (omimId) next.omimId = omimId;
        if (n.omim.length) next.omimIds = n.omim;
        if (orphanetId) next.orphanetId = orphanetId;
        next.mondoId = n.id;
        if (genes.length) next.genes = genes;
        if (subtypes.length) next.subtypes = subtypes;
      }
    }
    const text = JSON.stringify(next, null, 2) + '\n';
    if (text !== JSON.stringify(p, null, 2) + '\n') {
      totals.written++;
      if (!DRY_RUN) fs.writeFileSync(path.join(DISEASES_DIR, file), text);
    }
  }

  console.log(`Profiles: ${profiles.length}`);
  console.log('Linked by:', how);
  console.log(totals);
  console.log(`OMIM number on the profile differs from the catalogue's and was left alone: ${report.omimDisagreements.length} (listed in the report)`);
  if (!DRY_RUN) {
    fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
    fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 1));
    console.log(`Report: ${path.relative(ROOT, REPORT_FILE)}`);
  } else {
    console.log('(dry run: nothing written)');
    if (process.argv.includes('--show')) {
      console.log('Corrected numbers, sample:', report.corrected.filter((_, i) => i % Math.ceil(report.corrected.length / 16) === 0));
      console.log('OMIM disagreements, first 10:', report.omimDisagreements.slice(0, 10));
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
