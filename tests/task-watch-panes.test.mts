// Tests for the task pack's watch script (skills/nexus-task/scripts/task-watch.mts), SPEC-20261221-task-watch: open with each host, the review's cases for opening and recording, and the pane this session runs in (AC-5, AC-9, AC-11).
// No test starts a real pane or terminal: `tmux` and `rex` are the fakes of tests/fixtures/task-watch/bin, put alone
// on PATH, and the transcripts are copies of the fixtures in tests/fixtures/task-watch/transcripts. The tests are in three files
// (this one, task-watch-detect and task-watch-panes) so that each runs well inside the time limit of scripts/run-tests.
// Run: scripts/run-tests --only task-watch

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

import { commandOf, removeWorlds, TMUX_ENV, World } from './fixtures/task-watch/world.mts';
import { after as afterAll, describe, test } from 'node:test';

import { windowsSkip } from './helpers/platform.mts';

/** The pid of a process that has ended: no process of this machine has it now. */
const deadPid = (): number => spawnSync(process.execPath, ['-e', '0']).pid;

const FAKES = windowsSkip('posix-feature', 'the fake host programs are scripts that need the executable bit on PATH');

afterAll(removeWorlds);

describe('open with each host (REQ-5; AC-5)', { skip: FAKES }, () => {
  for (const host of ['tmux', 'rex']) {
    test(`AC-5: ${host} starts one pane per running session whose command is exactly \`<command> attach <id>\`, and watch.json lists each`, async () => {
      const world = new World();
      world.install(host);
      world.addRecord(8);
      world.addRecord(9);
      const result = await world.open(host, [], TMUX_ENV);
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.deepEqual(world.calls('open').map((call) => commandOf(call.args).join(' ')), ['claude attach ab8cd8ef1', 'claude attach ab9cd9ef2']);
      const panes = world.watch()!.panes;
      assert.deepEqual(panes.map((pane) => [pane.host, pane.task, pane.session]), [[host, 8, 'ab8cd8ef1'], [host, 9, 'ab9cd9ef2']]);
      assert.equal(new Set(panes.map((pane) => pane.pane)).size, 2, 'each pane has an id of its own');
      for (const pane of panes) assert.ok(pane.pane.length > 0);
    });
  }

});

describe('after the review: opening and recording (tmux scope, no id, the lock, the write)', { skip: FAKES }, () => {
  test('tmux needs the server pid of $TMUX: without it nothing is opened, and a recorded tmux pane with no scope is not closed', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const result = await world.open('tmux', [], { TMUX: 'no-pid-here' });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^open-failed: task-8 \(tmux\)$/m);
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch(), null);
    world.writeWatch([{ host: 'tmux', task: 8, session: 's8', pane: '%101', opened: '2026-12-21T10:00:00.000Z' }]);
    const closed = await world.close([], TMUX_ENV);
    assert.equal(closed.status, 1);
    assert.match(closed.stdout, /^close-failed: task-8 \(tmux %101\)$/m);
    assert.deepEqual(world.calls(), []);
    assert.equal(world.watch()!.panes.length, 1);
  });

  for (const host of ['tmux', 'rex']) {
    test(`${host}: a pane that may be open but whose id could not be read is open-failed and says it is not recorded`, async () => {
      const world = new World();
      world.install(host);
      world.addRecord(8);
      const result = await world.open(host, [], { ...TMUX_ENV, FAKE_NO_ID: '1' });
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stdout, new RegExp(`^open-failed: task-8 \\(${host}\\)$`, 'm'));
      assert.match(result.stdout, /^ {2}detail: pane may be open, not recorded/m);
      assert.equal(world.watch(), null);
    });
  }

  test('Rex starts the command directly, with --shell=none', async () => {
    const world = new World();
    world.install('rex');
    world.addRecord(8);
    assert.equal((await world.open('rex')).status, 0);
    const args = world.calls('open')[0]!.args;
    assert.ok(args.slice(0, args.indexOf('--')).includes('--shell=none'), args.join(' '));
  });

  test('a lock whose process is alive is respected, however old it is; a fresh lock with no readable process too', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const lock = join(world.taskDir, 'watch.json.lock');
    writeFileSync(lock, `${process.pid} tester-token\n`);
    const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
    utimesSync(lock, old, old);
    const held = await world.open('tmux', [], TMUX_ENV);
    assert.equal(held.status, 1);
    assert.match(held.stdout, /^watch-locked: /m);
    assert.deepEqual(world.calls(), []);
    assert.match(readFileSync(lock, 'utf8'), /tester-token/, 'the lock is left alone');
    writeFileSync(lock, 'garbage\n');
    const unreadable = await world.close([], TMUX_ENV);
    assert.equal(unreadable.status, 1);
    assert.match(unreadable.stdout, /^watch-locked: /m);
  });

  test('a lock whose process is gone is taken over, and the lock is removed when the run ends', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const lock = join(world.taskDir, 'watch.json.lock');
    writeFileSync(lock, `${deadPid()} dead-run\n`);
    const result = await world.open('tmux', [], TMUX_ENV);
    assert.equal(result.status, 0, result.stdout);
    assert.equal(existsSync(lock), false, 'the lock is removed when the run ends');
    assert.deepEqual(readdirSync(world.taskDir).filter((name) => name.includes('lock') || name.includes('stale')), [], 'nothing of the takeover is left');
    assert.equal(world.watch()!.panes.length, 1);
    // A lock that cannot be read and is older than the bound is the leftover of a run that was killed while it wrote it.
    writeFileSync(lock, 'garbage\n');
    const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
    utimesSync(lock, old, old);
    assert.equal((await world.close([], TMUX_ENV)).status, 0);
  });

  test('the end of a run removes only its own lock: a lock another run put in its place stays', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const lock = join(world.taskDir, 'watch.json.lock');
    const result = await world.open('tmux', [], { ...TMUX_ENV, FAKE_STEAL_LOCK: lock });
    assert.equal(result.status, 0, result.stdout);
    assert.equal(readFileSync(lock, 'utf8'), '999999 other-run\n');
  });

  test('a watch.json that cannot be written is watch-write-failed (exit 1), names the pane that was just opened, and tries no more', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    world.addRecord(9);
    const result = await world.open('tmux', [], { ...TMUX_ENV, FAKE_BREAK_WATCH: join(world.taskDir, 'watch.json') });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^watch-write-failed: task-8 \(tmux %101\)/m);
    assert.equal(world.calls('open').length, 1, 'no second pane');
    assert.equal(existsSync(join(world.taskDir, 'watch.json.lock')), false);
  });
});

describe('after the review: close never closes the pane this session runs in', { skip: FAKES }, () => {
  const entry = (host: string, task: number, pane: string, extra: object = {}): object => ({ host, task, session: `s${task}`, pane, opened: '2026-12-21T10:00:00.000Z', ...extra });

  test('tmux: the pane of $TMUX_PANE', async () => {
    const world = new World();
    world.install('tmux');
    world.writeWatch([entry('tmux', 8, '%7', { scope: '4242' }), entry('tmux', 9, '%101', { scope: '4242' })]);
    const result = await world.close([], TMUX_ENV);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^close-failed: task-8 \(tmux %7\)$/m);
    assert.deepEqual(world.calls('close').map((call) => call.args[2]), ['%101']);
    assert.deepEqual(world.watch()!.panes.map((pane) => pane.pane), ['%7']);
  });

  test('Rex: the block `rex whoami` and $REX_BLOCK name', async () => {
    const world = new World();
    world.install('rex');
    world.writeWatch([entry('rex', 8, 'block:0cc3-main', { scope: 'session:0aa1-fake' }), entry('rex', 9, 'block:mine-2', { scope: 'session:0aa1-fake' }), entry('rex', 11, 'block:new-1', { scope: 'session:0aa1-fake' })]);
    const result = await world.close([], { REX_BLOCK: 'block:mine-2' });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /^close-failed: task-8 \(rex block:0cc3-main\)$/m);
    assert.match(result.stdout, /^close-failed: task-9 \(rex block:mine-2\)$/m);
    assert.deepEqual(world.calls('close').map((call) => JSON.parse(call.args[5]!).block_id), ['block:new-1']);
    assert.deepEqual(world.watch()!.panes.map((pane) => pane.pane), ['block:0cc3-main', 'block:mine-2']);
  });

});


/** The real `tmux` on PATH, or null: the one test that uses it (AC-11) runs on an isolated server of its own. */
const realTmux = (): string | null => {
  for (const folder of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const candidate = join(folder, 'tmux');
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // not in this folder
    }
  }
  return null;
};
const TMUX_FOUND = realTmux();
const REAL_TMUX = windowsSkip('posix-feature', 'tmux needs a Unix socket, and the stand-in command needs the executable bit') || (TMUX_FOUND === null ? 'tmux is not installed on PATH' : false);

describe('AC-11: the real tmux, on an isolated server (REQ-5, REQ-7)', { skip: REAL_TMUX }, () => {
  test('open creates one pane that runs the command, close kills that pane only, and the other panes stay', async (t) => {
    const tmux = TMUX_FOUND!;
    // A short folder of its own for the socket (a Unix socket path is limited to about a hundred characters); the user's tmux is
    // never reached: the server is named with -L and lives in this folder.
    const scratch = realpathSync(mkdtempSync(join('/tmp', 'nxw-')));
    const name = `nexus-watch-test-${process.pid}`;
    const environment: NodeJS.ProcessEnv = { ...process.env, TMUX_TMPDIR: scratch };
    delete environment.TMUX;
    delete environment.TMUX_PANE;
    const own = (...args: string[]) => spawnSync(tmux, ['-L', name, ...args], { env: environment, encoding: 'utf8' });
    t.after(() => {
      own('kill-server');
      rmSync(scratch, { recursive: true, force: true });
    });
    const started = own('-f', '/dev/null', 'new-session', '-d', '-x', '200', '-y', '50');
    assert.equal(started.status, 0, started.stderr);
    const panes = (): string[] => own('list-panes', '-a', '-F', '#{pane_id}').stdout.split('\n').filter(Boolean);
    const [first] = panes();
    assert.ok(first !== undefined && /^%[0-9]+$/.test(first), `the first pane of the isolated server: ${first}`);
    // The environment a session inside this server would have: $TMUX names the socket, the server pid and the session.
    const info = own('display-message', '-p', '-t', first, '#{socket_path},#{pid},#{session_id}').stdout.trim().split(',');
    const inside = { TMUX: `${info[0]},${info[1]},0`, TMUX_PANE: first };
    // A second pane of the test: the script must leave it alone.
    const second = own('split-window', '-d', '-P', '-F', '#{pane_id}', '-t', first).stdout.trim();
    assert.deepEqual(panes().sort(), [first, second].sort());

    // The stand-in for `<command>`: an executable outside the project that sleeps, whatever it is asked to attach to.
    const stand = join(scratch, 'sleeper');
    writeFileSync(stand, '#!/bin/sh\nexec /bin/sleep 300\n');
    chmodSync(stand, 0o755);

    const world = new World();
    world.addRecord(8);
    // The script gets the real tmux on PATH and no TMUX_TMPDIR: it reaches the isolated server only through the socket in $TMUX.
    const env = { ...inside, PATH: dirname(tmux) };
    const opened = await world.run(['open', world.taskDir, '--agents', world.agents, '--project', world.project, '--host', 'tmux', '--command', stand, '8'], env);
    assert.equal(opened.status, 0, opened.stdout + opened.stderr);
    const watch = world.watch()!;
    assert.equal(watch.panes.length, 1);
    const recorded = watch.panes[0]!;
    assert.equal(recorded.host, 'tmux');
    assert.equal(recorded.scope, info[1], 'the pid of the isolated server is recorded');
    assert.equal(panes().length, 3, `one new pane: ${panes().join(' ')}`);
    assert.ok(panes().includes(recorded.pane), 'watch.json holds the id of the pane that exists');
    assert.ok(![first, second].includes(recorded.pane));
    const startCommand = own('display-message', '-p', '-t', recorded.pane, '#{pane_start_command}').stdout;
    assert.match(startCommand, /sleeper/);
    assert.match(startCommand, /attach/);
    assert.match(startCommand, /ab8cd8ef1/);

    const closed = await world.run(['close', world.taskDir, '--project', world.project], env);
    assert.equal(closed.status, 0, closed.stdout + closed.stderr);
    assert.match(closed.stdout, /^closed: task-8 \(tmux %[0-9]+\)$/m);
    assert.deepEqual(panes().sort(), [first, second].sort(), 'the new pane is gone and the other two stay');
    assert.deepEqual(world.watch()!.panes, []);

    // A second close finds nothing recorded; a pane that is gone is `gone` and its entry is removed.
    world.writeWatch([{ ...recorded }]);
    const again = await world.run(['close', world.taskDir, '--project', world.project], env);
    assert.equal(again.status, 0, again.stdout);
    assert.match(again.stdout, /^gone: task-8 /m);
    assert.deepEqual(panes().sort(), [first, second].sort());
  });
});
