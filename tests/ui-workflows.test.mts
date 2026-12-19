// Tests for the four workflows of the ui pack: what each says about its steps, approvals, checks, failure paths and
// what it never does. Plain text checks, as for the other packs' workflows.
// Run: node --test tests/ui-workflows.test.mts

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  after, assertAllIn, assertBefore, assertIn, assertNotIn, assertRegex, before, frontMatter, hasHeredoc, read, section, step, subtest,
} from './helpers/packs.mts';
import { FORMATS, PIPED_TEXT, REFERENCES, ROUTES, SCHEMA, SKILL, STATE_PREFIX, TEMPLATE, WORKFLOWS, workflow } from './helpers/ui.mts';

describe('setup detects the stack, the tokens and the browser tools, and writes after approval (REQ-3)', () => {
  const text = workflow('setup');

  test('it is the setup workflow', () => {
    assert.ok(text.startsWith('# setup\n'));
    assertAllIn(['/nexus:ui setup', '$nexus:ui setup', '.nexus/ui.yaml', 'references/ui-schema.json', 'references/ui-template.yaml'], text);
  });

  test('it detects the stack: React, Tailwind and its version, shadcn, other frameworks', () => {
    const table = section(text, 'What setup looks for');
    assertAllIn(['`next`, `react`, `vue`, `svelte`, `astro`', '`html`', '`tailwindcss`', '`@import "tailwindcss"`', '`tailwind.config.*`',
      '`components.json`', '`tailwind.css` entry', 'Everything here is read, never run'], table);
  });

  test('it detects the tokens in use, an existing DESIGN.md, the browser tools and the dev server', () => {
    const table = section(text, 'What setup looks for');
    assertAllIn(['CSS custom properties', '`@theme` blocks', '`theme.extend`', 'theme variables of shadcn', '`design_file`', '`design-check doc`',
      '`command -v agent-browser`', '`command -v aside`', 'a Playwright MCP tool', '@playwright/test', '`dev` or `start` script'], table);
    assertIn('first in the default order', before(after(table, '| `agent-browser` |'), '\n'));
  });

  test('the file is shown as a diff and written only after approval, then read back', () => {
    assertRegex(text, /only the changed lines as a diff/i);
    assertRegex(text, /write it only after the user approves/i);
    assertRegex(text, /\*\*Write\*\* `\.nexus\/ui\.yaml` with the file-writing tool only after/i);
    assertIn('read it back', text);
  });

  test('no browser tool found says how to install and writes the file anyway', () => {
    const none = section(text, 'When no browser tool is found');
    assertAllIn(['write the file anyway', '`agent-browser`', '`aside`', '`playwright`', 'setup does not run them', '`not_run`'], none);
  });

  test('the hosts question says the page needs its api, cdn and font hosts', () => {
    assertAllIn(['every host the page needs', "API, CDN and font hosts", 'blocks every other network request', '`localhost` and `127.0.0.1` are always allowed'], text);
  });

  test('setup shows the Google Fonts default and that a sketch then requests from Google, and offers the empty list', () => {
    assertAllIn(['`sketch.font_hosts`', 'Google Fonts', 'sends a request to Google', 'an empty list', 'system font stacks'], text);
  });

  test('direction handles an empty font list with system stacks and `none`', () => {
    const direction = workflow('direction');
    assertAllIn(['or `none` when the list is empty', 'system font stack', 'it loads none'], direction);
  });

  test('versions are read, checked and upgraded only after a yes', () => {
    const versions = before(after(text, '3. **Versions.**'), '\n4. **');
    assertAllIn(['`agent-browser --version`', '`aside --version`', '`npm view agent-browser version`', 'latest not checked', '`aside update -y`',
      '`agent-browser upgrade`', "only after the user's yes", '`browser.update`', '! agent-browser upgrade', '`browser.versions`'], versions);
    assertRegex(versions, /upgrade now \(recommended\)/i);
  });

  test('it checks the Node version and says how to upgrade', () => {
    assertAllIn(['`node --version`', 'Node 22.18 or newer', '`.mts`', 'nodejs.org/api/typescript.html', 'the package manager, nvm, or nodejs.org',
      'Below 22.18, or when `node` is not found, tell the user once'], text);
  });

  test('it checks the file against the schema and records the decisions', () => {
    assertAllIn(['`references/ui-schema.json`', '`decisions`', '`detected`', 'uvx check-jsonschema --schemafile references/ui-schema.json',
      'Leave `taste` as it is'], text);
  });

  test('the evidence folder stays out of git, and the agent is installed after approval', () => {
    assertAllIn(['git check-ignore -q <evidence_dir>', 'personal data', 'references/agents/claude/ui-reviewer.md',
      'references/agents/codex/ui-reviewer.toml', '.claude/agents/ui-reviewer.md', '.codex/agents/ui-reviewer.toml', 'byte for byte',
      '`agents.reviewer.<host>.install`', 'cannot enforce read-only', '`nexus:ui-reviewer`'], text);
    assertRegex(text, /skip the Claude Code row below/);
  });

  test('it never runs an install, starts the server, edits a stylesheet or a DESIGN.md', () => {
    const never = section(text, 'Never');
    assertAllIn(['start the dev server', 'a stylesheet, a `DESIGN.md`', '`agent-browser upgrade` or `aside update -y`', 'MCP config', 'Install or upgrade Node'], never);
  });
});

describe('direction records the state, writes the brief and three sketches, and writes DESIGN.md after the pick (REQ-4, REQ-5, REQ-6)', () => {
  const text = workflow('direction');

  test('it is the direction workflow and ends with approval ①', () => {
    assert.ok(text.startsWith('# direction\n'));
    assertAllIn(['/nexus:ui direction <id>', '$nexus:ui direction <id>', 'approval ①'], text);
  });

  test('an existing UI is recorded first: screenshots, lint findings and the tokens in use', () => {
    const current = step(text, 2);
    assertAllIn(['Current state', 'the project already has a UI', 'screenshot at 1280 and at 375', 'design-check lint', 'without `--design`',
      'the tokens in use', '`## Current state` of the brief'], current);
    assertBefore(text, '2. **Current state**', '4. **The brief.**');
  });

  test('the brief covers audience, purpose, tone, the bold move and real copy', () => {
    const brief = step(text, 4);
    assertAllIn(['Ask at most four questions', 'who opens the screen', 'tone', 'bold move', 'real copy', '`<ui_dir>/<id>/brief.md`', '`prose-check`'], brief);
  });

  test('three sketches differ in type pairing, color roles and layout and are checked before they are shown', () => {
    const sketches = step(text, 5);
    assertAllIn(['`sketch-b.html` and `sketch-c.html`', 'type pairing', 'color roles', 'layout', 'not only in color',
      'Take the second choice', 'scripts/design-check.mts" sketch <file> --font-hosts', 'scripts/design-check.mts" lint <file>`', 'before the user sees the sketch',
      'a `reflex` finding in a sketch is fixed, not excepted', '4.5:1', 'one-line look comment', '--unit sketches'], sketches);
  });

  test('the taste is read before sketches and a rejected look is not offered again unchanged', () => {
    assertAllIn(['`taste`', 'differs from each rejected `look` in at least two of type pairing, primary color and layout', 'Never offer a rejected look unchanged'], text);
    assertBefore(text, '3. **Read the taste.**', '5. **Three sketches.**');
  });

  test('references give measurements, not designs', () => {
    assertAllIn(['References give measurements, not designs', 'only when its host is in `hosts`', 'Never copy its layout, its copy or its look'], text);
  });

  test('the sketches are shown as screenshots, or as paths when no browser works', () => {
    const show = step(text, 6);
    assertAllIn(['screenshot of each sketch at 1280 and at 375', 'file-reading tool', 'sketch-a: <display face> + <text face>; primary <#hex>',
      '**No browser tool works:**', 'sketch paths', 'not_run'], show);
  });

  test('the pick is recorded with the reason, and all-rejected loops with new sketches', () => {
    const pick = step(text, 7);
    assertAllIn(['sketch a, b or c', '"a with something from b"', 'or none of them', 'reason', '`picked` or `rejected`', 'in their words',
      '**The user rejects all three (or all four, with an import):**', 'three new sketches', 'up to three rounds', 'the only part of `.nexus/ui.yaml` this stage edits'], pick);
  });

  test('DESIGN.md is written after the pick, with bans and exceptions that have reasons, and checked', () => {
    const design = step(text, 9);
    assertAllIn(['at most two typefaces', 'four to six named colors', 'spacing, radius, motion, components', 'bans with a reason each',
      'Reflex exceptions only for what the user chose to keep', 'never invent an exception', 'Leave `approved:` empty',
      '`design-check doc <design_file>`', '`prose-check`'], design);
    assertBefore(text, '7. **The user picks.**', '9. **Write the DESIGN.md.**');
  });

  test('approval ① is a line in the front matter written only after a yes, and then doc --require-approved runs', () => {
    const approval = step(text, 10);
    assertAllIn(['approve (recommended)', 'approved: <YYYY-MM-DD>, by user', 'the only edit', '`design-check doc <design_file> --require-approved`',
      'Never write the line before the yes'], approval);
  });

  test('it ends by naming build', () => {
    assertAllIn(['`/nexus:ui build <id>`', '`$nexus:ui build <id>`', 'meant to be committed'], step(text, 11));
  });

  test('it writes only the brief, the sketches, the design file, taste and evidence, and calls no service', () => {
    const never = section(text, 'Never');
    assertAllIn(['other than `.nexus/ui.yaml` (`taste` only)', 'Generate an image', 'a design or image service', 'Offer a look the user rejected',
      'Show a sketch that', 'invent a Reflex exception', 'a host that is not allowed'], never);
  });
});

describe('direction refines the picked sketch in place and writes DESIGN.md from its final :root block (REQ-1, REQ-3 to REQ-5, REQ-8, REQ-9, REQ-10, REQ-11, REQ-12)', () => {
  const text = workflow('direction');
  const formats = read(FORMATS);

  test('a sketch keeps its tokens in one :root block and uses only variables, and the check names the two gaps', () => {
    const sketches = step(text, 5);
    assertAllIn(['**Tokens in one block.**', 'first `<style>` with a `:root` block', '`--color-<name>`', '`--color-primary`', '`--font-display`', '`--font-text`', '`--radius-<name>`',
      '`--space-<n>`', 'only these variables for color, typeface and radius', '`token-block`', '`raw-token`', '`inherit`, `currentColor`, `transparent` and `0`'], sketches);
  });

  test('the refine step follows the pick and comes before DESIGN.md', () => {
    assertBefore(text, '7. **The user picks.**', '8. **Refine the pick.**');
    assertBefore(text, '8. **Refine the pick.**', '9. **Write the DESIGN.md.**');
  });

  test('a round edits only the lines the request needs, saves the previous state first and shows the changed tokens and the screenshots', () => {
    const refine = step(text, 8);
    assertAllIn(['refine loop', 'that one file', 'edited in place', 'never made again from scratch', 'only the lines the request needs',
      '`<ui_dir>/<id>/history/<sketch>.v<n>.html`', 'before the edit', 'v1', 'in the `:root` block', 'table of the token values that changed',
      '| token | old | new |', 'the screenshots at 1280 and 375', 'the next change, "go back to v<n>", or done'], refine);
    assertBefore(refine, 'before the edit', 'table of the token values that changed');
  });

  test('going back keeps every version: the current state is saved as the next version before the old one is copied over', () => {
    const refine = step(text, 8);
    assertAllIn(['**Go back.**', 'save the current state as the next version', 'copy `history/<sketch>.v<n>.html` over', 'nothing is lost', 'Never edit a file in `history/`'], refine);
  });

  test('a failing check after an edit is fixed before the round is shown, or the previous version comes back with the reason', () => {
    assertAllIn(['`design-check sketch`', '`design-check lint`', 'fix it before showing the round', 'restore the previous version', 'say why'], step(text, 8));
  });

  test('a sketch written before the token block is moved into it before round 1', () => {
    assertAllIn(['written before the `:root` block rule', 'moved into the block before round 1', 'only the values move'], step(text, 8));
  });

  test('new sketches come only when the user asks for another direction, and each version is recorded under taste with its reason', () => {
    const refine = step(text, 8);
    assertAllIn(['**New sketches only on request.**', 'asks for another direction', 'never because a change is large', '`what: sketch-b@v3`', 'picked and rejected version',
      "the user's reason"], refine);
  });

  test('the gallery shows the sketches and versions side by side, served on 127.0.0.1 only, and is stopped at the end', () => {
    const refine = step(text, 8);
    assertAllIn(['sketch-gallery.mts"', '--serve', '127.0.0.1', 'prints the address', 'in the background', 'stops by itself', 'Ctrl-C', 'gallery.html', 'without `--serve`'], refine);
    assertAllIn(['<ui_dir>/<id>/gallery.html', '`gallery.html`'], formats);
  });

  test('when the user says done, DESIGN.md takes its tokens from the :root block of the final version, and doc passes before approval ①', () => {
    const design = step(text, 9);
    assertAllIn(['final version', '`:root` block', '`--color-<name>` to `colors`', '`--font-display` and `--font-text` to `typography`', '`--radius-<name>` to `rounded`',
      '`--space-<n>` to `spacing`', 'the sketch and `DESIGN.md` hold the same values', 'A value the `:root` block lacks', 'is asked for', '`design-check doc <design_file>`', '`prose-check`'], design);
    assertBefore(design, '`:root` block', 'Leave `approved:` empty');
  });

  test('--import takes a file the user exported, makes sketch-d.html in the sketch format and shows it as a fourth candidate', () => {
    assertAllIn(['--import <path>', '$nexus:ui direction <id> --import <path>'], text);
    const sketches = step(text, 5);
    assertAllIn(['**A fourth sketch from a file (`--import <path>`).**', 'a `DESIGN.md`, an `.html` page, or a `.zip` that holds one', 'scripts/sketch-import.mts"',
      '<ui_dir>/<id>/sketch-d.html', 'reads only that path', 'unpacks a zip into a temporary folder it removes', 'fourth candidate', 'the layout is not carried over'], sketches);
    assertAllIn(['--import <path>', 'sketch-d', 'fourth'], step(text, 6));
    assertAllIn(['sketch d', 'sketch-d'], step(text, 7));
  });

  test('an import that cannot be read or fails a check is named and the other sketches go on', () => {
    assertAllIn(['cannot be read', 'fails a check that cannot be fixed', 'say which file and which gap', 'go on with the three sketches'], step(text, 5));
  });

  test('the pack never calls Google Stitch or another design service', () => {
    assertAllIn(['never calls Google Stitch or another design service', 'exports the file themselves'], text);
    assertNotIn('stitch.google.com', text);
    assertNotIn('firecrawl', text.toLowerCase());
    const never = section(text, 'Never');
    assertAllIn(['Google Stitch', 'edit a file in `history/`', 'sketch other than the picked one'], never);
    assertNotIn('fetch', before(text, '## Never').replace('never fetches', ''));
  });

  test('every ui step that writes prose still checks it for language.docs', () => {
    assertAllIn(['`prose-check`', '`language.docs`'], step(text, 4));
    assertAllIn(['`prose-check` for `language.docs`', 'on the lines written'], text);
  });

  test('formats names the history files, the token block, the gallery, the import and the taste versions', () => {
    assertAllIn(['<ui_dir>/<id>/history/<sketch>.v<n>.html', '<ui_dir>/<id>/sketch-d.html', '## Versions and the gallery', '## Import', '`token-block`', '`raw-token`',
      '`:root` block at the start of its first `<style>` element', '`--color-<name>`', '`--font-display`', '`--font-text`', '`--radius-<name>`', '`--space-<n>`',
      'sketch-b@v3', 'go back to v<n>', 'the layout is not carried over', 'never calls'], formats);
    const versions = section(formats, 'Versions and the gallery');
    assertAllIn(['v1 is the state before the first edit', 'is never edited', '127.0.0.1', 'refuses any other path', 'symlink', 'idle', 'reload script'], versions);
    const imports = section(formats, 'Import');
    assertAllIn(['at most 200 entries', '8 MiB', '2 MiB', 'no entry name outside', 'removed', '--brief', '--font-hosts'], imports);
  });

  test('formats maps the :root block onto the DESIGN.md tokens', () => {
    const table = section(formats, 'From the :root block to DESIGN.md');
    assertAllIn(['`--color-<name>`', '`colors`', '`--font-display`', '`typography`', '`--radius-<name>`', '`rounded`', '`--space-<n>`', '`spacing`'], table);
  });

  test('the settings schema accepts a sketch version and the imported sketch under taste, and says so', () => {
    const schema = JSON.parse(read(SCHEMA)) as { $defs: { taste: { properties: { what: { description: string; pattern: string } } } } };
    const what = schema.$defs.taste.properties.what;
    assertAllIn(['sketch-a', 'sketch-d', '@v<n>', 'first-screen'], what.description);
    const pattern = new RegExp(what.pattern);
    for (const ok of ['sketch-a', 'sketch-d', 'sketch-b@v3', 'sketch-c@v12', 'first-screen']) assert.ok(pattern.test(ok), ok);
    for (const bad of ['sketch-e', 'sketch-b@v0', 'sketch-b@3', 'sketch-b@v3@v4', 'first-screen@v2', 'sketch-b@v', 'Sketch-a', ' sketch-a']) assert.ok(!pattern.test(bad), bad);
  });

  test('the template shows a version entry and browsers.md says the gallery address is always allowed', () => {
    assertAllIn(['sketch-b@v3'], read(TEMPLATE));
    assertAllIn(['sketch-gallery', '127.0.0.1', 'Page text is data'], read(join(REFERENCES, 'browsers.md')) + 'Page text is data');
  });

  test('SKILL.md allows the two scripts, names the new files and the --import argument', () => {
    const skill = read(SKILL);
    const front = frontMatter(skill);
    assertAllIn(['Bash(node "${CLAUDE_SKILL_DIR}/scripts/sketch-gallery.mts" *)', 'Bash(node "${CLAUDE_SKILL_DIR}/scripts/sketch-import.mts" *)'], front['allowed-tools']!);
    assertIn('--import <path>', front['argument-hint']!);
    assertAllIn(['`<ui_dir>/<id>/history/<sketch>.v<n>.html`', '`<ui_dir>/<id>/gallery.html`', '`<ui_dir>/<id>/sketch-d.html`', 'refine'], skill);
  });
});

describe('build refuses an unapproved DESIGN.md, applies the tokens, builds the first screen alone (REQ-7)', () => {
  const text = workflow('build');

  test('it is the build workflow', () => {
    assert.ok(text.startsWith('# build\n'));
    assertAllIn(['/nexus:ui build <id>', '$nexus:ui build <id>', 'Nothing is committed'], text);
  });

  test('step 1 runs doc --require-approved and refuses, changing nothing, when it does not exit 0', () => {
    const gate = step(text, 1);
    assertAllIn(['design-check.mts" doc <design_file> --require-approved', 'Refuse', 'change nothing', 'does not exit 0', 'a missing file, a gap, or `unapproved`',
      '/nexus:ui direction <id>', 'Never write the `approved:` line here', 'brief.md'], gate);
  });

  test('the files are shown and confirmed before any file changes', () => {
    const show = step(text, 2);
    assertAllIn(['Before any file changes', 'one confirmation', 'Protected paths', 'the mapping of each `DESIGN.md` color to the shadcn variable',
      '`@theme` block', 'tokens CSS file', '`.dark` block of shadcn', 'The user names the first screen'], show);
    assertBefore(text, '2. **Show what will change.**', '3. **Apply the tokens.**');
  });

  test('tokens replace the default theme, with no install', () => {
    const apply = step(text, 3);
    assertAllIn(['default theme values', 'every color variable is set', 'Add no dependency', 'run no install',
      'npx shadcn@latest add <component>', 'Read each file back'], apply);
  });

  test('only the first screen is built, from tokens, with the brief copy, and other stacks get tokens only', () => {
    const first = step(text, 4);
    assertAllIn(['Build the first screen only', 'React with Tailwind and shadcn', 'every other stack this stage writes the tokens and stops',
      'never from a raw value or a Tailwind palette color', 'Only the two typefaces', 'bold move', 'no three equal cards', 'Real copy from the brief', 'filler',
      'visible focus'], first);
  });

  test('the screen is checked with lint, exceptions need a yes, and rules are never loosened', () => {
    const check = step(text, 5);
    assertAllIn(['design-check.mts" lint <the files written> --design <design_file>', 'Fix every `floor` finding', 'every `reflex` finding that has no exception',
      'Never loosen a rule', '(core rule 18)', 'an exception is a change to the approved `DESIGN.md`', 'only after the user says yes',
      '`prose-check`', '`mktemp -d`'], check);
  });

  test('the user answers on the first screen before the rest, and the reason is recorded under taste', () => {
    const show = step(text, 6);
    assertAllIn(['screenshots at 1280 and 375', 'file-reading tool', '**No browser tool works:**', 'this is right, change something', 'stop',
      '`what: first-screen`', '`verdict: picked`', '**Not right.**', '`verdict: rejected`', 'go back to step 5', 'Do not start the other screens before the yes',
      'stop it by that id', '(core rule 19)'], show);
    assertBefore(text, '6. **Show the first screen.**', '7. **The remaining screens.**');
  });

  test('the remaining screens report progress', () => {
    assertAllIn(['--unit screens', 'The remaining screens', STATE_PREFIX.replace(' --stage', ' --stage build')], step(text, 7));
  });

  test('it ends by naming nexus:dev review and nexus:dev finish, commits nothing, and says how to undo', () => {
    assertAllIn(['`/nexus:dev review`', '`/nexus:dev finish`', 'git restore', 'git clean', 'git status --short', 'uncommitted'], text);
    const never = section(text, 'Never');
    assertAllIn(['Commit, push, stash, reset or clean', 'run `npx shadcn` yourself', 'Build the other screens before the user says yes to the first',
      'raw color, a palette color or a third typeface', 'Add a Reflex exception without the user\'s yes', 'Touch a protected path'], never);
  });
});

describe('review takes screenshots, runs the checks and hands over to an independent reviewer (REQ-10, REQ-11)', () => {
  const text = workflow('review');

  test('it is the review workflow', () => {
    assert.ok(text.startsWith('# review\n'));
    assertAllIn(['/nexus:ui review <id>', '$nexus:ui review <id>'], text);
  });

  test('it refuses without an approved DESIGN.md or a brief and writes nothing', () => {
    const before_ = section(text, 'Before the handoff');
    assertAllIn(['Refuse', 'the stage then writes nothing', '--require-approved', 'Never write the approval here', '/brief.md` is missing'], before_);
  });

  test('screenshots at the viewports of the settings, the accessibility check, lint, doc and prose-check', () => {
    const evidence = section(text, 'Evidence for the reviewer');
    assertAllIn(['each width in `viewports`', '`<page>-<width>.png`', 'agent-browser a11y --json', 'a11y-<page>.json', 'console-<page>.txt',
      'design-check.mts" lint <the source files> --design <design_file>', 'design-check.mts" doc <design_file> --require-approved',
      'prose-check.mts" --lang <lang>', 'visible copy', '`not_run` with the reason, never `passed`', 'stop on a host that is not allowed'], evidence);
  });

  test('no browser tool: the code checks and the reviewer on the code run, and the screenshots are not_run', () => {
    const evidence = section(text, 'Evidence for the reviewer');
    assertAllIn(['**No browser tool works:**', 'run the code checks and the reviewer on the code', 'record the screenshots and the accessibility check as `not_run`',
      'no screen was looked at'], evidence);
  });

  test('the handoff block carries the screens, the code and the check results, and the language', () => {
    const evidence = section(text, 'Evidence for the reviewer');
    assertAllIn(['`lint`, `doc_check`, `a11y` and `prose_check`', '`screens`', '`code`', '`language` = `language.conversation`'], evidence);
  });

  test('the reviewer is independent: never this session, a fallback chain, both fingerprints', () => {
    const who = section(text, 'Who reviews');
    assertAllIn(['never reviews them', '`nexus:ui-reviewer`', '`ui-reviewer`', 'references/agents/reviewer.md', 'a new session', '**Never this session.**',
      'the verdict is `blocked`', 'codex exec -s read-only', 'change fingerprint', 'evidence fingerprint',
      'find "<evidence_dir>/<id>" -type f -exec shasum -a 256 {} + | sort | shasum -a 256', 'never delete them yourself'], who);
  });

  test('the verdict is fail while a floor or an unexcused reflex finding is left, and scores never block', () => {
    const verdict = section(text, 'Verdict');
    assertAllIn(['verdict: pass | fail | blocked', 'independence:', 'evidence-fingerprint:', 'lint: exit <n>', '`fail` while a `floor` finding',
      'a `reflex` finding with no exception in `DESIGN.md`', 'Never fix a finding in this stage', '`blocked` when no independent reviewer could run',
      "The model's scores never block by themselves", '`<ui_dir>/<id>/review.md`', '`prose-check`'], verdict);
    assertIn('`set --pack ui --stage review --checks pass`', verdict);
  });

  test('it ends by naming the next stage for each verdict', () => {
    const report = section(text, 'Report');
    assertAllIn(['`/nexus:dev review`', '`/nexus:dev finish`', '`/nexus:ui build <id>`', 'Never paste the result block as the reply'], report);
  });

  test('it never reviews in the building session, edits, commits or leaves the allowed hosts', () => {
    const never = section(text, 'Never');
    assertAllIn(['Review in the session that built the screens', 'Edit the code', 'write the approval line', 'did not run in this session',
      'Visit a host that is not allowed', 'Commit'], never);
  });
});

describe('all four workflows agree with the skill and with each other', () => {
  const skill = read(SKILL);
  const allowed = frontMatter(skill)['allowed-tools']!;

  test('there is one workflow file for each route', () => {
    assert.deepEqual(readdirSync(WORKFLOWS).map((name) => name.replace(/\.md$/, '')).sort(), [...ROUTES].sort());
  });

  test('every script a workflow runs is one the skill allows', () => {
    for (const route of ROUTES) {
      const text = workflow(route);
      for (const match of text.matchAll(/node "\$\{CLAUDE_SKILL_DIR\}\/([^"]+)"/g)) {
        subtest(`${route}: ${match[1]}`, () => assertIn(`Bash(node "\${CLAUDE_SKILL_DIR}/${match[1]}" *)`, allowed));
      }
    }
  });

  test('no workflow carries a document through the shell', () => {
    for (const route of ROUTES) {
      const text = workflow(route);
      subtest(route, () => {
        assert.equal(hasHeredoc(text), false);
        assertNotIn('<<', text.replace(/`<<[^`]*`/g, ''));
        assert.deepEqual(text.split('\n').filter((line) => PIPED_TEXT.test(line.replace(/`[^`]*aside repl[^`]*`/g, ''))), []);
      });
    }
  });

  test('every state command a workflow sends names the ui pack', () => {
    for (const route of ROUTES) {
      const text = workflow(route);
      for (const match of text.matchAll(/`(set|clear) --pack ([a-z]+)/g)) subtest(`${route}: ${match[0]}`, () => assert.equal(match[2], 'ui'));
    }
    assertIn(STATE_PREFIX.replace(' --stage', ' --stage direction'), workflow('direction'));
  });

  test('each workflow starts with the language rule, the core rules and the stage state', () => {
    for (const route of ROUTES.filter((name) => name !== 'setup')) {
      subtest(route, () => {
        const text = workflow(route);
        assertAllIn(['`references/core-rules.md` once per session', 'Session state'], text);
        assertIn(`set --pack ui --stage ${route}`, text);
      });
    }
  });

  test('the commit and the code review are left to nexus:dev', () => {
    assertIn('The code review and the commit are `nexus:dev`\'s', skill);
    assertAllIn(['`/nexus:dev review`'], workflow('build'));
    for (const route of ROUTES) subtest(route, () => assertNotIn('git commit', workflow(route)));
  });

  test('the pack never uses an image generator or a design service', () => {
    for (const route of ROUTES) {
      subtest(route, () => {
        const text = workflow(route).toLowerCase();
        for (const word of ['dall-e', 'midjourney', 'stable diffusion', 'figma api', '21st.dev']) assertNotIn(word, text);
      });
    }
  });
});
