// Tests for the `push` stage of the task pack: workflows/push.md, its place in references/formats.md and in SKILL.md.
// SPEC-20261229-task-push, AC-4 (REQ-1 to REQ-4), AC-5 (REQ-7, REQ-8), AC-6 (REQ-9, REQ-10) and AC-7 (REQ-11).
//
// The wording is checked as text. Where the text holds a command, the test takes that command out of the workflow and runs it
// in a temporary folder with a space in its name: the redaction and the draft check are the real scripts, `gh` is a stub that
// writes down its arguments. No test calls GitHub. The draft script itself is tested in task-draft.test.mts.
// Run: node --test tests/task-push.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { run as runDraft } from '../skills/nexus-task/scripts/task-draft.mts';
import { run as runState } from '../skills/nexus-task/scripts/task-state.mts';
import { Sandbox } from './helpers/checks.mts';
import {
  assertAllIn, assertBefore, assertIn, assertNotIn, assertRegex, before, countOf, frontMatter, read, repoPath, section, step, subtest,
} from './helpers/packs.mts';
import { homeEnv, windowsSkip } from './helpers/platform.mts';
import { fieldsOf, FORMATS, recordName, recordText, SKILL, SKILL_DIR, workflow } from './helpers/task.mts';

const push = (): string => workflow('push');
const flat = (text: string): string => text.replace(/\s+/g, ' ');
const SHELL = windowsSkip('posix-feature', 'the commands run in /bin/sh with a fake gh, a script that needs the executable bit on PATH');

/** The one line of `text` that starts with `start`, without its indent; throws when there is none or more than one. */
function bullet(text: string, start: string): string {
  const found = text.split('\n').map((line) => line.trim()).filter((line) => line.startsWith(start));
  assert.equal(found.length, 1, `${start} starts ${found.length} lines`);
  return found[0]!;
}

/** The text without the one line that starts with `start`. */
function without(text: string, start: string): string {
  bullet(text, start);
  return text.split('\n').filter((line) => !line.trim().startsWith(start)).join('\n');
}

/** The one code span of `text` that starts with `start`. */
function command(text: string, start: string): string {
  const found = [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]!).filter((span) => span.startsWith(start));
  assert.equal(found.length, 1, `${start} starts ${found.length} code spans`);
  return found[0]!;
}

describe('the request, the language, the template and the draft files (AC-4; REQ-1 to REQ-4)', () => {
  test('the steps come in order', () => {
    const marks = ['1. **Settings.**', '2. **The request.**', '3. **Language and template.**', '4. **Write the draft.**', '5. **Check the draft.**',
      '6. **Show it and ask once.**', '7. **Register.**', '8. **A call that failed or whose result is unknown.**', '9. **Read it back and write the record.**', '10. **Report.**'];
    for (let i = 1; i < marks.length; i += 1) assertBefore(push(), marks[i - 1]!, marks[i]!);
  });

  test('settings: the repository and the tracker status, as pull reads them', () => {
    assertAllIn(['.nexus/task.yaml', 'git remote get-url origin', '`tracker.status: unavailable`', 'stop', 'Session state', '`push`'], step(push(), 1));
  });

  test('REQ-2: a missing or thin description gives one question, and nothing is written before the answer', () => {
    assertAllIn(['the text after `push`', 'missing', 'too thin', 'one question', 'Write no file before the answer'], step(push(), 2));
  });

  test('REQ-1: no claim, reason, priority or example the user did not give, and only the labels and assignees they named', () => {
    assertAllIn(['claim', 'reason', 'priority', 'example', 'did not give', 'Only the labels and the assignees the user named'], step(push(), 2));
  });

  test('REQ-4: the language is the one asked for, then the project\'s rules or a fixed comments.language, then language.conversation', () => {
    const text = step(push(), 3);
    const order = ['the language the user asks for', "the project's rules", '`comments.language`', '`language.conversation`'];
    for (let i = 1; i < order.length; i += 1) assertBefore(text, order[i - 1]!, order[i]!);
    assertAllIn(['`auto`'], text);
  });

  test('REQ-3: the sections of the template that fits, for Markdown templates and YAML forms, with _No response_ for a gap', () => {
    const text = step(push(), 3);
    assertAllIn(['.github/ISSUE_TEMPLATE/', 'fits the request', 'front matter', '`### <label>`', '`_No response_`', '`config.yml`', 'labels and assignees'], text);
    assertRegex(text, /labels and assignees of the template[^.]*only when the user named them/);
  });

  test('REQ-1: all four files are written every time, with the file-writing tool, in a folder that git ignores', () => {
    const text = step(push(), 4);
    assertAllIn(['<task_dir>/.cache/push/draft/', 'git check-ignore -q', '`title.txt`', '`body.md`', '`labels.txt`', '`assignees.txt`', 'all four', 'every time',
      'empty', 'earlier draft', 'file-writing tool'], text);
    assertBefore(text, 'git check-ignore -q', 'file-writing tool');
    assertRegex(text, /other than 0[^.]*stop/);
  });
});

const CHECKS = ['- **(a) Redaction.**', '- **(b) Private names.**', '- **(c) The draft script.**'];
const PREVIEW: [start: string, parts: string[]][] = [
  ['- **Title and body:**', ['whole', 'exactly', 'code block', 'not shortened']],
  ['- **Labels:**', ['none']],
  ['- **Assignees:**', ['none']],
  ['- **Repository:**', ['<owner>/<repo>']],
  ['- **Visibility:**', ['gh api repos/<owner>/<repo> --jq .visibility', 'who can read', '`public`', '`private`', '`internal`']],
  ['- **Account:**', ['gh api user --jq .login']],
  ['- **Notified:**', ['every `@name`', '`@<org>/<team>`', 'title', 'body', 'none']],
  ['- **Hidden:**', ['by kind', '`not_run`']],
  ['- **Not checked:**', ['company', 'code', 'read']],
];
const CHOICES = ['- **Register:**', '- **Edit:**', '- **Stop:**'];

/** AC-5: the three checks in their order before the preview, every item of the preview, one question with three choices. */
function assertChecksAndPreview(text: string): void {
  const checks = step(text, 5);
  assertAllIn(['redact \'<task_dir>/.cache/push/draft/title.txt\'', 'redact \'<task_dir>/.cache/push/draft/body.md\'', '--project', '`not_run`'], bullet(checks, CHECKS[0]!));
  assertAllIn(['scripts/check-private-names --text \'<task_dir>/.cache/push/title.txt\'', 'scripts/check-private-names --text \'<task_dir>/.cache/push/body.md\'', '`not_run`'],
    bullet(checks, CHECKS[1]!));
  assertAllIn(['task-draft.mts" check \'<task_dir>/.cache/push\' --repo <owner>/<repo> --labels \'<task_dir>/.cache/labels.json\'',
    'gh api "repos/<owner>/<repo>/labels?per_page=100" --paginate --slurp > \'<task_dir>/.cache/labels.json\''], bullet(checks, CHECKS[2]!));
  assertBefore(checks, CHECKS[0]!, CHECKS[1]!);
  assertBefore(checks, CHECKS[1]!, CHECKS[2]!);
  const preview = step(text, 6);
  for (const [start, parts] of PREVIEW) assertAllIn(parts, bullet(preview, start));
  assertRegex(preview, /one question/);
  for (const start of CHOICES) assertBefore(preview, 'one question', bullet(preview, start));
  assertAllIn(['all three checks', 'whole preview again'], bullet(preview, CHOICES[1]!));
  assertIn('Nothing is registered', bullet(preview, CHOICES[2]!));
}

describe('the three checks, the preview and the question (AC-5; REQ-7, REQ-8)', () => {
  test('push.md holds them all', () => {
    assertChecksAndPreview(push());
  });

  for (const start of [...CHECKS, ...PREVIEW.map(([item]) => item), ...CHOICES]) {
    test(`a copy without the line ${start} fails the same assertion`, () => {
      const copy = without(push(), start);
      assert.throws(() => assertChecksAndPreview(copy), assert.AssertionError);
    });
  }

  test('a copy with the checks in another order, or without the question, fails it too', () => {
    const [a, , c] = CHECKS as [string, string, string];
    const swapped = push().replace(a, '- **SWAP**').replace(c, a).replace('- **SWAP**', c);
    assert.throws(() => assertChecksAndPreview(swapped), assert.AssertionError);
    assert.throws(() => assertChecksAndPreview(push().replaceAll('one question', 'a message')), assert.AssertionError);
  });

  test('REQ-7: a finding is named by its kind, never by the value of a key, and stops the stage until the draft is fixed', () => {
    const checks = step(push(), 5);
    assertAllIn(['by its kind', 'never repeat', 'key', 'register nothing'], flat(checks));
    assertAllIn(['`label-unknown`', 'list', 'never create'], bullet(checks, CHECKS[2]!));
    assertRegex(bullet(checks, CHECKS[1]!), /exit code other than 0[^.]*not a pass/i);
    assertRegex(bullet(checks, CHECKS[2]!), /Exit 2/);
  });

  test('what the redaction hid comes back only on the user\'s word, never a key, a secret or a private name, and redact then runs as a check', () => {
    const back = bullet(step(push(), 5), '- **Putting a hidden value back.**');
    assertAllIn(['`key`', '`secret`', '`name`', 'never', '`project`', '`home`', '`user name`', '`e-mail`', 'only when the user says so', '> /dev/null', 'only kinds'], back);
  });

  test('the kinds it names are the ones report.mts prints', () => {
    const source = read(join(SKILL_DIR, '..', 'nexus', 'scripts', 'report.mts'));
    const line = /const parts = \(\[([\s\S]*?)\] as const\)/.exec(source);
    assert.ok(line, 'the kinds are not where the test reads them');
    const kinds = [...line[1]!.matchAll(/\['([^']+)'/g)].map((match) => match[1]!);
    assert.equal(kinds.length, 7);
    const back = bullet(step(push(), 5), '- **Putting a hidden value back.**');
    for (const kind of kinds) subtest(kind, () => assertIn(`\`${kind}\``, back));
  });
});

const OWN_READING = '- **Keys the script does not know.**';
const PUT_BACK = '- **Putting a hidden value back.**';

/** A safeguard of the workflow: `holds` finds it in the text, and each copy with `from` turned into `to` must fail `holds`. */
type Safeguard = { rule: string; holds: (text: string) => void; copies: [from: string, to: string][] };

const SAFEGUARDS: Safeguard[] = [
  { rule: 'a folder whose path holds a \' stops the stage',
    holds: (text) => assertRegex(before(section(text, 'Steps'), '\n1. **'), /holds a `'`, stop\b/),
    copies: [["holds a `'`, stop and say", "holds a `'`, go on and say"]] },
  { rule: 'the form of the repository is required before the first command',
    holds: (text) => {
      const settings = flat(step(text, 1));
      assertRegex(settings, /only letters, digits, `\.`, `_` and `-` in each part, and neither part starts with `-`\. Anything else: stop\b/);
      assertIn('before the first command', settings);
      assertBefore(settings, 'before the first command', 'only letters, digits');
      assertBefore(settings, 'only letters, digits', 'Session state');
    },
    copies: [['Anything else: stop', 'Anything else: go on'], ['neither part starts with `-`', 'a part may start with `-`'], ['before the first command', 'after the last command']] },
  { rule: 'git is asked for tracked files in the whole task folder before anything is written',
    holds: (text) => {
      const draft = step(text, 4);
      assertRegex(bullet(draft, "- `git ls-files -- '<task_dir>'`"), /with any output or an exit code other than 0, stop\b/);
      assertBefore(draft, "git ls-files -- '<task_dir>'", 'mkdir -p');
      assertIn('before anything is written', before(draft, 'mkdir -p'));
    },
    copies: [['with any output or an exit code other than 0, stop', 'with any output, go on'], ["git ls-files -- '<task_dir>'", "git ls-files -- '<task_dir>/.cache/push/draft/body.md'"]] },
  { rule: 'a redaction that fails stops the stage',
    holds: (text) => assertRegex(bullet(step(text, 5), CHECKS[0]!), /exit code other than 0 the final file is empty or incomplete: stop\./),
    copies: [['empty or incomplete: stop.', 'empty or incomplete: go on.'], ['With an exit code other than 0 the final file is empty or incomplete: stop.', '']] },
  { rule: 'the session reads the final text for keys itself, whatever the redaction gave',
    holds: (text) => {
      const own = bullet(step(text, 5), OWN_READING);
      assertAllIn(['whatever its result', 'the final title and body', 'a key, a token, a password or a webhook address', 'is a finding', 'never registered', '`<redacted>`', 'take it out',
        'not sure, treat it as one and ask', 'without repeating the value'], own);
      assertBefore(text, CHECKS[0]!, OWN_READING);
      assertBefore(text, OWN_READING, CHECKS[1]!);
      assertNotIn('When (a) is `not_run`, a key', text);
    },
    copies: [['whatever its result', 'when it is `not_run`'], ['and is never registered', 'and may be registered'], ['treat it as one and ask', 'leave it'], [OWN_READING, '- **Other.**']] },
  { rule: 'the preview says that only keys of known forms were looked for, and asks the user to look for others',
    holds: (text) => assertRegex(bullet(step(text, 6), '- **Not checked:**'),
      /the project folder, the home folder,[^.]*keys of known forms[^.]*\. It does not know another path, a key or a password of another form,[^.]*ask the user to read the text for those/),
    copies: [['keys of known forms', 'keys'], ['a key or a password of another form, ', '']] },
  { rule: 'a private-names check without a name list is not_run',
    holds: (text) => {
      const names = bullet(step(text, 5), CHECKS[1]!);
      assertRegex(names, /Exit 0 with a line that ends in `; skipped`[^.]*no name list[^.]*`not_run`, not as passed/);
    },
    copies: [['`not_run`, not as passed', 'passed'], ['Exit 0 with a line that ends in `; skipped`', 'Exit 0']] },
  { rule: 'exit 2 of the draft script stops the stage',
    holds: (text) => assertRegex(bullet(step(text, 5), CHECKS[2]!), /Exit 2 means that the script could not read its input: stop\b/),
    copies: [['could not read its input: stop', 'could not read its input: go on'], ['Exit 2 means that the script could not read its input: stop and say what it printed.', '']] },
  { rule: 'after a value is put back, another kind is a finding, and the reading, (b) and (c) run again',
    holds: (text) => {
      const back = bullet(step(text, 5), PUT_BACK);
      assertIn('Any other kind is a finding.', back);
      assertRegex(back, /read the final files for keys again, run \(b\) and \(c\) again and go to step 6/);
      assertBefore(back, 'edit the final file', 'run (b) and (c) again');
    },
    copies: [['Any other kind is a finding.', 'Any other kind is fine.'], ['Any other kind is a finding.', ''], ['run (b) and (c) again and go', 'go']] },
  { rule: 'the preview shows the final files, not the draft folder',
    holds: (text) => assertRegex(step(text, 6), /^[^\n]*Read the final files and show/),
    copies: [['Read the final files and show', 'Read the files in `draft/` and show']] },
  { rule: 'an account that cannot be read stops the stage',
    holds: (text) => assertRegex(bullet(step(text, 6), '- **Account:**'), /When it cannot be read, stop\b/),
    copies: [['When it cannot be read, stop and point', 'When it cannot be read, go on and point'], ['When it cannot be read, stop and point to `gh auth login`.', '']] },
  { rule: 'a new attempt looks the earlier issue up before the preview and before the call, and an issue that is found is not created again',
    holds: (text) => {
      const missing = bullet(step(text, 8), '- Not found, or the lookup failed too:');
      assertAllIn(['a new preview and a new yes', 'may appear late', 'the title and the time of the call that failed', 'right before the new preview', 'again right before the new create call'], missing);
      assertRegex(missing, /Found: create nothing and go to step 9/);
      assertRegex(missing, /When the lookup fails, create nothing/);
      const register = step(text, 7);
      const again = bullet(register, '- On a new attempt after step 8:');
      assertAllIn(['the lookup of step 8', 'the title and the time of the call that failed', 'When it finds the issue, do not make the call and go to step 9', 'when it fails, do not make the call and stop'], again);
      assertBefore(register, again, 'gh issue create');
    },
    copies: [['right before the new preview', 'some time'], ['Found: create nothing and go to step 9', 'Found: go on'], ['When the lookup fails, create nothing', 'When the lookup fails, go on'],
      ['- On a new attempt after step 8:', '- Later:'], ['When it finds the issue, do not make the call and go', 'When it finds the issue, make the call and go']] },
  { rule: 'an issue that an earlier attempt made is reported as that one, not as the new draft',
    holds: (text) => assertRegex(step(text, 9), /found by the lookup of a new attempt[^.]*earlier attempt[^.]*\. Say so[^.]*do not compare[^.]*newer draft/),
    copies: [['Say so, and do not compare', 'Compare']] },
  { rule: 'nothing is registered before the yes to the text that was shown',
    holds: (text) => assertRegex(step(text, 7), /^[^\n]*Do this only after the user's yes to the text just shown\./),
    copies: [["only after the user's yes to the text just shown", 'after any answer']] },
  { rule: 'a digest that differs from the one shown registers nothing and goes back to the checks',
    holds: (text) => assertRegex(step(text, 7), /its digest is not the digest of the text that was shown, do not register: go back to step 5, show the preview again and ask again\./),
    copies: [['do not register: go back to step 5, show the preview again and ask again', 'do not register the old text: register the new one']] },
  { rule: 'a key, a secret or a private name never comes back',
    holds: (text) => assertRegex(bullet(step(text, 5), PUT_BACK), /A `key`, a `secret`, a `name` \(a private name\) or a key you found yourself never comes back, whatever the user says\./),
    copies: [['never comes back, whatever the user says', 'comes back when the user says so']] },
  { rule: 'a visibility that cannot be read counts as public',
    holds: (text) => assertRegex(bullet(step(text, 6), '- **Visibility:**'), /When it cannot be read, say so and treat it as public\./),
    copies: [[' When it cannot be read, say so and treat it as public.', '']] },
];

describe('the safeguards of push.md, each with copies that lack it or turn it round (REQ-7 to REQ-10)', () => {
  for (const { rule, holds, copies } of SAFEGUARDS) {
    test(rule, () => {
      holds(push());
      for (const [from, to] of copies) subtest(`${from} -> ${to}`, () => {
        assertIn(from, push());
        assert.throws(() => holds(push().replaceAll(from, to)), assert.AssertionError);
      });
    });
  }
});

/** AC-6: one create call, after the question and the digest comparison, from the files; the failure path looks, never repeats. */
function assertRegisteredOnce(text: string): void {
  const create = 'gh issue create';
  assert.equal(countOf(text, create), 1, 'the create call stands once');
  assertBefore(text, 'one question with three choices', create);
  const register = step(text, 7);
  assertIn(create, register);
  assertAllIn(['only after', 'yes', 'task-draft.mts" check', 'digest', 'do not register'], register);
  assertBefore(register, 'digest', create);
  assertAllIn(["--title \"$(cat '<task_dir>/.cache/push/title.txt')\"", "--body-file '<task_dir>/.cache/push/body.md'", "`--label '<label>'`", "`--assignee '<login>'`"], register);
  const failed = step(text, 8);
  assertAllIn(['non-zero exit', 'timeout', 'no URL', 'interrupted', 'Never run the create call a second time',
    'repos/<owner>/<repo>/issues?state=all&creator=<login>&sort=created&direction=desc&per_page=10', '.pull_request', 'may still appear', 'issue list', 'a new preview and a new yes'], failed);
}

describe('one registration for one yes (AC-6; REQ-9, REQ-10)', () => {
  test('push.md registers once and looks the issue up after a failure', () => {
    assertRegisteredOnce(push());
  });

  test('a copy with a second call, without the digest comparison or without the lookup fails the same assertion', () => {
    const copies: [string, string][] = [
      ['a second call', `${push()}\ngh issue create`],
      ['no digest', push().replaceAll('digest', 'result')],
      ['no lookup', push().replaceAll('creator=<login>', 'page=1')],
      ['the title typed in', push().replaceAll('"$(cat \'<task_dir>/.cache/push/title.txt\')"', "'<title>'")],
      ['a retry', push().replaceAll('Never run the create call a second time', 'Run it again')],
    ];
    for (const [label, copy] of copies) subtest(label, () => assert.throws(() => assertRegisteredOnce(copy), assert.AssertionError));
  });

  test('the Never list bars a second registration, unshown text, a new label and any edit', () => {
    assertAllIn(['twice for one yes', 'text that was not shown', 'Create a label', 'Edit an issue', 'close an issue'], section(push(), 'Never'));
  });

  test('no other command of the workflow writes to GitHub', () => {
    const calls = [...push().matchAll(/`(gh [^`]*)`/g)].map((match) => match[1]!).filter((call) => !call.startsWith('gh issue create'));
    assert.ok(calls.length >= 5);
    for (const call of calls) subtest(call, () => {
      assertRegex(call, /^gh (?:api (?:user|"?repos\/)|auth login)/);
      assert.doesNotMatch(call, /(?:^|\s)(?:-X|--method|-f|-F|--field|--raw-field|--input)\b/);
    });
  });
});

describe('the record of the new issue (AC-7; REQ-11)', () => {
  test('the issue is read back, compared, and written by steps 5 to 7 of pull with state imported; run is named, not started', () => {
    const back = step(push(), 9);
    assertAllIn(['gh api repos/<owner>/<repo>/issues/<number>', 'labels', 'assignees', 'left out', 'steps 5 to 7 of `workflows/pull.md`', 'the one other workflow file', '`state: imported`',
      '/nexus:task pull <number>', 'URL'], back);
    for (const [number, name] of [[5, 'Write the records.'], [6, 'Language.'], [7, 'Check.']] as const) assertIn(`\n${number}. **${name}**`, workflow('pull'));
    assertAllIn(['URL', 'record', '`/nexus:task run <number>`', 'never start'], step(push(), 10));
  });

  let sandbox: Sandbox;
  beforeEach(() => { sandbox = new Sandbox('task-push-'); });
  afterEach(() => { sandbox.cleanup(); });

  test('a record built from a newly created issue passes check as imported, with the draft files beside it', () => {
    // What GitHub answers for an issue that was just created: no comments, the gh user as its author.
    const issue = { number: 42, title: '장바구니 합계에 할인 코드가 "반영"되지 않아', body: '할인 코드를 넣어도 합계가 그대로예요.\n', user: { login: 'maria-owner' }, author_association: 'OWNER' };
    const fields = fieldsOf(issue.number, { title: JSON.stringify(issue.title), author: issue.user.login, association: issue.author_association, state: 'imported' });
    const path = sandbox.path(recordName(issue.number));
    writeFileSync(path, recordText(fields, issue.body));
    const language = runState(['language', path]).stdout.trim();
    assert.equal(language, 'ko');
    writeFileSync(path, recordText({ ...fields, language }, issue.body));
    mkdirSync(sandbox.path('.cache', 'push', 'draft'), { recursive: true });
    for (const folder of [['.cache', 'push'], ['.cache', 'push', 'draft']]) writeFileSync(sandbox.path(...folder, 'body.md'), issue.body);
    const result = runState(['check', sandbox.root]);
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /1 records, 0 problems/);
    assertIn('\nstate: imported\n', readFileSync(path, 'utf8'));
  });
});

describe('the commands of the workflow, run as written', { skip: SHELL }, () => {
  const KEY = `ghp_${'a1B2'.repeat(10)}`;
  let sandbox: Sandbox;
  let project: string;
  let home: string;
  const taskDir = 'my tasks';
  const at = (...parts: string[]): string => join(project, taskDir, '.cache', ...parts);

  beforeEach(() => {
    sandbox = new Sandbox('task-push-run-');
    project = sandbox.path('work', 'shop front');
    home = sandbox.path('people', 'zz-quillon');
    for (const folder of [at('push', 'draft'), home, sandbox.path('bin')]) mkdirSync(folder, { recursive: true });
    writeFileSync(sandbox.path('bin', 'gh'), '#!/bin/sh\nfor arg in "$@"; do printf \'%s\\0\' "$arg"; done > "$GH_LOG"\n');
    chmodSync(sandbox.path('bin', 'gh'), 0o755);
    writeFileSync(at('labels.json'), JSON.stringify([[{ name: 'bug' }, { name: 'help wanted' }]]));
  });
  afterEach(() => { sandbox.cleanup(); });

  /** Runs one command line of the workflow in the project folder, with its placeholders filled in. */
  function sh(line: string): { code: number | null; stdout: string; stderr: string } {
    const filled = line.replaceAll('${CLAUDE_SKILL_DIR}', SKILL_DIR).replaceAll('<task_dir>', taskDir).replaceAll('<project>', project).replaceAll('<owner>/<repo>', 'acme/shop');
    assert.doesNotMatch(filled, /<[a-z_]+>/, 'a placeholder is left');
    const env = { ...process.env, ...homeEnv(home), PATH: `${sandbox.path('bin')}${delimiter}${process.env.PATH ?? ''}`, GH_LOG: sandbox.path('gh.log') };
    const result = spawnSync('/bin/sh', ['-c', filled], { cwd: project, env, encoding: 'utf8' });
    if (result.error) throw result.error;
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  function writeDraft(title: string, body: string, labels = '', assignees = ''): void {
    for (const [name, text] of [['title.txt', title], ['body.md', body], ['labels.txt', labels], ['assignees.txt', assignees]] as const) writeFileSync(at('push', 'draft', name), text);
  }

  /** Check (a) and the copy of the two lists; gives what redact wrote on stderr. */
  function redactDraft(): string {
    const a = bullet(step(push(), 5), CHECKS[0]!);
    const redact = 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/report.mts" redact';
    const runs = [command(a, `${redact} '<task_dir>/.cache/push/draft/title.txt'`), command(a, `${redact} '<task_dir>/.cache/push/draft/body.md'`), command(a, 'cp ')].map(sh);
    for (const result of runs) assert.equal(result.code, 0, result.stderr);
    return runs.map((result) => result.stderr).join('');
  }

  const checkLine = (): string => command(bullet(step(push(), 5), CHECKS[2]!), 'node "${CLAUDE_SKILL_DIR}/scripts/task-draft.mts" check');
  const digestOf = (stdout: string): string => /^digest ([0-9a-f]{64})$/m.exec(stdout)?.[1] ?? assert.fail(stdout);

  test('the redacted files replace an earlier draft whole, hold no key and no home path, and pass the draft script', () => {
    writeFileSync(at('push', 'labels.txt'), 'help wanted\n');
    writeFileSync(at('push', 'assignees.txt'), 'someone-else\n');
    writeDraft('The total is wrong\n', `See ${home}/notes.txt and ${KEY}.\n`, 'bug\n');
    const counts = redactDraft();
    assertAllIn(['home 1', 'key 1'], counts);
    assertNotIn(KEY, counts);
    assert.equal(readFileSync(at('push', 'title.txt'), 'utf8'), 'The total is wrong\n');
    assert.equal(readFileSync(at('push', 'body.md'), 'utf8'), 'See ~/notes.txt and <redacted>.\n');
    const checked = sh(checkLine());
    assert.equal(checked.code, 0, checked.stdout + checked.stderr);
    assert.match(checked.stdout, /1 labels, 0 assignees, 0 problems/);
  });

  test('redact as a check after a value was put back counts that kind only and changes no file; on a redacted text it counts nothing', () => {
    writeDraft('A title\n', `Look in ${home}/notes.txt, token: ${KEY}, password=hunter2hunter2, someone@example.com\n`);
    redactDraft();
    const back = bullet(step(push(), 5), '- **Putting a hidden value back.**');
    const line = command(back, 'node ').replace('<file>', 'body.md');
    assert.match(sh(line).stderr, /redacted nothing/);
    const restored = readFileSync(at('push', 'body.md'), 'utf8').replace('~/notes.txt', `${home}/notes.txt`);
    writeFileSync(at('push', 'body.md'), restored);
    const result = sh(line);
    assert.equal(result.stderr, 'report: redacted home 1\n');
    assert.equal(result.stdout, '');
    assert.equal(readFileSync(at('push', 'body.md'), 'utf8'), restored);
  });

  test('the check before the call is the one before the preview, so an unchanged draft gives the same digest and a changed one does not', () => {
    writeDraft('A title\n', 'The body\n', 'bug\n', '@me\n');
    redactDraft();
    const shown = digestOf(sh(checkLine()).stdout);
    const again = command(step(push(), 7), 'node "${CLAUDE_SKILL_DIR}/scripts/task-draft.mts" check');
    assert.equal(again, checkLine());
    assert.equal(digestOf(sh(again).stdout), shown);
    writeFileSync(at('push', 'body.md'), 'The body.\n');
    assert.notEqual(digestOf(sh(again).stdout), shown);
  });

  test('the create call gives gh the title of the file as one argument, whatever characters it holds, and the body as a file', () => {
    const title = `-x 할인 $(touch pwned) \`touch pwned\` "quoted" it's \\n * ; & | done`;
    writeDraft(`${title}\n`, 'The body\n', "bug\nhelp wanted\n", '@me\n');
    redactDraft();
    assert.equal(sh(checkLine()).code, 0);
    const create = command(step(push(), 7), 'gh issue create');
    const result = sh(`${create} --label 'bug' --label 'help wanted' --assignee '@me'`);
    assert.equal(result.code, 0, result.stderr);
    const args = readFileSync(sandbox.path('gh.log'), 'utf8').split('\0').slice(0, -1);
    assert.deepEqual(args, ['issue', 'create', '--repo', 'acme/shop', '--title', title, '--body-file', `${taskDir}/.cache/push/body.md`,
      '--label', 'bug', '--label', 'help wanted', '--assignee', '@me']);
    assert.equal(spawnSync('/bin/sh', ['-c', 'test -e pwned'], { cwd: project }).status, 1);
    const direct = runDraft(['check', at('push'), '--repo', 'acme/shop', '--labels', at('labels.json')]);
    assert.equal(direct.code, 0, direct.stdout);
  });

  test('git ignores the folder or the workflow stops: the check gives 0 only when it is ignored and not tracked', () => {
    const line = command(step(push(), 4), 'git check-ignore -q');
    const git = (...args: string[]): void => assert.equal(spawnSync('git', args, { cwd: project }).status, 0, args.join(' '));
    assert.equal(sh(line).code, 128, 'outside a repository');
    git('init', '-q');
    assert.equal(sh(line).code, 1);
    writeFileSync(join(project, '.gitignore'), 'my tasks/\n');
    assert.equal(sh(line).code, 0);
    writeFileSync(at('push', 'draft', 'body.md'), 'x');
    git('add', '-f', join(taskDir, '.cache', 'push', 'draft', 'body.md'));
    assert.equal(sh(line).code, 1, 'tracked');
  });

  test('a tracked link at a final file passes the ignore check and would be written through; git ls-files names it, and says nothing in a clean folder', () => {
    const line = command(step(push(), 4), 'git ls-files');
    const git = (...args: string[]): void => assert.equal(spawnSync('git', args, { cwd: project }).status, 0, args.join(' '));
    assert.notEqual(sh(line).code, 0, 'outside a repository');
    git('init', '-q');
    writeFileSync(join(project, '.gitignore'), 'my tasks/\n');
    writeDraft('A title\n', 'The body\n');
    assert.deepEqual(sh(line), { code: 0, stdout: '', stderr: '' });
    const outside = sandbox.path('outside.txt');
    symlinkSync(outside, at('push', 'title.txt'));
    git('add', '-f', join(taskDir, '.cache', 'push', 'title.txt'));
    assert.equal(sh(command(step(push(), 4), 'git check-ignore -q')).code, 0, 'the ignore check alone lets the link through');
    const found = sh(line);
    assert.equal(found.code, 0, found.stderr);
    assertIn('.cache/push/title.txt', found.stdout);
    redactDraft();
    assert.equal(existsSync(outside), true, 'the redirect follows the link, which is why the stage stops before it');
  });

  test('check (b) in a clone without a name list exits 0 and says `; skipped`, the line the workflow records as not_run; with a list it says nothing', () => {
    const names = bullet(step(push(), 5), CHECKS[1]!);
    const line = command(names, "scripts/check-private-names --text '<task_dir>/.cache/push/body.md'");
    assert.equal(spawnSync('git', ['init', '-q'], { cwd: project }).status, 0);
    mkdirSync(join(project, 'scripts'));
    symlinkSync(repoPath('scripts', 'check-private-names'), join(project, 'scripts', 'check-private-names'));
    writeFileSync(at('push', 'body.md'), 'The body\n');
    const skipped = sh(line);
    assert.equal(skipped.code, 0, skipped.stderr);
    assert.match(skipped.stderr, /; skipped\n$/);
    assertIn('`; skipped`', names);
    mkdirSync(join(project, '.git', 'info'), { recursive: true });
    writeFileSync(join(project, '.git', 'info', 'private-names'), 'zz-quillon-works\n');
    assert.deepEqual(sh(line), { code: 0, stdout: '', stderr: '' });
  });
});

describe('formats.md and SKILL.md know the stage\'s commands and files', () => {
  test('the tracker commands list the reads and the one write of push', () => {
    const commands = section(read(FORMATS), 'Tracker commands');
    const rows = commands.split('\n').filter((line) => line.startsWith('| push'));
    const text = rows.join('\n');
    assertAllIn(['repos/<owner>/<repo>/labels?per_page=100', 'gh api repos/<owner>/<repo> --jq .visibility', 'gh api user --jq .login',
      'creator=<login>', 'gh api repos/<owner>/<repo>/issues/<number>', 'gh issue create --repo <owner>/<repo>'], text);
    assert.equal(countOf(text, 'gh issue create'), 1);
    assertAllIn(['<task_dir>/.cache/push', 'labels.json'], commands.slice(commands.lastIndexOf('|')));
  });

  test('every gh call of push.md is in the tracker commands', () => {
    const commands = section(read(FORMATS), 'Tracker commands');
    for (const match of push().matchAll(/`(gh (?:api|issue)[^`]*)`/g)) {
      const call = before(before(match[1]!, ' --jq \'.[]'), ' > ').replace(/ --title .*$/, '');
      subtest(call, () => assertIn(call, commands));
    }
  });

  test('the Issue draft section names the folder, the files, the rules and the digest', () => {
    assertAllIn(['<task_dir>/.cache/push/', 'draft/', '`title.txt`', '`body.md`', '`labels.txt`', '`assignees.txt`', '256', '65,536', '39', 'digest', '`label-unknown`', '`title-hidden`',
      'task-draft.mts" check'.replace('"', ''), 'check-private-names', '`not_run`'], section(read(FORMATS), 'Issue draft'));
    assertAllIn(['keys of known forms', 'the project folder', 'the home folder', 'no name list'], section(read(FORMATS), 'Issue draft'));
  });

  test('the READMEs and the changelog say that only the project and home folders and keys of known forms are hidden', () => {
    const texts: [file: string, words: string[], tooWide: string][] = [
      ['README.md', ['keys of known forms', 'the project and home folders'], 'keys are hidden first, and so are paths'],
      ['README.ko.md', ['알려진 형식의 키', '프로젝트 폴더와 홈 폴더의 경로'], '키는 먼저 가리고, 경로와'],
      ['README.ja.md', ['既知の形式のキー', 'プロジェクトフォルダーとホームフォルダーのパス'], 'キーは先に伏せ、パスと'],
      ['CHANGELOG.md', ['keys of known forms', 'the project and home folders'], 'it redacts the draft'],
    ];
    for (const [file, words, tooWide] of texts) subtest(file, () => {
      const text = read(repoPath(file));
      assertAllIn(words, text);
      assertNotIn(tooWide, text);
    });
  });

  test('formats.md says that push writes a record by the steps of pull, and that the state labels are the only labels sync writes', () => {
    const text = read(FORMATS);
    assertRegex(section(text, 'Task record'), /`push` writes the record[^.]*steps 5 to 7/);
    assertNotIn('the only labels the pack writes', text);
    assertRegex(section(text, 'States'), /\| `imported` \|[^\n]*\| pull, push \|/);
  });

  test('SKILL.md allows the draft script and only the redact mode of the nexus skill\'s report script', () => {
    const allowed = frontMatter(read(SKILL))['allowed-tools']!;
    assertIn('Bash(node "${CLAUDE_SKILL_DIR}/scripts/task-draft.mts" check *)', allowed);
    assert.deepEqual([...allowed.matchAll(/report\.mts"([^)]*)\)/g)].map((match) => match[1]), [' redact *']);
    assertAllIn(['scripts/task-draft.mts', 'report.mts" redact'], section(read(SKILL), 'The core skill'));
  });
});
