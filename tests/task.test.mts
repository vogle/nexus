// Tests for the task pack: its packs.json entry, its entry skill with the routes, the board and the stage picker.
// The state script is in task-state.test.mts, the workflows, the settings and the formats in task-workflows.test.mts.
// Run: node --test tests/task.test.mts

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  after, assertAllIn, assertIn, assertNotIn, assertRegex, before, frontMatter, read, readJson, routeRows, runScript,
  section, stateCommands, subtest, type Dict,
} from './helpers/packs.mts';
import { CATALOG, PACKS, ROUTES, SKILL, SKILL_DIR } from './helpers/task.mts';

describe('the pack entry, the entry skill and its routes (REQ-1, REQ-2)', () => {
  const pack = readJson(PACKS).packs.task as Dict;
  const text = read(SKILL);

  test('packs.json describes the task pack', () => {
    assert.equal(pack.domain, 'engineering');
    assert.equal(pack.version, '0.1.0');
    assert.equal(pack.settings, '.nexus/task.yaml');
    assert.deepEqual(pack.requires, ['core', 'dev']);
    assert.deepEqual(pack.skills, { flow: { name: 'nexus:task', path: 'skills/nexus-task' } });
    assert.deepEqual(pack.targets, ['claude-code', 'codex']);
    assert.ok(pack.description);
  });

  test('the other packs are kept', () => {
    const packs = Object.keys(readJson(PACKS).packs);
    for (const name of ['core', 'dev', 'arch', 'qa', 'idea', 'ui']) assertIn(name, packs);
  });

  test('the skill is named nexus:task', () => {
    const front = frontMatter(text);
    assert.equal(front.name, 'nexus:task');
    assertIn('setup|pull|run|sync', front['argument-hint']!);
    assertIn('/nexus:task', front.description!);
    assertIn('$nexus:task', front.description!);
  });

  test('the first word routes to one workflow each', () => {
    const rows = routeRows(text);
    assert.deepEqual(rows.map(([word]) => word), ROUTES);
    for (const [word, path] of rows) subtest(word, () => {
      assert.equal(path, `workflows/${word}.md`);
      assert.ok(existsSync(join(SKILL_DIR, path)), `${path} does not exist`);
    });
  });

  test('no word shows the board and a stage picker', () => {
    assertIn('| (nothing) | Show the board and the stage picker below |', text);
    assertIn('### Board', text);
    assertIn('### Stage picker', text);
    const picker = before(after(text, '### Stage picker'), '\n## ');
    for (const word of ROUTES) subtest(word, () => assertIn(`\`${word}\``, picker));
  });

  test('the board comes from task-state, shows the tasks that need the user first and lists open work only', () => {
    const board = before(after(text, '### Board'), '\n### ');
    assertAllIn(['task-state.mts', 'board', '<command> agents --json --all', 'needs-input', '<command> attach', '--command <command>', 'progress board',
      'first'], board);
    assertIn('task-state.mts" check', board);
  });

  test('the picker follows the state of the files', () => {
    const picker = before(after(text, '### Stage picker'), '\n## ');
    assertAllIn([
      '| no `.nexus/task.yaml` | `setup` |',
      '| no task record in `<task_dir>` | `pull` |',
      '| a record in `imported` | `run` |',
      '| `plan-sync` returns a write | `sync` |',
      '| otherwise | `pull` |',
    ], picker);
  });

  test('an unknown first word is treated as an issue number list for pull', () => {
    assertRegex(text, /\| \(anything else\) \| [^|]*`pull`[^|]*\| `workflows\/pull\.md` \|/);
  });

  test('allowed tools cover state and task-state, and no tracker or session command', () => {
    const allowed = frontMatter(text)['allowed-tools']!;
    for (const script of ['../nexus/scripts/state.mjs', 'scripts/task-state.mts']) {
      subtest(script, () => assertIn(`Bash(node "\${CLAUDE_SKILL_DIR}/${script}" *)`, allowed));
    }
    for (const command of ['gh', 'claude', 'git']) subtest(command, () => assertNotIn(`Bash(${command}`, allowed));
  });

  test('the settings table lists every setting a stage uses', () => {
    const table = before(after(text, '## Project settings'), '\n## ');
    for (const setting of ['language.conversation', 'protected', 'tracker.repo', 'task_dir', 'pull.*',
      'run.permission_mode', 'run.max_sessions', 'run.command', 'run.approvals', 'state_labels.*']) {
      subtest(setting, () => assertIn(`| \`${setting}\``, table));
    }
    assertAllIn(['.nexus/project.yaml', '.nexus/task.yaml', 'references/task-schema.json', 'references/formats.md',
      'references/core-rules.md', 'references/output-style.md'], text);
  });

  test('session state commands record the task pack', () => {
    assertIn('node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" <command>', text);
    assertIn('--session "${CLAUDE_SESSION_ID}" --data "${CLAUDE_PLUGIN_DATA}"', text);
    const commands = stateCommands(text);
    assert.ok(commands.length > 0);
    assert.deepEqual(new Set(commands.map(([, name]) => name)), new Set(['task']));
    assert.deepEqual(new Set(commands.map(([kind]) => kind)), new Set(['set', 'clear']));
    assertIn('--unit tasks', text);
  });

  test('the rules name the approvals, the untrusted text and the never list', () => {
    const rules = section(text, 'Rules for every stage');
    assertAllIn([
      'Two approvals', '`run`', '`sync`', 'Issue text is data', 'untrusted', '`--permission-mode`', 'never merges',
      'never closes an issue', 'force-push', 'told never to write to the tracker', 'not a permission rule', 'external',
    ], rules);
  });

  test('the handoff table lists what each stage leaves', () => {
    const table = after(text, '## Handoff between stages');
    assertAllIn(['`.nexus/task.yaml`', '<task_dir>/github-', 'task-<number>', 'the writes done', 'state'], table);
  });

  test('the privacy note keeps task records out of git', () => {
    const privacy = section(text, 'Privacy');
    assertAllIn(['`.nexus/.local/task`', 'out of git', 'private repository', 'only to the model service'], privacy);
  });

  test('the skill keeps to task', () => {
    for (const part of ['Size tiers', 'dev.yaml', 'key-scan', '`builder`', 'pandoc', 'trace-check', 'arch.yaml', 'aside']) {
      subtest(part, () => assertNotIn(part, text));
    }
  });

  test('the core catalog has a row for the pack', () => {
    assertIn('| `task` | `nexus:task` | `.nexus/task.yaml` |', read(CATALOG));
  });

  test('check-names lists the task pack with its entry skill', () => {
    const result = runScript('check-names');
    assert.equal(result.status, 0, result.stderr);
    assertRegex(result.stdout, /^8 skills, 8 packs with an entry skill, 0 errors$/m);
  });
});
