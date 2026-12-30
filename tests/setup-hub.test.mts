// Tests for the setup hub: the pack part of skills/nexus/workflows/setup.md, its place in status.md and in the core SKILL.md,
// the line each pack's setup Report holds, and the setup notice of the seven pack skills.
// SPEC-20261230-setup-hub, AC-3 (REQ-4 to REQ-7), AC-4 (REQ-8 to REQ-12) and AC-6 (REQ-16).
//
// The wording is checked as text. Each rule has copies of the text that drop it or turn it round, and each copy must fail
// the same assertion. setup-check.mts itself is tested in setup-check.test.mts.
// Run: scripts/run-tests --only setup-hub

import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  assertAllIn, assertBefore, assertIn, assertNotIn, assertRegex, frontMatter, read, repoPath, section, step, subtest,
} from './helpers/packs.mts';

const CORE = repoPath('skills', 'nexus');
const setup = (): string => read(join(CORE, 'workflows', 'setup.md'));
const status = (): string => read(join(CORE, 'workflows', 'status.md'));
const coreSkill = (): string => read(join(CORE, 'SKILL.md'));
const SCRIPT = read(join(CORE, 'scripts', 'setup-check.mts'));

/** The packs of the core catalog other than core, in its order. */
const PACKS = [...read(join(CORE, 'references', 'packs.md')).matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((match) => match[1]!).filter((id) => id !== 'core');

type Property = { enum?: string[]; default?: unknown; properties?: Record<string, Property>; $defs?: Record<string, Property> };
const schema = (pack: string, name = pack): Property => JSON.parse(read(repoPath('skills', `nexus-${pack}`, 'references', `${name}-schema.json`))) as Property;
/** The property at a dotted path of a schema; the test fails when the schema has no such key. */
const property = (of: Property, path: string): Property =>
  path.split('.').reduce((found, key) => {
    const next = found.properties?.[key];
    assert.ok(next, `the schema has no key ${path}`);
    return next;
  }, of);
const code = (values: readonly string[]): string => values.map((value) => `\`${value}\``).join(' or ');
/** The values of an enum other than its default and the named stricter ones. */
const wider = (of: Property, path: string, ...stricter: string[]): string[] => {
  const found = property(of, path);
  return found.enum!.filter((value) => value !== found.default && !stricter.includes(value));
};

/** The known values that must each be named when present (G2). */
const WIDENING = [
  `\`run.approvals: ${wider(schema('task', 'task-local'), 'run.approvals').join()}\``,
  `a \`run.permission_mode\` more open than \`default\` (${code(wider(schema('task'), 'run.permission_mode', 'plan'))})`,
  'a `run.command` other than `auto`',
  `\`run.watch\` set to ${code(wider(schema('task', 'task-local'), 'run.watch'))}`,
  '`review.other_host: true`',
  '`git.commit` or `git.push` set to `auto`',
  '`approvals.plan` set to `auto`',
  '`research.firecrawl: true` or `search.generalize: false`',
  `an \`engine\` other than \`${String(property(schema('image'), 'engine').default)}\``,
  '`agy.terms_acknowledged: true` (this one still needs its own explicit yes, step 3)',
  "a host other than `localhost` and `127.0.0.1` in the `qa` pack's `targets.*.hosts` or the `ui` pack's `hosts`",
  'an `evidence_dir` or `task_dir` that git does not ignore',
  "any value a pack's setup moves from a committed file into a personal file",
];

/** What `unreadable` means, in the same words wherever the table is explained (G3). */
const UNREADABLE = /`unreadable` means that the narrow reader of `setup-check\.mts` could not read the file \(for example one with an anchor or an alias\): the file may still be valid YAML and the pack may still work, and `\/nexus:<pack> setup` \(`\/nexus setup` for `core`\) reads the file itself and shows what it finds\./;
const UNREADABLE_COPIES: [string, string][] = [
  ['may still be valid YAML', 'is not valid YAML'], ['the pack may still work', 'the pack is broken'],
  ['reads the file itself and shows what it finds', 'cannot help'], ['could not read the file', 'found the file broken'],
];

const packs = (text: string): string => section(text, 'Packs');
/** Numbered step `number` of the Packs section of the core setup workflow. */
const hub = (text: string, number: number): string => step(packs(text), number);

/** A rule of a text: `holds` finds it, and each copy with `from` turned into `to` must fail `holds`. */
type Safeguard = { rule: string; holds: (text: string) => void; copies: [from: string, to: string][] };

function guard(load: () => string, safeguards: readonly Safeguard[]): void {
  for (const { rule, holds, copies } of safeguards) {
    test(rule, () => {
      holds(load());
      for (const [from, to] of copies) {
        subtest(`${from} -> ${to}`, () => {
          assertIn(from, load());
          assert.throws(() => holds(load().replaceAll(from, to)), assert.AssertionError);
        });
      }
    });
  }
}

test('the catalog names the seven packs these tests walk', () => {
  assert.equal(PACKS.length, 7, PACKS.join(' '));
});

describe('the pack part of /nexus setup: the table and the one question (AC-3; REQ-4, REQ-5, REQ-7)', () => {
  test('it comes after the shared file is written and the optional steps, and before the report', () => {
    const steps = section(setup(), 'Steps');
    const marks = ['7. **Write**', '8. **Output style', '9. **Status line', '10. **Commit attribution', '11. **Packs.**', '12. **Report.**'];
    for (let i = 1; i < marks.length; i += 1) assertBefore(steps, marks[i - 1]!, marks[i]!);
    assertIn('**Packs** below', step(steps, 11));
  });

  test('every state the script prints is one the table names', () => {
    const header = SCRIPT.slice(0, SCRIPT.indexOf('import '));
    const states = [...header.matchAll(/^\/\/ {3}(\S+)(?: <[^>]*>\S*)? {2,}\S/gm)].map((match) => match[1]!);
    assert.deepEqual(states, ['-', 'missing', 'saved', 'new-keys', 'unreadable']);
    for (const state of states) subtest(state, () => assertIn(`\`${state}\``, hub(setup(), 1)));
  });

  guard(setup, [
    { rule: 'the status table is shown, with the columns of REQ-4',
      holds: (text) => assertRegex(hub(text, 1), /Run `<setup-check>` and show one table: pack, installed, need, settings state, and what was detected when known\./),
      copies: [['Run `<setup-check>` and show one table', 'Run `<setup-check>` and keep the result'], ['need, settings state, and what', 'and what']] },
    { rule: 'detection for the table runs nothing',
      holds: (text) => assertRegex(hub(text, 1), /leave it empty otherwise and run nothing to fill it\./),
      copies: [['run nothing to fill it', 'detect to fill it']] },
    { rule: 'new-keys is advice: the pack works without the keys and skipping is fine',
      holds: (text) => assertRegex(hub(text, 1), /For `new-keys`, say in the table's note that the pack works without those keys \(its defaults apply\) and that some keys are names the user chooses, so skipping is fine\./),
      copies: [['works without those keys', 'needs those keys'], ['so skipping is fine', 'so add them now']] },
    { rule: 'a pack installed in another place than this skill is still counted',
      holds: (text) => assertRegex(hub(text, 1), /a pack it shows as `no` may be installed elsewhere: check as `workflows\/status\.md` step 1b does, count a pack found there as installed/),
      copies: [['count a pack found there as installed', 'leave a pack found there out']] },
    { rule: 'one question about the installed packs, with the missing required or recommended ones as the recommended answer',
      holds: (text) => {
        const pick = hub(text, 2);
        assertRegex(pick, /Otherwise ask one question, laid out as `references\/output-style\.md` → Questions says: which installed packs to set up now\./);
        assertRegex(pick, /- the installed packs that are `missing` and `required` or `recommended`, named in the description \(recommended\);/);
        assertRegex(pick, /- all installed packs that are `missing` or `new-keys`;/);
        assertRegex(pick, /- none for now\./);
        assertIn('type pack names as free text', pick);
      },
      copies: [['Otherwise ask one question', 'Otherwise ask one question for each pack'],
        ['that are `missing` and `required` or `recommended`, named', 'that are `missing`, named'],
        ['named in the description (recommended);', 'named in the description;'],
        ['- none for now.', '- every pack of the catalog.'], ['type pack names as free text', 'pick pack names from the list']] },
    { rule: 'at most four options: never one per pack',
      holds: (text) => assertRegex(hub(text, 2), /takes at most four options, so never offer one option per pack\./),
      copies: [['never offer one option per pack', 'offer one option per pack']] },
    { rule: 'with no pack picked, the pack steps are skipped',
      holds: (text) => assertRegex(hub(text, 2), /With no pack picked, skip steps 3 to 6\./),
      copies: [['With no pack picked, skip steps 3 to 6.', 'With no pack picked, go on.'], ['With no pack picked, skip steps 3 to 6.', '']] },
    { rule: 'a pack is never preselected only for new-keys',
      holds: (text) => assertRegex(hub(text, 2), /Never preselect a pack only for `new-keys`\./),
      copies: [['Never preselect a pack only for `new-keys`.', 'Preselect a pack for `new-keys`.'], ['Never preselect a pack only for `new-keys`.', '']] },
    { rule: 'REQ-5: nothing missing or new-keys means every pack is set up and nothing is asked about packs',
      holds: (text) => assertRegex(hub(text, 2), /when no installed pack but `core` is `missing` or `new-keys`: say that every pack is set up, name any `unreadable` file with its reason, and ask nothing about packs\./),
      copies: [['and ask nothing about packs', 'and ask which pack to redo'], ['say that every pack is set up', 'show the question'],
        ['when no installed pack but `core` is `missing` or `new-keys`', 'when a pack is `saved`']] },
    { rule: 'names after the command pick the packs without the question, and core means the shared settings only',
      holds: (text) => assertRegex(hub(text, 2), /Names after the command \(`\/nexus setup dev qa`\) pick the packs; ask no question\. `core` as a name means the shared settings only\./),
      copies: [['pick the packs; ask no question', 'preselect the packs; ask the question'], ['means the shared settings only', 'means every pack']] },
    { rule: 'REQ-7: an unknown or not installed name is named, skipped, and the others go on',
      holds: (text) => assertRegex(hub(text, 2), /A name that is unknown or not installed: name it, skip it and go on with the others\./),
      copies: [['name it, skip it and go on with the others', 'name it and stop'], ['A name that is unknown or not installed: name it, skip it and go on with the others.', '']] },
  ]);
});

test('the keys of the values to point out are keys of the pack schemas', () => {
  for (const [pack, path] of [['dev', 'review.other_host'], ['dev', 'git.commit'], ['dev', 'git.push'], ['dev', 'approvals.plan'],
    ['idea', 'research.firecrawl'], ['idea', 'search.generalize'], ['task', 'task_dir'], ['qa', 'evidence_dir'], ['ui', 'evidence_dir'], ['ui', 'hosts'], ['qa', 'targets']] as const) {
    subtest(`${pack} ${path}`, () => void property(schema(pack), path));
  }
  subtest('task-local run.command', () => void property(schema('task', 'task-local'), 'run.command'));
  subtest('image-local agy.terms_acknowledged', () => void property(schema('image', 'image-local'), 'agy.terms_acknowledged'));
  subtest('qa target hosts', () => void property(schema('qa').$defs!['target']!, 'hosts'));
});

describe('the picked packs are prepared without a write (AC-3; REQ-6)', () => {
  guard(setup, [
    { rule: "each pack's own setup.md, in catalog order, and only the picked ones",
      holds: (text) => {
        const prepare = hub(text, 3);
        assertRegex(prepare, /each picked pack, in the order of the catalog \(`references\/packs\.md`\)\./);
        assertRegex(prepare, /read its `workflows\/setup\.md` in the folder where step 1 found that pack \(the `nexus-<pack>` folder next to this one, or the project or global skill folder\), and do not load the others\./);
        assertIn("`${CLAUDE_SKILL_DIR}` are those of the pack's own skill folder", prepare);
      },
      copies: [['in the order of the catalog', 'in the order of the answer'], ['and do not load the others', 'and load every pack first'],
        ['in the folder where step 1 found that pack', 'in the folder next to this one'], [', or the project or global skill folder', ''],
        ["are those of the pack's own skill folder", 'are those of this skill folder']] },
    { rule: 'it follows that setup for reading, detection, questions, building and checking, and writes nothing yet',
      holds: (text) => assertRegex(hub(text, 3), /Follow it for reading the current file, detection, questions, building and checking its files, and write none of the pack's settings files yet: its preview and its write wait for step 4\./),
      copies: [["write none of the pack's settings files yet", "write the pack's settings file"], ['questions, building and checking its files', 'questions']] },
    { rule: "the pack's own limits on questions stay",
      holds: (text) => assertRegex(hub(text, 3), /The pack's own limits on questions stay\./),
      copies: [['limits on questions stay', 'limits on questions do not apply']] },
    { rule: 'the hub never invents a setting',
      holds: (text) => assertRegex(hub(text, 3), /Never invent a setting: what a pack's file holds comes from that pack's `workflows\/setup\.md`, template and schema\./),
      copies: [['Never invent a setting', 'Fill a gap with a likely setting'], ['template and schema', 'and your judgment']] },
    { rule: 'REQ-12: the agy acknowledgement is its own explicit yes, never given by the one approval',
      holds: (text) => assertRegex(hub(text, 3), /The `agy` terms acknowledgement of the `image` pack is asked as its own explicit yes, as the image setup has it; the approval of step 4 never gives it\./),
      copies: [['is asked as its own explicit yes', 'is part of the preview'], ['the approval of step 4 never gives it', 'the approval of step 4 gives it'],
        ['the approval of step 4 never gives it', '']] },
  ]);
});

describe('one preview, one approval, then the writes (AC-4; REQ-8 to REQ-11)', () => {
  test('the preview comes before the write, and the later steps after it', () => {
    const text = packs(setup());
    const marks = ['3. **Prepare**', '4. **Preview and approve once.**', '5. **Write.**', '6. **The rest of each setup.**'];
    for (let i = 1; i < marks.length; i += 1) assertBefore(text, marks[i - 1]!, marks[i]!);
  });

  guard(setup, [
    { rule: 'REQ-8: one preview of every file, new in full and existing as changed lines, and one approval',
      holds: (text) => {
        const preview = hub(text, 4);
        assertRegex(preview, /show all of them in one preview: a new file in full, an existing file as its changed lines \(a diff\)\./);
        assertRegex(preview, /Then ask one approval: write these files \(recommended\), change an answer, or stop\./);
      },
      copies: [['in one preview', 'in one preview for each pack'], ['a new file in full', 'a new file by name'], ['its changed lines (a diff)', 'its name'],
        ['Then ask one approval', 'Then ask an approval for each pack']] },
    { rule: 'a personal file is shown too and named as personal',
      holds: (text) => assertRegex(hub(text, 4), /A personal file such as `\.nexus\/\.local\/task\.yaml` is shown too and named as personal/),
      copies: [['is shown too and named as personal', 'is not shown']] },
    { rule: 'REQ-9: without the approval no pack settings file is written, and a change gets a new preview',
      holds: (text) => {
        const preview = hub(text, 4);
        assertRegex(preview, /Without the approval, write no pack settings file\./);
        assertRegex(preview, /After a change, rebuild that pack's files, check them again and show the whole preview again\./);
      },
      copies: [['Without the approval, write no pack settings file.', 'Without the approval, write the files that did not change.'],
        ['Without the approval, write no pack settings file.', ''], ['show the whole preview again', 'write them']] },
    { rule: 'REQ-10: each file is written with the file-writing tool and read back, under the conditions of the pack',
      holds: (text) => assertRegex(hub(text, 5), /After the approval, write each file with the file-writing tool and read it back, in the same catalog order and under the conditions of that pack's write step/),
      copies: [['and read it back', 'and go on'], ['After the approval, write', 'Write'], ["under the conditions of that pack's write step", 'whatever that pack says']] },
    { rule: 'REQ-11: a failed write or read-back stops with what was and was not written, and nothing is retried silently',
      holds: (text) => assertRegex(hub(text, 5), /When a write or a read-back fails, stop: report which files were written and which were not, run no later step, and never retry silently\./),
      copies: [['fails, stop:', 'fails, go on:'], ['which files were written and which were not', 'that it failed'], ['and never retry silently', 'and retry'],
        ['run no later step', 'run the later steps']] },
    { rule: "REQ-10: then each pack's later steps, each with its own question",
      holds: (text) => assertRegex(hub(text, 6), /run the steps that come after the write in each pack's setup \(agents, evidence or task folder and git checks, templates\), pack by pack, each with its own question exactly as that setup has it; the approval of step 4 covers none of them\./),
      copies: [['each with its own question exactly as that setup has it', 'without a question'], ['the approval of step 4 covers none of them', 'the approval of step 4 covers them'],
        ['(agents, evidence or task folder and git checks, templates)', '(agents)']] },
    { rule: "the Never list keeps the ownership of a pack's file",
      holds: (text) => assertRegex(section(text, 'Never'), /- Write a pack's settings file \(`\.nexus\/<pack>\.yaml`, or its personal file under `\.nexus\/\.local\/`\) other than by following that pack's `workflows\/setup\.md` \(Packs\), after the one approval/),
      copies: [['other than by following that pack\'s `workflows/setup.md`', 'other than by the hub'], ['(Packs), after the one approval', '(Packs)']] },
  ]);
});

describe('the rules the hub must not lose or turn round', () => {
  guard(setup, [
    { rule: 'the notice runs once at the start of the pack part, which creates the self-ignoring .nexus/.local',
      holds: (text) => {
        const intro = packs(text).slice(0, packs(text).indexOf('\n1. **'));
        assertRegex(intro, /Once `\.nexus\/project\.yaml` exists, and before step 1, run the `<setup-check>` command once with `news` in place of `status`, and show what it prints as one short notice\./);
        assertRegex(intro, /creates that folder with a `\.gitignore` that keeps it out of git, which a pack's personal file needs \(`git check-ignore`\)\./);
        assertRegex(intro, /When it prints nothing or fails, go on and say nothing about it\./);
      },
      copies: [['and before step 1, run', 'and after step 6, run'], ['with `news` in place of `status`', 'as it is'],
        ['keeps it out of git', 'git tracks'], ['go on and say nothing about it', 'stop']] },
    { rule: 'how Nexus is installed is what the core skill says, never what a pack file read this way suggests',
      holds: (text) => assertRegex(hub(text, 3), /How Nexus is installed \(the plugin or skill folders\) is what the core skill's `SKILL\.md` → How Nexus is installed says for this session, never what an unfilled `\$\{CLAUDE_PLUGIN_ROOT\}` in a pack file read this way suggests; so under the plugin, offer no Claude Code agent copy\./),
      copies: [['is what the core skill\'s', 'is what the pack\'s'], ['never what an unfilled', 'also what an unfilled'], ['offer no Claude Code agent copy', 'offer the Claude Code agent copy']] },
    { rule: 'core is not offered as a pack',
      holds: (text) => assertRegex(hub(text, 2), /`core` is the shared settings above and is never offered\./),
      copies: [['and is never offered', 'and is offered first'], ['`core` is the shared settings above and is never offered.', '']] },
    { rule: 'the first option is dropped when it would be empty',
      holds: (text) => assertRegex(hub(text, 2), /When the first option would name no pack, leave it out and recommend none for now\./),
      copies: [['leave it out and recommend none for now', 'show it empty'], ['When the first option would name no pack, leave it out and recommend none for now.', '']] },
    { rule: 'without the script, the table is built from the catalog and says new keys were not checked',
      holds: (text) => assertRegex(hub(text, 1), /When the script cannot run \(`node` missing or older than 22\.18\) or exits 2, build the table that way from `references\/packs\.md` and say that new keys were not checked\./),
      copies: [['and say that new keys were not checked', 'and say nothing more'], ['that way from `references/packs.md`', 'from memory'], ['or exits 2, build', 'build']] },
    { rule: 'a value the user edited by hand is never changed silently',
      holds: (text) => assertRegex(hub(text, 4), /A value the user edited by hand is never replaced silently: show the conflict and ask which to keep\./),
      copies: [['A value the user edited by hand is never replaced silently', 'A value the user edited by hand is replaced'],
        ['show the conflict and ask which to keep', 'take the new value']] },
    { rule: 'every value that widens what runs, sends data elsewhere or opens something is listed above the question: the rule, then the known values',
      holds: (text) => {
        const preview = hub(text, 4);
        assertRegex(preview, /Above that question, list on one line each every value in the preview that widens what runs without asking, sends data to another service, or opens something on the user's screen\. Name each of these when it is present:\n/);
        assertAllIn(WIDENING, preview);
        assertRegex(preview, /These are examples: name a value of the same kind that is not among them too\./);
        assertRegex(preview, /Say that there is none, in one line, only after reading every previewed file for such values\./);
        assertBefore(preview, 'Above that question', 'Then ask one approval');
        assertBefore(preview, 'only after reading every previewed file', 'Then ask one approval');
      },
      copies: [...WIDENING.map((value): [string, string] => [value, '']),
        ['sends data to another service, ', ''], [", or opens something on the user's screen", ''],
        ['more open than `default`', 'other than `default`'], ['(`acceptEdits` or `auto`)', '(`acceptEdits`)'], ['`summary` or `panes`', '`panes`'],
        ['name a value of the same kind that is not among them too', 'name no other value'],
        ['only after reading every previewed file for such values', 'when no listed value is present'],
        ['Above that question, list', 'On request, list']] },
    { rule: 'unreadable is explained under the table as the reader\'s limit, not as a broken file',
      holds: (text) => assertRegex(hub(text, 1), UNREADABLE),
      copies: UNREADABLE_COPIES },
    { rule: 'a file a condition holds back is reported as not written',
      holds: (text) => assertRegex(hub(text, 5), /A file that such a condition holds back is reported as not written, with the reason\./),
      copies: [['is reported as not written, with the reason', 'is left out of the report'], ['is reported as not written', 'is written anyway']] },
    { rule: 'the Report holds one table of the files written and not written',
      holds: (text) => assertRegex(step(section(text, 'Steps'), 12), /- when packs were set up: one table of the files written and not written, and for each pack the notes of its setup's Report step;/),
      copies: [['files written and not written', 'files written'], ["and for each pack the notes of its setup's Report step", '']] },
    { rule: 'only a missing project.yaml or recommended pack leads back to /nexus setup; a required pack gets a note, an optional one works with its defaults',
      holds: (text) => {
        const report = step(section(text, 'Steps'), 12);
        assertRegex(report, /`\/nexus setup` only while `\.nexus\/project\.yaml` is missing or an installed `recommended` pack is `missing`, otherwise the pack skill that fits\./);
        assertRegex(report, /List each installed `required` pack other than `core` that is `missing` with the note that it needs its setup before its first use \(`\/nexus setup <pack>`\); that alone is no reason to recommend `\/nexus setup`\./);
        assertRegex(report, /List each `optional` pack without settings as working with its defaults\./);
      },
      copies: [['or an installed `recommended` pack is `missing`', 'or an installed `required` or `recommended` pack is `missing`'],
        ['`.nexus/project.yaml` is missing or ', ''], ['needs its setup before its first use', 'is set up'],
        ['that alone is no reason to recommend', 'that is a reason to recommend'], ['as working with its defaults', 'as still to set up']] },
    { rule: 'the first Never item allows what a picked pack\'s setup writes, and the notice record',
      holds: (text) => {
        const first = section(text, 'Never').split('\n').find((line) => line.startsWith('- '))!;
        assertRegex(first, /and what the `workflows\/setup\.md` of a picked pack writes, as that file says \(\*\*Packs\*\*\)\./);
        assertRegex(first, /what `setup-check\.mts news` records \(\*\*Packs\*\*: `\.nexus\/\.local\/seen\.json` and that folder's `\.gitignore`\)/);
      },
      copies: [['of a picked pack writes, as that file says', 'of any pack writes'], ["and that folder's `.gitignore`", 'and any other file']] },
    { rule: 'no sentence tells to write a pack file before the approval',
      holds: (text) => {
        assert.doesNotMatch(section(text, 'Never'), /\b(?:before|without)\b[^.;\n]*\bapprov/i);
        const early = text.split(/(?<=[.;:])\s+|\n/).filter((sentence) => /\b(?:before|without)\b[^.;]*\bapprov/i.test(sentence));
        for (const sentence of early) assert.match(sentence, /\b(?:no|none|nothing|never|not)\b/i);
      },
      copies: [["that pack's setup owns what the file holds.", "that pack's setup owns what the file holds. A new file may be written before the approval."],
        ['Without the approval, write no pack settings file.', 'Without the approval, write the pack settings file.'],
        ['## Packs\n\n', '## Packs\n\nWrite each new pack file before the approval.\n\n']] },
  ]);

  guard(status, [
    { rule: 'the table of status shows the setup need',
      holds: (text) => assertRegex(step(text, 4), /pack, installed \([^)]*\), setup need \(`required`, `recommended` or `optional`\), settings /),
      copies: [['setup need (`required`, `recommended` or `optional`), ', '']] },
    { rule: 'when the script cannot run or exits 2, the files are checked and new keys are reported as not checked',
      holds: (text) => assertRegex(text, /When the script or `node` is missing, or it exits 2, check the files in `\.nexus\/` the same way and report that new keys were not checked\./),
      copies: [['or it exits 2, check', 'check'], ['and report that new keys were not checked', 'and report nothing']] },
    { rule: 'unreadable is explained under the table as the reader\'s limit, not as a broken file',
      holds: (text) => assertRegex(step(text, 4), UNREADABLE),
      copies: UNREADABLE_COPIES },
    { rule: 'a required pack without settings gets a note in the table and is no next step by itself',
      holds: (text) => {
        assertRegex(step(text, 4), /An installed `required` pack other than `core` that is `missing` gets the note that it needs its setup before its first use \(`\/nexus setup <pack>`\)\./);
        assertRegex(step(text, 5), /An installed `required` pack other than `core` without its settings file is no reason for `\/nexus setup` by itself: the table's note says that it needs its setup before its first use\./);
      },
      copies: [['gets the note that it needs its setup before its first use', 'gets no note'], ['is no reason for `/nexus setup` by itself', 'is a reason for `/nexus setup`']] },
    { rule: 'F10: an optional pack without settings is no next step',
      holds: (text) => assertRegex(step(text, 5), /An `optional` pack without its settings file is never a next step: list it as working with its defaults\./),
      copies: [['is never a next step', 'is a next step'], ['list it as working with its defaults', 'recommend its setup']] },
  ]);
});

describe('status and the core skill (REQ-4)', () => {
  const COMMAND = 'node "${CLAUDE_SKILL_DIR}/scripts/setup-check.mts" status "${CLAUDE_PROJECT_DIR}"';

  guard(status, [
    { rule: 'step 1b takes installed, need and settings state from the script',
      holds: (text) => assertRegex(step(text, 4), /pack, installed \([^)]*\), setup need [^)]*\), settings \(the state from step 1b/),
      copies: [['the state from step 1b', 'your own reading']] },
    { rule: 'the script is run, and what it cannot tell is still checked',
      holds: (text) => {
        const at = text.indexOf('1b. **Packs.**');
        const bullet = text.slice(at, text.indexOf('\n1c. ', at));
        assertAllIn(['`<setup-check>`', 'only at the folders next to this skill', 'plugin install', 'globally', '`older Nexus`', 'report that new keys were not checked'], bullet);
      },
      copies: [['Run `<setup-check>`', 'Check'], ['only at the folders next to this skill', 'at every folder']] },
    { rule: 'the next step is the hub for a missing project.yaml or recommended pack, and the pack command redoes one pack',
      holds: (text) => {
        assertRegex(step(text, 5), /- no `\.nexus\/project\.yaml`: `\/nexus setup`;/);
        assertRegex(step(text, 5), /- an installed `recommended` pack without its settings file: `\/nexus setup` \([^)]*\); `\/<entry skill> setup` redoes one pack;/);
      },
      copies: [['- an installed `recommended` pack without', '- an installed `required` or `recommended` pack without'],
        ['- no `.nexus/project.yaml`: `/nexus setup`;', ''],
        ['settings file: `/nexus setup`', 'settings file: `/<entry skill> setup`'], ['redoes one pack', 'is gone']] },
  ]);

  test('the argument hint, the route and allowed-tools', () => {
    const front = frontMatter(coreSkill());
    assert.equal(front['argument-hint'], '[setup [<pack>...]|status|report]');
    assertIn('Bash(node "${CLAUDE_SKILL_DIR}/scripts/setup-check.mts" *)', front['allowed-tools']!);
    assert.ok(statSync(join(CORE, 'scripts', 'setup-check.mts')).isFile());
    const row = section(coreSkill(), 'Routes').split('\n').find((line) => line.startsWith('| `setup` |'))!;
    assertAllIn(['setup dev qa', 'one preview and one approval', '`workflows/setup.md`'], row);
    assertIn('`workflows/setup.md` of each picked pack', section(coreSkill(), 'Routes'));
  });

  guard(coreSkill, [
    { rule: '<setup-check> is defined with the filled project folder, and a workflow never writes the variable',
      holds: (text) => {
        const found = section(text, 'Setup check');
        assertIn(`\`<setup-check>\` means \`${COMMAND}\``, found);
        assertIn('a workflow never writes the variable itself', found);
      },
      copies: [['status "${CLAUDE_PROJECT_DIR}"', 'news "${CLAUDE_PROJECT_DIR}"'], ['a workflow never writes the variable itself', 'a workflow writes it']] },
    { rule: "the shared settings section says how /nexus setup writes a pack's file",
      holds: (text) => assertRegex(section(text, 'Shared settings'), /`\/nexus setup` writes a pack's file only by following that pack's setup workflow, after one approval\./),
      copies: [["only by following that pack's setup workflow", 'on its own']] },
  ]);

  test('no core workflow writes ${CLAUDE_PROJECT_DIR} in a setup-check command', () => {
    for (const text of [setup(), status()]) assertNotIn('setup-check.mts" status "${CLAUDE_PROJECT_DIR}"', text);
  });
});

describe("each pack's setup says that the hub sets up several packs, in its Report step (REQ-6)", () => {
  for (const pack of PACKS) {
    test(pack, () => {
      const text = read(repoPath('skills', `nexus-${pack}`, 'workflows', 'setup.md'));
      const holds = (copy: string): void => {
        const steps = section(copy, 'Steps');
        const report = steps.slice(steps.indexOf('**Report.**'));
        assertRegex(report, /\n\s*- `\/nexus setup` sets up several packs in one go;\n/);
      };
      assert.ok(section(text, 'Steps').includes('**Report.**'), 'no Report step');
      holds(text);
      assert.throws(() => holds(text.replace('sets up several packs in one go', 'is for the shared settings')), assert.AssertionError);
    });
  }
});

describe('the setup notice of the pack skills (AC-6; REQ-16)', () => {
  const NEWS = 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/setup-check.mts" news "${CLAUDE_PROJECT_DIR}"';
  const ALLOWED = 'Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/setup-check.mts" news *)';
  const notice = (text: string): string => {
    const found = section(text, 'Session state').split('\n').filter((line) => line.startsWith('**Setup notice.**'));
    assert.equal(found.length, 1, `the Session state section has ${found.length} setup notices`);
    return found[0]!;
  };

  const RULES: Safeguard[] = [
    { rule: 'news runs with the first tool call of a stage, once per session, as a parallel call',
      holds: (text) => assertIn(`With the first tool call of a stage, once per session, also run \`${NEWS}\` as a parallel call in the same message`, notice(text)),
      copies: [['With the first tool call of a stage', 'After the stage'], ['once per session', 'every time'], ['as a parallel call in the same message', 'in a message of its own'],
        ['setup-check.mts" news', 'setup-check.mts" status']] },
    { rule: "what it prints is one short notice in the user's language",
      holds: (text) => assertRegex(notice(text), /show what it prints as one short notice in the user's language\./),
      copies: [['one short notice', 'a full report'], ["in the user's language", 'as printed']] },
    { rule: 'the stage is never stopped or delayed: no output, a failure and a missing script are all silent',
      holds: (text) => assertRegex(notice(text), /Never stop or delay the stage for it: when it prints nothing, fails or is missing, go on and say nothing about it\./),
      copies: [['Never stop or delay the stage', 'Stop the stage'], ['prints nothing, fails or is missing', 'prints nothing'], ['go on and say nothing about it', 'stop and say why']] },
    { rule: 'it is skipped in Codex and without node',
      holds: (text) => assertRegex(notice(text), /Skip it in Codex and when `node` is missing\./),
      copies: [['Skip it in Codex and when `node` is missing.', 'Skip it in Codex.'], ['Skip it in Codex and when `node` is missing.', '']] },
    { rule: 'allowed-tools holds the command, so it runs without a prompt',
      holds: (text) => assertIn(ALLOWED, frontMatter(text)['allowed-tools'] ?? ''),
      copies: [[ALLOWED, 'Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/setup-check.mts" status *)'], [`, ${ALLOWED}`, '']] },
    { rule: 'allowed-tools holds no other entry for the script',
      holds: (text) => {
        const entries = (frontMatter(text)['allowed-tools'] ?? '').split(/(?<=\)), /).filter((entry) => entry.includes('setup-check.mts'));
        assert.deepEqual(entries, [ALLOWED]);
      },
      copies: [[ALLOWED, `${ALLOWED}, Bash(node "\${CLAUDE_SKILL_DIR}/../nexus/scripts/setup-check.mts" *)`], [ALLOWED, 'Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/setup-check.mts" *)']] },
  ];

  for (const pack of PACKS) {
    describe(pack, () => {
      const folder = repoPath('skills', `nexus-${pack}`);
      guard(() => read(join(folder, 'SKILL.md')), RULES);

      test('the path of the command is a script that exists', () => {
        assert.ok(statSync(join(folder, '..', 'nexus', 'scripts', 'setup-check.mts')).isFile());
      });
    });
  }

  test('every pack puts it in the same place, with the same words', () => {
    const found = PACKS.map((pack) => notice(read(repoPath('skills', `nexus-${pack}`, 'SKILL.md'))));
    assert.deepEqual(found, found.map(() => found[0]));
  });
});
