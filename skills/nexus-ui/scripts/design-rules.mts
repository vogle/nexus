// The lint rules of the ui pack's design-check: id, tier and a one-line summary.
//
// references/lint-rules.md lists the same ids and tiers in the same order; tests/design-check.test.mts compares the
// two, so a rule added in one place and not the other fails the suite.
//
//   floor   always blocks; no exception is possible.
//   reflex  blocks unless the project's DESIGN.md lists an exception for the rule id, with a reason.
//   finish  never blocks; it is polish for the review.

export type Tier = 'floor' | 'reflex' | 'finish';
export type Rule = { id: string; tier: Tier; summary: string };

export const RULES: readonly Rule[] = [
  { id: 'gradient-text', tier: 'floor', summary: 'text filled with a gradient (background-clip: text, bg-clip-text with a gradient)' },
  { id: 'lorem-ipsum', tier: 'floor', summary: 'lorem ipsum filler text left in the source' },
  { id: 'low-contrast-text', tier: 'floor', summary: 'a color and background-color pair in one rule below 4.5:1' },
  { id: 'default-indigo-primary', tier: 'reflex', summary: 'the framework default indigo or violet used as the primary color' },
  { id: 'placeholder-names', tier: 'reflex', summary: 'placeholder people or companies (John Doe, Acme Inc, foo@example.com)' },
  { id: 'raw-color', tier: 'reflex', summary: 'a raw color value outside custom property declarations and the token files' },
  { id: 'identical-card-row', tier: 'reflex', summary: 'three or more sibling cards with the same class string in a row' },
  { id: 'eyebrow-labels', tier: 'reflex', summary: 'a small uppercase label above most headings' },
  { id: 'uniform-entrance-animation', tier: 'reflex', summary: 'the same entrance animation on four or more elements of a file' },
  { id: 'glassmorphism', tier: 'reflex', summary: 'a backdrop blur over a translucent fill' },
  { id: 'check-circle-marker', tier: 'reflex', summary: 'a check in a circle as the marker of three or more list items' },
  { id: 'steps-not-sequence', tier: 'reflex', summary: 'numbered step labels that do not count 1, 2, 3 in order' },
  { id: 'font-count', tier: 'reflex', summary: 'more than two typefaces across the scanned files' },
  { id: 'stock-copy-en', tier: 'reflex', summary: 'stock marketing phrases in English UI copy' },
  { id: 'stock-copy-ko', tier: 'reflex', summary: 'stock marketing phrases in Korean UI copy' },
  { id: 'stock-copy-ja', tier: 'reflex', summary: 'stock marketing phrases in Japanese UI copy' },
  { id: 'emoji-icons', tier: 'finish', summary: 'emoji used as icons in headings, buttons and list items' },
  { id: 'center-everything', tier: 'finish', summary: 'centered text on six or more elements of a file' },
  { id: 'pure-black', tier: 'finish', summary: 'pure black (#000) used as a text color' },
];

export const RULE_IDS: readonly string[] = RULES.map((rule) => rule.id);

export function tierOf(id: string): Tier | null {
  return RULES.find((rule) => rule.id === id)?.tier ?? null;
}
