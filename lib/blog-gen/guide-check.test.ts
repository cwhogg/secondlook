import { test } from "node:test"
import assert from "node:assert/strict"
import { guideProblems } from "./guide-check.ts"

const ok = `**Short answer:** Ask what was tested and what was not, and agree what happens next.

## Why can normal results still leave me unwell?
A normal result rules out what that test looks for.

## What should I ask my doctor?
1. What did these tests check?
2. What would change the plan?

## When should I ask for a referral?
When the same question has gone unanswered at two or three visits.

## How do I keep a record?
Write down episodes as they happen. You can [start a free symptom analysis](https://www.secondlookdx.com/step-1).
`

test("a process guide with no medical facts passes", () => {
  assert.deepEqual(guideProblems(ok), [])
})

test("statistics, doses and unnamed research are rejected", () => {
  assert.ok(guideProblems(ok + "\nAbout 30% of people wait years.").includes("contains a percentage"))
  assert.ok(guideProblems(ok + "\nTake 400 mg daily.").some((p) => p.includes("dose")))
  assert.ok(guideProblems(ok + "\nIt takes 4.8 years and 17 doctors on average.").some((p) => p.includes("number above ten")))
  assert.ok(guideProblems(ok + "\nStudies show that timelines help.").includes("appeals to research without a source"))
  assert.ok(guideProblems(ok + "\nIt affects 1 in 2000 people.").some((p) => p.includes("rate") || p.includes("number")))
  assert.ok(guideProblems(ok + "\nMost patients with lupus have a rash.").includes("generalises about patients with a condition"))
})

test("structure is required", () => {
  const p = guideProblems("Some text.\n\n## A heading\nBody.")
  assert.ok(p.some((x) => x.includes("Short answer")))
  assert.ok(p.some((x) => x.includes("question headings")))
  assert.ok(p.some((x) => x.includes("link")))
})

test("list numbering and links are not counted as numbers", () => {
  const withList = ok + "\n11. An eleventh step.\n12. A twelfth, see [this](https://example.test/2026/12/page).\n"
  assert.deepEqual(guideProblems(withList), [])
})
