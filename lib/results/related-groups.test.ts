import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relatedGroups } from './related-groups.ts';

const list = [
  { name: 'Transthyretin amyloid cardiomyopathy (wild-type ATTR)' },
  { name: 'Hereditary transthyretin amyloidosis (ATTRv)' },
  {
    name: 'Systemic AL (light-chain) amyloidosis with cardiac and peripheral nerve involvement',
    canonicalName: 'Systemic AL (light-chain) amyloidosis',
  },
  { name: 'Transthyretin Amyloidosis (ATTR, wild-type or hereditary)' },
  { name: 'Primary hypothyroidism' },
  { name: 'Restrictive Cardiomyopathy' },
  { name: 'POEMS Syndrome' },
  { name: 'Multiple Myeloma', expansionSource: 'family' },
];
const clusters = [
  {
    clusterName: 'Systemic amyloidosis (ATTRwt/ATTRv/AL)',
    diagnoses: [
      'Transthyretin amyloid cardiomyopathy (wild-type ATTR)',
      'Hereditary transthyretin amyloidosis (ATTRv)',
      'Systemic AL (light-chain) amyloidosis',
    ],
    sharedFeatures: ['Carpal tunnel syndrome'],
    distinguishingTests: ['TTR sequencing'],
  },
  {
    clusterName: 'Monoclonal plasma-cell disorders',
    diagnoses: ['Systemic AL (light-chain) amyloidosis', 'POEMS Syndrome', 'Multiple Myeloma'],
  },
];

test('groups the conditions a cluster names, matching the card name or the pipeline name', () => {
  const [g] = relatedGroups(list, clusters);
  assert.equal(g.name, 'Systemic amyloidosis (ATTRwt/ATTRv/AL)');
  assert.ok([0, 1, 2].every((i) => g.members.includes(i)));
  assert.deepEqual(g.distinguishingTests, ['TTR sequencing']);
});

test('a broader label made of the same words joins the group', () => {
  const [g] = relatedGroups(list, clusters);
  assert.deepEqual(g.members, [0, 1, 2, 3]);
});

test('conditions that only share one word do not join', () => {
  const [g] = relatedGroups(list, clusters);
  assert.ok(!g.members.includes(4)); // hypothyroidism
  assert.ok(!g.members.includes(5)); // "restrictive" is not in the group's names
});

test('a condition is in one group only, and a group needs two listed members', () => {
  // The second cluster is left with POEMS alone (AL is taken; myeloma is an appended variant).
  assert.equal(relatedGroups(list, clusters).length, 1);
});

test('no clusters, or clusters naming nothing on the list, give no groups', () => {
  assert.deepEqual(relatedGroups(list, undefined), []);
  assert.deepEqual(relatedGroups(list, [{ clusterName: 'x', diagnoses: ['Something else', 'Another'] }]), []);
});

test('the list itself is never changed', () => {
  const copy = JSON.parse(JSON.stringify(list));
  relatedGroups(list, clusters);
  assert.deepEqual(list, copy);
});
