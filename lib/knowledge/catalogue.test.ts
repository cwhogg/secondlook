import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDiseaseByGeneLabel, findDiseaseByLooseName, findDiseaseByOmim, findDiseasesByGene, findSubtype, findSubtypesByGene, genesNamedIn, listsAsSubtype } from './catalogue.ts';
import type { DiseaseProfile } from '../types/knowledge-base';

const profile = (p: Partial<DiseaseProfile>): DiseaseProfile => ({ aliases: [], ...p }) as DiseaseProfile;

const db: DiseaseProfile[] = [
  profile({ id: 'tubb2b', name: 'Polymicrogyria due to TUBB2B mutation', aliases: ['complex cortical dysplasia with other brain malformations 7'], omimId: '610031', omimIds: ['610031'], genes: ['TUBB2B'] }),
  profile({ id: 'metachondromatosis', name: 'Metachondromatosis', genes: ['PTPN11'] }),
  profile({ id: 'sox2', name: 'Anophthalmia/Microphthalmia-Esophageal Atresia Syndrome', genes: ['SOX2'] }),
  profile({ id: 'atr', name: 'Familial Cutaneous Telangiectasia and Oropharyngeal Cancer Predisposition Syndrome', genes: ['ATR'] }),
  profile({ id: 'dysgyria', name: 'Tubulinopathy-associated Dysgyria', genes: ['TUBA1A', 'TUBB2B', 'TUBB3'] }),
  profile({ id: 'mtdps6', name: 'Mitochondrial DNA depletion syndrome, hepatocerebral form due to MPV17 deficiency', aliases: ['Navajo neurohepatopathy'], genes: ['MPV17'] }),
  profile({ id: 'cmt2ee', name: 'Charcot-Marie-Tooth disease type 2EE', genes: ['MPV17'] }),
  profile({ id: 'marfan', name: 'Marfan syndrome', genes: ['FBN1'] }),
  profile({ id: 'ectopia', name: 'Isolated ectopia lentis', genes: ['FBN1'] }),
  profile({
    id: 'mac-wide',
    name: 'Isolated Microphthalmia-Anophthalmia-Coloboma',
    subtypes: [
      { name: 'isolated microphthalmia 2', omimId: '610093', genes: ['VSX2'] },
      { name: 'microphthalmia/coloboma 11', omimId: '620731', genes: ['FZD5'] },
      { name: 'microphthalmia, isolated, with coloboma 5', omimId: '611638', genes: ['SHH'], profileId: 'has-own' },
    ],
  }),
  profile({ id: 'mac-narrow', name: 'Colobomatous Microphthalmia', subtypes: [{ name: 'microphthalmia/coloboma 11', omimId: '620731', genes: ['FZD5'] }] }),
];

test('a profile is found by its OMIM number, however the number is written', () => {
  for (const text of ['610031', 'OMIM:610031', 'MIM 610031', 'Cortical dysplasia (#610031)']) {
    assert.equal(findDiseaseByOmim(db, text)?.id, 'tubb2b');
  }
  assert.equal(findDiseaseByOmim(db, '999999'), null);
  assert.equal(findDiseaseByOmim(db, 'chromosome 16101234 region'), null); // not a six-digit number on its own
});

test('a gene-named label means the profile that gene alone causes', () => {
  assert.equal(findDiseaseByGeneLabel(db, 'TUBB2B-related tubulinopathy (complex cortical dysplasia)')?.id, 'tubb2b');
});

test('a group profile that merely lists the gene among others is not the answer', () => {
  assert.equal(findDiseaseByGeneLabel(db, 'TUBB3-related tubulinopathy'), null);
});

test('several profiles for one gene: the label must point at one of them', () => {
  assert.equal(findDiseaseByGeneLabel(db, 'MPV17-related mitochondrial DNA maintenance defect (neurohepatopathy spectrum)')?.id, 'mtdps6');
  assert.equal(findDiseaseByGeneLabel(db, 'MPV17-related disorder'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'FBN1-related connective tissue disorder'), null);
});

test('a gene with one profile is not matched to a label about another of its conditions', () => {
  assert.equal(findDiseaseByGeneLabel(db, 'Noonan syndrome with multiple lentigines due to PTPN11 variants'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'PTPN11-related autosomal dominant disorder'), null); // only words that mean nothing are shared
});

test('a label that is nothing but the gene is not matched', () => {
  assert.equal(findDiseaseByGeneLabel(db, 'SOX2 disorder'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'SOX2-related anophthalmia')?.id, 'sox2');
});

test('a gene with other conditions needs two shared words, not one', () => {
  // TUBB2B also sits in the dysgyria group profile, so it has more than one condition here.
  assert.equal(findDiseaseByGeneLabel(db, 'TUBB2B-related cortical tubulinopathy'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'TUBB2B-related complex cortical malformation')?.id, 'tubb2b');
});

test('part of a hyphenated name is not a gene', () => {
  assert.deepEqual(genesNamedIn(db, 'Alpha-thalassemia (ATR-X)'), []);
  assert.deepEqual(genesNamedIn(db, 'ATR-related Seckel syndrome'), ['ATR']);
});

test('no gene match on a negated label, a label naming two genes, or a list', () => {
  assert.equal(findDiseaseByGeneLabel(db, 'Cortical dysplasia from TUBB2B-independent causes'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'Complex cortical dysplasia group, including TUBB2B-related forms'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'Cortical dysplasia / TUBB2B-related complex cortical dysplasia'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'TUBB2B-negative cortical dysplasia'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'Non-TUBB2B tubulinopathy'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'TUBB2B and MPV17 overlap'), null);
  assert.equal(findDiseaseByGeneLabel(db, 'TUBB2B or DYNC1H1 cortical malformation'), null);
});

test('only capitalised symbols of three or more characters are read as genes', () => {
  assert.deepEqual(genesNamedIn(db, 'Tubb2b-like disorder, AR inheritance'), []);
  assert.deepEqual(genesNamedIn(db, 'TUBB2B-related tubulinopathy'), ['TUBB2B']);
  assert.deepEqual(genesNamedIn(db, 'FZD5-related coloboma'), ['FZD5']); // known only as the gene of a listed subtype
});

test('profiles for a gene come with the single-gene profile first', () => {
  assert.deepEqual(findDiseasesByGene(db, 'tubb2b').map((d) => d.id), ['tubb2b', 'dysgyria']);
  assert.deepEqual(findDiseasesByGene(db, 'NOPE1'), []);
});

test('a subtype without its own profile is found under the most specific group that lists it', () => {
  const byName = findSubtype(db, 'Microphthalmia/coloboma 11');
  assert.equal(byName?.parent.id, 'mac-narrow');
  assert.equal(byName?.subtype.omimId, '620731');
  assert.equal(findSubtype(db, 'OMIM:620731')?.parent.id, 'mac-narrow');
  assert.deepEqual(findSubtypesByGene(db, 'FZD5').map((h) => h.parent.id), ['mac-narrow']);
});

test('a subtype that has its own profile is left to the name lookup', () => {
  assert.equal(findSubtype(db, 'microphthalmia, isolated, with coloboma 5'), null);
});

test('a group profile lists another profile as its subtype only through the subtype list', () => {
  const group = db.find((d) => d.id === 'mac-wide')!;
  assert.equal(listsAsSubtype(group, profile({ id: 'has-own' })), true);
  assert.equal(listsAsSubtype(group, profile({ id: 'marfan' })), false);
});

test('a name the pipeline has shortened to its catalogue form still finds its profile', () => {
  const kb = [
    profile({ id: 'del1p36', name: '1p36 Deletion Syndrome', aliases: ['chromosome 1p36 deletion syndrome'] }),
    profile({ id: 'sotos', name: 'Sotos Syndrome' }),
    profile({ id: 'del5q35', name: 'Deletion 5q35 Syndrome', aliases: ['Sotos syndrome'] }),
    profile({ id: 'eds3', name: 'Ehlers-Danlos Syndrome Type III' }),
    profile({ id: 'dup-a', name: 'GATA2 Deficiency' }),
    profile({ id: 'dup-b', name: 'GATA2 deficiency syndrome' }),
  ];
  assert.equal(findDiseaseByLooseName(kb, 'Chromosome 1p36 Deletion')?.id, 'del1p36');
  assert.equal(findDiseaseByLooseName(kb, 'Ehlers Danlos Type 3')?.id, 'eds3');
  // A profile named after the condition wins over one that only lists the name as an alias.
  assert.equal(findDiseaseByLooseName(kb, 'Sotos (NSD1-related cerebral gigantism)')?.id, 'sotos');
  // Two profiles with the same name: no guess.
  assert.equal(findDiseaseByLooseName(kb, 'GATA2 deficiency'), null);
  assert.equal(findDiseaseByLooseName(kb, 'the syndrome'), null);
});
