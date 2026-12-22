// Tests for `open --summary` of the task pack's watch script (skills/nexus-task/scripts/task-watch.mts), SPEC-20261222-task-run-watch: one read-only pane that runs the script's own `stream` mode, its record in watch.json, and how close treats it (AC-4 to AC-7).
// No test here starts a real pane or terminal: `tmux` and `rex` are the fakes of tests/fixtures/task-watch/bin, put alone on PATH
// (the real tmux, on an isolated server, is in task-watch-summary-tmux.test.mts).
// Run: scripts/run-tests --only task-watch

import assert from 'node:assert/strict';
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tmuxAdapter } from '../skills/nexus-task/scripts/task-watch-host-tmux.mts';
import { commandOf, ISO, removeWorlds, SCRIPT, TMUX_ENV, World } from './fixtures/task-watch/world.mts';
import { after as afterAll, describe, test } from 'node:test';

import { windowsSkip } from './helpers/platform.mts';

const FAKES = windowsSkip('posix-feature', 'the fake host programs are scripts that need the executable bit on PATH');

afterAll(removeWorlds);

/** The command a summary pane runs: the Node, this script, `stream`, the task folder, the agents file and the project, and `--wait` (the sessions may not have a transcript yet). */
const summaryCommand = (world: World, ...numbers: string[]): string[] => [process.execPath, SCRIPT, 'stream', world.taskDir, '--agents', world.agents, '--project', world.project, '--wait', ...numbers];

describe('open --summary: one pane that runs stream (REQ-4, REQ-6; AC-4)', { skip: FAKES }, () => {
  for (const host of ['tmux', 'rex']) {
    test(`AC-4: ${host} gets one host call whose command is the Node, the script, stream, the task folder, the agents file and the project, and watch.json holds one summary entry`, async () => {
      const world = new World();
      world.install(host);
      world.addRecord(8);
      world.addRecord(9);
      const result = await world.openSummary(host, [], TMUX_ENV);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      const opens = world.calls('open');
      assert.equal(opens.length, 1, 'one pane for the summary, not one for each session');
      assert.deepEqual(commandOf(opens[0]!.args), summaryCommand(world));
      const panes = world.watch()!.panes;
      assert.equal(panes.length, 1);
      const entry = panes[0]!;
      assert.equal(entry.kind, 'summary');
      assert.equal(entry.host, host);
      assert.equal(entry.task, undefined);
      assert.equal(entry.session, undefined);
      assert.ok(entry.pane.length > 0);
      assert.match(entry.opened, ISO);
      assert.match(result.stdout, new RegExp(`^opened: summary \\(${host} ${entry.pane}\\)$`, 'm'));
    });
  }

  test('task numbers after the options go to the stream command, and no --command is needed (nor accepted)', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    world.addRecord(9);
    const result = await world.openSummary('tmux', ['9', '8'], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(commandOf(world.calls('open')[0]!.args), summaryCommand(world, '8', '9'));
    const withCommand = await world.openSummary('tmux', ['--command', 'claude'], TMUX_ENV);
    assert.equal(withCommand.status, 2, withCommand.stdout);
    assert.match(withCommand.stderr, /--command/);
    assert.equal(world.calls('open').length, 1);
  });

  test('tmux is told the socket, starts no shell, and rex starts the command directly with --shell=none', async () => {
    const world = new World();
    world.install('tmux', 'rex');
    world.addRecord(8);
    assert.equal((await world.openSummary('tmux', [], TMUX_ENV)).status, 0);
    assert.equal(world.calls('open')[0]!.socket, '/tmp/tmux-501/default');
    const other = new World();
    other.install('rex');
    other.addRecord(8);
    assert.equal((await other.openSummary('rex')).status, 0);
    const args = other.calls('open')[0]!.args;
    const before = args.slice(0, args.indexOf('--'));
    assert.ok(before.includes('--shell=none'), args.join(' '));
    assert.ok(before.includes('task-summary'), 'the block has a label of its own');
  });

  test('a folder or project name with spaces and shell characters reaches the host as single arguments', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    // The agents file is the only value of the command that the caller names freely: it is passed whole, never split or quoted.
    const odd = join(world.dir, 'agents $(touch x); "q" file.json');
    writeFileSync(odd, '[]\n');
    const result = await world.run(['open', world.taskDir, '--agents', odd, '--project', world.project, '--host', 'tmux', '--summary'], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const command = commandOf(world.calls('open')[0]!.args);
    assert.equal(command[command.indexOf('--agents') + 1], odd);
    assert.equal(command.length, 9);
  });
});

describe('open --summary: a relative --agents is resolved against the current folder and the pane gets the absolute path', { skip: FAKES }, () => {
  test('a relative agents file works, and the command of the pane holds the absolute path of it', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    cpSync(world.agents, join(world.project, 'rel-agents.json'));
    const result = await world.run(['open', world.taskDir, '--agents', 'rel-agents.json', '--project', world.project, '--host', 'tmux', '--summary'], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const command = commandOf(world.calls('open')[0]!.args);
    assert.equal(command[command.indexOf('--agents') + 1], join(world.project, 'rel-agents.json'));
    assert.ok(command.every((word) => !word.startsWith('rel-') && word !== 'rel-agents.json'), 'no relative path reaches the pane');
  });

  test('the command shape of workflows/run.md, with the default relative task folder and the cwd at the project, opens the pane', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    world.addRecord(9);
    // `open <task_dir> --agents <task_dir>/.cache/agents.json --summary --host <host> --project <project> <number>...`, with task_dir = .nexus/.local/task
    mkdirSync(join(world.taskDir, '.cache'), { recursive: true });
    cpSync(world.agents, join(world.taskDir, '.cache', 'agents.json'));
    const relative = '.nexus/.local/task';
    const result = await world.run(['open', relative, '--agents', `${relative}/.cache/agents.json`, '--summary', '--host', 'tmux', '--project', world.project, '8', '9'], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(commandOf(world.calls('open')[0]!.args), [process.execPath, SCRIPT, 'stream', world.taskDir, '--agents', join(world.taskDir, '.cache', 'agents.json'), '--project', world.project, '--wait', '8', '9']);
    assert.equal(world.watch()!.panes.length, 1);
  });
});

describe('open --summary: what is refused before any host call (REQ-6)', { skip: FAKES }, () => {
  test('a missing agents file, a folder and a link are refused and nothing is opened', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const link = join(world.dir, 'agents-link.json');
    symlinkSync(world.agents, link);
    symlinkSync(world.agents, join(world.project, 'agents-link.json'));
    for (const [why, agents] of [['missing', join(world.dir, 'nope.json')], ['a relative one that is missing', 'nope.json'], ['a folder', world.dir], ['a link', link], ['a relative link', 'agents-link.json']] as const) {
      const result = await world.run(['open', world.taskDir, '--agents', agents, '--project', world.project, '--host', 'tmux', '--summary'], TMUX_ENV);
      assert.equal(result.status === 0, false, `${why} was accepted`);
      assert.ok(result.status === 1 || result.status === 2, `${why}: exit ${result.status}`);
    }
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch(), null);
  });

  test('a task folder outside <project>/.nexus/.local/ is task-dir-bad (exit 1) and nothing is opened', async () => {
    const world = new World();
    world.install('tmux');
    const result = await world.run(['open', world.project, '--agents', world.agents, '--project', world.project, '--host', 'tmux', '--summary'], TMUX_ENV);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^task-dir-bad: /m);
    assert.deepEqual(world.calls(), []);
  });

  test('no host is no-host (exit 1), and --summary with no tmux variables and no rex opens nothing', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const result = await world.run(['open', world.taskDir, '--agents', world.agents, '--project', world.project, '--summary']);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^no-host: /m);
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch(), null);
  });
});

describe('tmux reads an argument that ends with `;` as a command separator, so no pane is opened for one', { skip: FAKES }, () => {
  test('the summary pane: an agents file whose name ends with ; is open-failed with a clear detail, no host call and nothing recorded', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const odd = join(world.dir, 'agents;');
    writeFileSync(odd, '[]\n');
    const result = await world.run(['open', world.taskDir, '--agents', odd, '--project', world.project, '--host', 'tmux', '--summary'], TMUX_ENV);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /^open-failed: summary \(tmux\)$/m);
    assert.match(result.stdout, /^ {2}detail: .*ends with ;/m);
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch(), null);
  });

  test('the adapter refuses any argument that ends with ; (attach panes too), and starts no tmux program', async () => {
    const calls: string[][] = [];
    const ctx = { env: { TMUX: '/tmp/tmux-501/default,4242,0', TMUX_PANE: '%7' }, run: async (_file: string, args: string[]) => { calls.push(args); return { code: 0, stdout: '%9\n', stderr: '', spawnError: null }; } };
    for (const argv of [['claude', 'attach', 'abc;'], ['/x/node', '/x/task-watch.mts', 'stream', '/p/q;'], ['claude;', 'attach', 'abc']]) {
      const refused = await tmuxAdapter.open(ctx, { label: 'task-1', argv, info: {} });
      assert.equal(refused.ok, false, argv.join(' '));
      assert.match((refused as { why: string }).why, /ends with ;/);
    }
    assert.deepEqual(calls, []);
    const fine = await tmuxAdapter.open(ctx, { label: 'task-1', argv: ['claude', 'attach', 'a;b'], info: {} });
    assert.equal(fine.ok, true, 'a ; inside an argument is not a separator');
    assert.equal(calls.length, 1);
  });
});

describe('open --summary: a failing host records nothing (REQ-5; AC-5)', { skip: FAKES }, () => {
  for (const host of ['tmux', 'rex']) {
    test(`AC-5: ${host} fails: open-failed: summary (${host}), exit 1, and watch.json is as it was`, async () => {
      const world = new World();
      world.install(host);
      world.addRecord(8);
      world.addRecord(9);
      assert.equal((await world.open(host, ['8'], TMUX_ENV)).status, 0);
      const before = world.watch();
      const result = await world.openSummary(host, [], { ...TMUX_ENV, FAKE_FAIL_OPEN: '2' });
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stdout, new RegExp(`^open-failed: summary \\(${host}\\)$`, 'm'));
      assert.deepEqual(world.watch(), before);
      assert.equal(world.calls('open').length, 2);
    });
  }

  test('AC-5: with no watch.json before, none is made', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const result = await world.openSummary('tmux', [], { ...TMUX_ENV, FAKE_FAIL_OPEN: '1' });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^open-failed: summary \(tmux\)$/m);
    assert.equal(world.watch(), null);
  });

  test('a pane that may be open but whose id could not be read is open-failed, says it is not recorded, and records nothing', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const result = await world.openSummary('tmux', [], { ...TMUX_ENV, FAKE_NO_ID: '1' });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^open-failed: summary \(tmux\)$/m);
    assert.match(result.stdout, /^ {2}detail: pane may be open, not recorded/m);
    assert.equal(world.watch(), null);
  });
});

describe('open --summary: a second run opens nothing (REQ-7; AC-6)', { skip: FAKES }, () => {
  for (const host of ['tmux', 'rex']) {
    test(`AC-6: ${host}: already-open: summary, and the fake host records no new call`, async () => {
      const world = new World();
      world.install(host);
      world.addRecord(8);
      assert.equal((await world.openSummary(host, [], TMUX_ENV)).status, 0);
      const calls = world.calls().length;
      const before = world.watch();
      const again = await world.openSummary(host, [], TMUX_ENV);
      assert.equal(again.status, 0, again.stdout);
      assert.match(again.stdout, /^already-open: summary\b/m);
      assert.equal(world.calls().length, calls, 'no call of the fake host at all');
      assert.deepEqual(world.watch(), before);
    });
  }

  test('a summary recorded for the other host does not stop a pane for this host, and session panes do not count as a summary', async () => {
    const world = new World();
    world.install('tmux', 'rex');
    world.addRecord(8);
    assert.equal((await world.open('tmux', ['8'], TMUX_ENV)).status, 0);
    assert.equal((await world.openSummary('rex')).status, 0);
    const result = await world.openSummary('tmux', [], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout);
    assert.match(result.stdout, /^opened: summary \(tmux /m);
    assert.deepEqual(world.watch()!.panes.map((pane) => [pane.host, pane.kind ?? 'session']), [['tmux', 'session'], ['rex', 'summary'], ['tmux', 'summary']]);
  });
});

describe('close and a summary pane (REQ-8; AC-7)', { skip: FAKES }, () => {
  const summary = (host: string, pane: string, extra: object = {}): object => ({ host, kind: 'summary', pane, opened: '2026-12-22T10:00:00.000Z', ...extra });
  const session = (host: string, task: number, pane: string, extra: object = {}): object => ({ host, task, session: `s${task}`, pane, opened: '2026-12-22T10:00:00.000Z', ...extra });

  for (const host of ['tmux', 'rex']) {
    test(`AC-7: ${host}: close closes the recorded summary pane through its host and removes the entry`, async () => {
      const world = new World();
      world.install(host);
      world.addRecord(8);
      assert.equal((await world.openSummary(host, [], TMUX_ENV)).status, 0);
      const pane = world.watch()!.panes[0]!.pane;
      const result = await world.close([], TMUX_ENV);
      assert.equal(result.status, 0, result.stdout);
      assert.match(result.stdout, new RegExp(`^closed: summary \\(${host} ${pane}\\)$`, 'm'));
      assert.equal(world.calls('close').length, 1);
      assert.deepEqual(world.watch()!.panes, []);
    });
  }

  test('AC-7: a summary entry naming the pane this session runs in is close-failed and stays; a tmux one of another server too', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([summary('tmux', '%7', { scope: '4242' }), summary('tmux', '%101', { scope: '9999' }), summary('tmux', '%102')]);
    const result = await world.close([], TMUX_ENV);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^close-failed: summary \(tmux %7\)$/m);
    assert.match(result.stdout, /^close-failed: summary \(tmux %101\)$/m);
    assert.match(result.stdout, /^close-failed: summary \(tmux %102\)$/m);
    assert.deepEqual(world.calls(), []);
    assert.deepEqual(world.watch()!.panes.map((pane) => pane.pane), ['%7', '%101', '%102']);
  });

  test('AC-7: Rex: a summary block that is the one this session runs in is close-failed and stays', async () => {
    const world = new World();
    world.install('rex');
    world.writeWatch([summary('rex', 'block:mine-2', { scope: 'session:0aa1-fake' }), summary('rex', 'block:new-1', { scope: 'session:0aa1-fake' })]);
    const result = await world.close([], { REX_BLOCK: 'block:mine-2' });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^close-failed: summary \(rex block:mine-2\)$/m);
    assert.deepEqual(world.calls('close').map((call) => JSON.parse(call.args[5]!).block_id), ['block:new-1']);
    assert.deepEqual(world.watch()!.panes.map((pane) => pane.pane), ['block:mine-2']);
  });

  test('a summary pane that is gone is `gone` and its entry is removed', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([summary('tmux', '%101', { scope: '4242' })]);
    const result = await world.close([], { ...TMUX_ENV, FAKE_MISSING: '%101' });
    assert.equal(result.status, 0, result.stdout);
    assert.match(result.stdout, /^gone: summary \(tmux %101\)$/m);
    assert.deepEqual(world.watch()!.panes, []);
  });

  test('close with task numbers leaves the summary pane alone; close --summary closes the summary pane only; close with no argument closes all', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([session('tmux', 8, '%101', { scope: '4242' }), summary('tmux', '%102', { scope: '4242' }), session('tmux', 9, '%103', { scope: '4242' })]);
    const numbered = await world.close(['8'], TMUX_ENV);
    assert.equal(numbered.status, 0, numbered.stdout);
    assert.deepEqual(world.calls('close').map((call) => call.args[2]), ['%101']);
    assert.deepEqual(world.watch()!.panes.map((pane) => pane.pane), ['%102', '%103']);
    const only = await world.close(['--summary'], TMUX_ENV);
    assert.equal(only.status, 0, only.stdout);
    assert.match(only.stdout, /^closed: summary \(tmux %102\)$/m);
    assert.deepEqual(world.calls('close').map((call) => call.args[2]), ['%101', '%102']);
    assert.deepEqual(world.watch()!.panes.map((pane) => pane.pane), ['%103']);
    const none = await world.close(['--summary'], TMUX_ENV);
    assert.equal(none.status, 0, none.stdout);
    assert.match(none.stdout, /no recorded summary pane/);
    world.writeWatch([session('tmux', 8, '%101', { scope: '4242' }), summary('tmux', '%102', { scope: '4242' })]);
    const all = await world.close([], TMUX_ENV);
    assert.equal(all.status, 0, all.stdout);
    assert.deepEqual(world.watch()!.panes, []);
  });

  test('close --summary with task numbers is bad input (exit 2) and closes nothing', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([summary('tmux', '%102', { scope: '4242' })]);
    const result = await world.close(['--summary', '8'], TMUX_ENV);
    assert.equal(result.status, 2, result.stdout);
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch()!.panes.length, 1);
  });
});

describe('watch.json is read strictly: a summary entry is `kind: "summary"` with no task or session, and the old form still reads', { skip: FAKES }, () => {
  const entry = { host: 'tmux', kind: 'summary', pane: '%101', scope: '4242', opened: '2026-12-22T10:00:00.000Z' };

  test('a summary entry that has a task or a session, an unknown kind, an unknown field or a bad pane is watch-bad and nothing reaches a host', async () => {
    const bad: [string, object][] = [
      ['a task', { ...entry, task: 8 }],
      ['a session', { ...entry, session: 's8' }],
      ['an unknown kind', { ...entry, kind: 'other' }],
      ['an unknown field', { ...entry, extra: 1 }],
      ['a pane that is no pane', { ...entry, pane: 'abc; rm' }],
      ['a kind that is not a string', { ...entry, kind: 3 }],
    ];
    for (const [why, one] of bad) {
      const world = new World();
      world.install('tmux');
      world.writeWatch([one]);
      const result = await world.close([], TMUX_ENV);
      assert.equal(result.status, 1, `${why}: ${result.stdout}`);
      assert.match(result.stdout, /^watch-bad: /m, why);
      assert.deepEqual(world.calls(), [], why);
      const opened = await world.openSummary('tmux', [], TMUX_ENV);
      assert.equal(opened.status, 1, why);
      assert.match(opened.stdout, /^watch-bad: /m, why);
      assert.deepEqual(world.calls(), [], why);
    }
  });

  test('an entry with no kind (the form of the first watch stage) still reads and still needs a task and a session', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([{ host: 'tmux', task: 8, session: 's8', pane: '%101', scope: '4242', opened: '2026-12-22T10:00:00.000Z' }]);
    const closed = await world.close([], TMUX_ENV);
    assert.equal(closed.status, 0, closed.stdout);
    assert.match(closed.stdout, /^closed: task-8 \(tmux %101\)$/m);
    world.writeWatch([{ host: 'tmux', pane: '%101', scope: '4242', opened: '2026-12-22T10:00:00.000Z' }]);
    const bare = await world.close([], TMUX_ENV);
    assert.equal(bare.status, 1);
    assert.match(bare.stdout, /^watch-bad: /m);
  });
});
