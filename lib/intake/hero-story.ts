/**
 * The story box on the homepage (components/marketing/hero-story-box.tsx):
 * the length limit and the starter lines. What a visitor types there opens
 * the interview (app/start).
 */

/** Longest main-health-concern text the intake accepts, typed or uploaded. */
export const PRIMARY_CONCERN_MAX = 100_000;

/**
 * Sentence openers for a visitor facing a blank box. Each ends mid-sentence
 * so it reads as unfinished and invites the next words.
 */
export const STARTERS: { label: string; text: string }[] = [
  {
    label: 'Fatigue no test explains',
    text: 'I’ve had fatigue that rest doesn’t fix, and the tests so far have come back normal. It started ',
  },
  {
    label: 'Symptoms no one has connected',
    text: 'I have symptoms in several parts of my body that no one has connected: ',
  },
  {
    label: 'A diagnosis that doesn’t fit',
    text: 'I was given a diagnosis, but it doesn’t explain ',
  },
  {
    label: 'My child’s symptoms',
    text: 'My child has had symptoms that no one has been able to explain. They started ',
  },
];

function isUntouchedStarter(story: string): boolean {
  const trimmed = story.trim();
  return STARTERS.some((s) => s.text.trim() === trimmed);
}

/**
 * The box's text after a starter is clicked. A starter fills an empty box or
 * replaces another starter; it never replaces words the visitor wrote.
 */
export function storyAfterStarter(current: string, starterText: string): string {
  if (!current.trim() || isUntouchedStarter(current)) return starterText;
  return current;
}
