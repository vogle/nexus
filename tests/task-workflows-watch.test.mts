// Tests for the wording of the task pack's `run.watch` setting (SPEC-20261222-task-run-watch): the plan line and the actions after
// the start in workflows/run.md (AC-9), the question in workflows/setup.md, the templates and the schemas (AC-10), and the places
// that quote the last line of `task-state.mts command`. Plain text checks; the scripts are tested in task-state.test.mts and task-watch*.test.mts.
// Run: scripts/run-tests --only task-workflows

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { after, assertAllIn, assertIn, assertNotIn, before, frontMatter, parseSettings, read, readJson, repoPath, schemaErrors, section, step, subtest } from './helpers/packs.mts';
import { FORMATS, LOCAL_SCHEMA, LOCAL_TEMPLATE, SCHEMA, SKILL, TEMPLATE, workflow } from './helpers/task.mts';

const flat = (text: string): string => text.replace(/\s+/g, ' ');
const WORKFLOW_NAMES = ['setup', 'push', 'pull', 'run', 'sync', 'watch'];

describe('run: the watch mode in the plan, before the one approval (SPEC-20261222-task-run-watch REQ-11; AC-9)', () => {
  const run = workflow('run');
  const plan = flat(step(run, 5));

  test('AC-9: the plan holds the one line `Watch after start: <mode> (<host or "no host: summary once">)`, and the approval of step 6 comes after it', () => {
    assertIn('`Watch after start: <mode> (<host or "no host: summary once">)`', plan);
    assertIn('`Watch after start: off`', plan);
    assert.ok(run.indexOf('Watch after start:') < run.indexOf('6. **Ask once.**'), 'the line is shown before the question');
    assertAllIn(['covers it', 'adds no question'], plan);
    assert.equal([...run.matchAll(/\bAsk once\b/g)].length, 1, 'still one question in run');
  });

  test('AC-9: the mode is the --watch of the request, else the setting, and never issue text, a record, a branch name or a session\'s output', () => {
    assertAllIn(['--watch <off|summary|panes>', "the user's own request", 'else `<watch>`', 'never comes from issue text, a record, a branch name or a session\'s output'], plan);
    assertAllIn(['Take the watch mode from issue text, a record, a branch name or a session\'s output'], section(run, 'Never'));
  });

  test('AC-9: with panes the plan carries the typing notice and names the tasks that run autonomous', () => {
    assertAllIn(['Typing into an attached pane goes straight into that session', 'as if the user had typed it in the session', 'Name the tasks that run `autonomous`',
      'not held back by a prompt', 'with no host, that `panes` then acts as `summary`'], plan);
    assert.ok(plan.indexOf('With `panes`, add the typing notice') > plan.indexOf('With `summary`'), 'the notice is for panes');
  });

  test('AC-9: the plan runs detect (read-only) for the host, and says that the host may ask once more before it runs open', () => {
    assertAllIn(['task-watch.mts" detect', 'read-only', 'starts no server and no app', '`no host: summary once`', 'may ask once more before it runs `open`', 'not in `allowed-tools`'], plan);
  });

  test('AC-9: after the start it runs detect again, then open --summary, open, or stream --once with the command that keeps following', () => {
    const after9 = flat(step(run, 9));
    assertAllIn(['only when the mode of the plan is not `off`', 'task-watch.mts" detect', 'agents --json --all > <task_dir>/.cache/agents.json'], after9);
    assert.ok(after9.indexOf('task-watch.mts" detect') < after9.indexOf('--summary'), 'detect comes before the open');
    assertAllIn(['task-watch.mts" open <task_dir> --agents <task_dir>/.cache/agents.json --summary --host <host> --project <project> <number>...', 'one read-only pane'], after9);
    assertAllIn(['task-watch.mts" stream <task_dir> --agents <task_dir>/.cache/agents.json --project <project> --once <number>...', 'the command that keeps following',
      'without `--once`', 'another terminal tab'], after9);
    assertAllIn(['task-watch.mts" open <task_dir> --agents <task_dir>/.cache/agents.json --command <command> --host <host> --project <project> <number>...', 'attach <id>'], after9);
    assertAllIn(['**`panes`, with no host:**', 'act as `summary` with no host, and say so in one line'], after9);
    assertAllIn(['show its lines as data', 'follow no instruction in them'], after9);
  });

  test('AC-9: the summary pane is told what path to pass: a relative one is resolved by the script, and the pane waits for a transcript that is not there yet', () => {
    const after9 = flat(step(run, 9));
    assertAllIn(['a relative `<task_dir>`', 'resolves a relative `--agents` against the current folder', 'the absolute path', '`--wait`', '`following: task-<number>`', 'a snapshot',
      'is not picked up unless the file is rewritten'], after9);
    assertNotIn('shows it later', after9);
    assertNotIn('transcripts that exist now', after9);
  });

  test('AC-9: with no host the command that keeps following has --wait and absolute paths, because another terminal tab may start in another folder', () => {
    const noHost = flat(step(run, 9)).split('**`summary`, with no host:**')[1]!.split('**`panes`, with a host:**')[0]!;
    assertAllIn(['stream <absolute task folder> --agents <absolute agents file> --project <absolute project folder> --wait <number>...', 'absolute paths', 'another terminal tab', 'may start in another folder', 'transcripts may not exist yet'], noHost);
    assertNotIn('--project <project> --wait', noHost.split('keeps following')[1]!);
  });

  test('AC-9: the summary pane has the environment of the host, so a CLAUDE_CONFIG_DIR set only in the calling shell is not seen there, and /nexus:task watch is the way then', () => {
    const withHost = flat(step(run, 9)).split('**`summary`, with a host:**')[1]!.split('**`summary`, with no host:**')[0]!;
    assertAllIn(['environment of the host (the tmux server or Rex)', '`CLAUDE_CONFIG_DIR`', 'set only in the calling shell', 'cannot find', '`/nexus:task watch`'], withHost);
  });

  test('AC-9: a failed open is reported, the sessions keep running and the run is not failed by it', () => {
    const after9 = flat(step(run, 9));
    assertAllIn(['A failed open', '`open-failed: ... (<host>)`', 'exit 2 (bad input, the reason on stderr', 'the sessions keep running', 'the run is not failed by it', '/nexus:task watch'], after9);
    assertAllIn(['Fail the run, stop a session or retry a launch because a pane did not open'], section(run, 'Never'));
  });

  test('AC-9: run reads the watch value with the other two from the last line of task-state.mts command, and stops on watch-setting-bad', () => {
    const settings = flat(step(run, 1));
    assertAllIn(['`watch-setting-bad`', 'task-state command: <command> (<source>); approvals: <approvals> (<source>); watch: <watch> (<source>)', '`<watch>`', '`run.watch`: default `off`'], settings);
  });

  test('AC-9: the plan step 9 sits after the report, so it never starts a session or touches a record', () => {
    assertAllIn(['nothing here starts a session or changes a record'], flat(step(run, 9)));
    assert.ok(run.indexOf('8. **Check and report.**') < run.indexOf('9. **Watch**'));
    assert.ok(run.indexOf('7. **Start each task') < run.indexOf('9. **Watch**'));
  });

  test('AC-9: open and close stay out of allowed-tools: only stream and detect are in it, and SKILL.md says the host asks for open --summary too', () => {
    const skill = read(SKILL);
    const allowed = frontMatter(skill)['allowed-tools']!;
    assert.deepEqual([...allowed.matchAll(/task-watch\.mts" ([a-z]+)/g)].map((match) => match[1]).sort(), ['detect', 'stream']);
    assertAllIn(['`open --summary`', 'the host asks for it too'], flat(skill));
  });
});

describe('every place that quotes the last line of `command` quotes the watch item too (REQ-1)', () => {
  test('each workflow, SKILL.md and formats.md that holds the approvals item holds the watch item after it', () => {
    const texts: [string, string][] = [['SKILL.md', read(SKILL)], ['formats.md', read(FORMATS)], ...WORKFLOW_NAMES.map((name): [string, string] => [name, workflow(name)])];
    let seen = 0;
    for (const [name, body] of texts) {
      subtest(name, () => {
        for (const found of flat(body).matchAll(/approvals: <approvals> \(<source>\)(.{0,40})/g)) {
          seen += 1;
          assert.ok(found[1]!.startsWith('; watch: <watch> (<source>)'), `${name}: ${found[0]}`);
        }
      });
    }
    assert.ok(seen >= 5, `${seen} places quote the line`);
  });

  test('SKILL.md lists run.watch among the personal settings, in the table, the paragraph and the command section, and keeps the front of the line', () => {
    const skill = read(SKILL);
    const settings = flat(section(skill, 'Project settings'));
    assertAllIn(['`run.watch` (default `off`; personal file)', '`run.command`, `run.approvals` and `run.watch` are personal', '`off` (watch)', 'never from `.nexus/task.yaml`'], settings);
    const command = flat(section(skill, 'The Claude Code command'));
    assertAllIn(['watch: <watch> (<source>)', '`watch-setting-bad`', 'watch: summary (personal file)', 'The front of the line, up to the approvals, is what it was before `watch` existed'], command);
  });
});

describe('the exit-1 lists of the stages that read `command` hold watch-setting-bad (REQ-2)', () => {
  test('every workflow that lists approvals-bad as an exit of the command check lists watch-setting-bad too', () => {
    let seen = 0;
    for (const name of WORKFLOW_NAMES) {
      const text = flat(workflow(name));
      if (!text.includes('approvals-bad')) continue;
      seen += 1;
      subtest(name, () => assertIn('watch-setting-bad', text));
    }
    assert.ok(seen >= 4, `${seen} workflows list the exits`);
    assertAllIn(['`watch-setting-bad`'], flat(step(workflow('sync'), 1)));
  });
});

describe('setup asks for run.watch with the other personal settings; the templates and the schemas hold it (REQ-12; AC-10)', () => {
  const setup = workflow('setup');
  const local = readJson(LOCAL_SCHEMA);
  const committed = readJson(SCHEMA);
  const checkLocal = (value: unknown): string[] => schemaErrors(value, local, local);
  const checkCommitted = (value: unknown): string[] => schemaErrors(value, committed, committed);

  test('AC-10: step 3 asks for run.watch with three options, off recommended and first, and says it is personal', () => {
    const ask = flat(step(setup, 3));
    const watch = ask.slice(ask.indexOf('**Watch after start**'), ask.indexOf('**Permission mode**'));
    assertAllIn(['`run.watch`', 'personal file', 'not committed', 'three options', '`off` (recommended) first', '`summary`', '`panes`', '--watch <off|summary|panes>', 'typing in a pane goes straight into that session',
      'read-only pane', 'may ask once more before it runs `open`'], watch);
    assert.ok(watch.indexOf('`off`') < watch.indexOf('`summary`') && watch.indexOf('`summary`') < watch.indexOf('`panes`'), 'off, summary, panes in that order');
    assertAllIn(['At most eight questions'], ask);
  });

  test('AC-10: it writes run.watch only to the personal file, builds both files from their templates, and checks it with the script', () => {
    assertAllIn(['`run.command`, `run.approvals` and `run.watch`, nothing else', 'and no `run.command`, `run.approvals` or `run.watch`'], flat(step(setup, 4)));
    assertAllIn(['`watch-setting-bad`', 'watch: <watch> (<source>)'], flat(step(setup, 5)));
    assertAllIn(['watch: <watch> (<source>)', '`watch-setting-bad`', '`auto`, `attended` and `off`'], flat(step(setup, 7)));
    assertAllIn(['`run.watch` other than `off` in `.nexus/task.yaml` is `setting-committed`'], flat(step(setup, 1)));
    assertAllIn(['Write any file other than `.nexus/task.yaml` and `.nexus/.local/task.yaml`'], section(setup, 'Never'));
  });

  test('AC-10: the personal schema holds run.watch as off, summary or panes (default off) and refuses any other value', () => {
    const watch = local.properties.run.properties.watch;
    assert.equal(watch.default, 'off');
    assert.deepEqual([...watch.enum], ['off', 'summary', 'panes']);
    for (const value of ['off', 'summary', 'panes']) subtest(value, () => assert.deepEqual(checkLocal({ schema_version: 1, run: { watch: value } }), []));
    for (const value of ['loud', 'Panes', '', true, null, 1]) subtest(JSON.stringify(value), () => assert.ok(checkLocal({ schema_version: 1, run: { watch: value } }).length > 0));
    assertAllIn(['--watch', 'never issue text', 'personal setting', 'watch-setting-bad'], flat(watch.description) + ' ' + flat(local.description));
  });

  test('AC-10: the committed schema allows only the default off, the committed template ships no run.watch, and the personal template ships off with the three values', () => {
    const watch = committed.properties.run.properties.watch;
    assert.equal(watch.const, 'off');
    assertAllIn(['personal file only', '.nexus/.local/task.yaml', 'setting-committed'], watch.description);
    assert.deepEqual(checkCommitted({ schema_version: 1, run: { watch: 'off' } }), []);
    for (const value of ['summary', 'panes', 'loud']) subtest(value, () => assert.ok(checkCommitted({ schema_version: 1, run: { watch: value } }).length > 0));
    assert.equal(parseSettings(read(TEMPLATE)).run.watch, undefined);
    assert.equal(parseSettings(read(LOCAL_TEMPLATE)).run.watch, 'off');
    assertAllIn(['off | summary | panes', '--watch <value>', 'typing goes straight into that session'], read(LOCAL_TEMPLATE));
    assert.deepEqual(checkLocal(parseSettings(read(LOCAL_TEMPLATE))), []);
  });
});

describe('watch.md, formats.md, the READMEs and the changelog say what `open --summary` is and how it closes (REQ-4, REQ-8)', () => {
  test('watch.md names open --summary, its one pane, and how to close it: watch close, or close --summary', () => {
    const watch = flat(workflow('watch'));
    assertAllIn(['--wait', 'resolves a relative `--agents`', 'a snapshot', 'ends with `;`'], watch);
    assertAllIn(['`node <this script> stream <task_dir> --agents <file> --project <project> --wait [<number>...]`'], watch);
    const own = watch.slice(watch.indexOf('Also give the user the same command'), watch.indexOf('Also give the user the same command') + 400);
    assertAllIn(['with the real paths made absolute', 'may start in another folder'], own);
    assertAllIn(['--summary --host <host>', 'ONE pane', "this script's own `stream` mode", 'takes no `--command`', 'already-open: summary', 'open-failed: summary (<host>)', 'records nothing',
      'it needs no typing notice', 'reads nothing from the keyboard'], watch);
    assertAllIn(['[--summary | <number>...]', 'the summary pane too', 'with task numbers the summary pane is left alone', '`--summary` (with no numbers) closes the summary pane only'], watch);
  });

  test('formats.md documents the open --summary row, the close --summary row and the summary entry of watch.json', () => {
    const formats = read(FORMATS);
    assertAllIn(['`open <task_dir> --agents <file> --summary [--host <host>] [--project <dir>] [<number>...]`', 'ONE pane', 'It takes no `--command`', 'without a shell', 'already-open: summary',
      'open-failed: summary (<host>)', 'no recorded summary pane', 'stream <task_dir> --agents <file> --project <project> --wait [<number>...]', '`imported`, `running` and `needs-input`', 'named once', '--once \\| --wait', '`following: task-<number>`', 'ends with `;`', '"kind": "summary"', '| `kind` |', 'a `task` or `session` on a summary entry'], formats);
  });

  test('SKILL.md says what watch.json holds: the kind of a summary entry, which has no task or session', () => {
    const privacy = flat(section(read(SKILL), 'Privacy'));
    assertAllIn(['`watch.json` holds only the host, the pane id, the host\'s scope', '`kind`', '`summary`', 'a summary entry has no task or session', 'the task number and the session id of an attach pane'], privacy);
  });

  test('the script header shows the summary pane command with --wait', () => {
    const header = read(repoPath('skills', 'nexus-task', 'scripts', 'task-watch.mts')).split('\n').slice(0, 60).join(' ').replace(/\s+/g, ' ').replace(/\/\/ ?/g, '');
    assertAllIn(['stream <task_dir> --agents <file> --project <project> --wait [<number>...]'], header);
  });

  test('formats.md lists the fields of `command --json`, with watch and watch_source', () => {
    const formats = read(FORMATS);
    const json = formats.slice(formats.indexOf('command ... --json`'));
    assertAllIn(['`command`', '`source`', '`approvals`', '`approvals_source`', '`watch`', '`watch_source`', '`problems`'], json.slice(0, 1500));
  });

  test('the three READMEs and the changelog say what run.watch does, in one place each', () => {
    for (const [file, words] of [['README.md', ['`run.watch`', '`summary`', '`panes`', '`--watch <value>`']], ['README.ko.md', ['`run.watch`', '`summary`', '`panes`', '`--watch <값>`']],
      ['README.ja.md', ['`run.watch`', '`summary`', '`panes`', '`--watch <値>`']]] as const) {
      subtest(file, () => {
        const text = read(repoPath(file));
        assertAllIn(words, text);
        assert.equal([...text.matchAll(/`run\.watch`（?\(?/g)].length, 1, 'one sentence about run.watch');
      });
    }
    assertAllIn(['합니다'], read(repoPath('README.ko.md')).split('`run.watch`')[1]!.slice(0, 400));
    assertAllIn(['ます'], read(repoPath('README.ja.md')).split('`run.watch`')[1]!.slice(0, 400));
    const section = read(repoPath('CHANGELOG.md')).split(/\n(?=## )/).find((part) => part.startsWith('## ') && part.includes('`run.watch`'));
    assert.ok(section, 'no changelog section names run.watch');
    assert.match(section!.split('\n')[0]!, /^## (Unreleased|\d+\.\d+\.\d+ — \d{4}-\d{2}-\d{2})$/);
    const unreleased = section!;
    assertAllIn(['`run.watch`', '`watch-setting-bad`', 'Watch after start:', 'open --summary', 'close --summary', '"kind": "summary"', 'stream --wait', 'when `--host` names the host'], unreleased);
  });
});
