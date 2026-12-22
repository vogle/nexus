// The real tmux, on an isolated server, for `open --summary` of the task pack's watch script (SPEC-20261222-task-run-watch, AC-8):
// one pane that runs `task-watch.mts stream`, prints a `[task-8]` line from a fixture transcript, and is the only pane `close` removes.
// The server is named with -L and lives in a socket folder of its own, so the user's tmux is never reached; it is killed and its
// folder removed at the end. Skipped, with the reason, where tmux is not installed or on Windows.
// Run: scripts/run-tests --only task-watch

import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

import { removeWorlds, World } from './fixtures/task-watch/world.mts';
import { after as afterAll, describe, test, type TestContext } from 'node:test';

import { windowsSkip } from './helpers/platform.mts';

afterAll(removeWorlds);

/** The real `tmux` on PATH, or null. */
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
const REAL_TMUX = windowsSkip('posix-feature', 'tmux needs a Unix socket, and the pane command needs the executable bit') || (TMUX_FOUND === null ? 'tmux is not installed on PATH' : false);

/** The most times the pane is read before the test gives up: work is counted, not seconds. */
const MOST_READS = 400;

type Isolated = { own: (...args: string[]) => SpawnSyncReturns<string>; panes: () => string[]; first: string; second: string; env: Record<string, string>; pid: string };

/** An isolated tmux server of its own (named with -L, in a socket folder of its own) with two panes, killed and removed when the test ends. */
function isolatedServer(t: TestContext): Isolated {
  const tmux = TMUX_FOUND!;
  // A short folder of its own for the socket (a Unix socket path is limited to about a hundred characters).
  const scratch = realpathSync(mkdtempSync(join('/tmp', 'nxs-')));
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
  const info = own('display-message', '-p', '-t', first, '#{socket_path},#{pid},#{session_id}').stdout.trim().split(',');
  // A second pane of the test: close must leave it alone.
  const second = own('split-window', '-d', '-P', '-F', '#{pane_id}', '-t', first).stdout.trim();
  assert.deepEqual(panes().sort(), [first, second].sort());
  // The script gets the real tmux on PATH and no TMUX_TMPDIR: it reaches the isolated server only through the socket in $TMUX.
  const env = { TMUX: `${info[0]},${info[1]},0`, TMUX_PANE: first, PATH: dirname(tmux) };
  return { own, panes, first, second, env, pid: info[1]! };
}

/** Reads the pane until the line is there, a bounded number of times: work is counted, not seconds. */
async function screenWith(server: Isolated, pane: string, line: string): Promise<string> {
  let screen = '';
  for (let read = 0; read < MOST_READS && !screen.includes(line); read += 1) {
    screen = server.own('capture-pane', '-p', '-t', pane).stdout;
    if (!screen.includes(line)) await new Promise((done) => setTimeout(done, 25));
  }
  return screen;
}

describe('AC-8: the real tmux, on an isolated server (REQ-4, REQ-8)', { skip: REAL_TMUX }, () => {
  test('open --summary creates one pane that runs task-watch.mts stream and prints a [task-8] line, and close removes only that pane', async (t) => {
    const server = isolatedServer(t);
    const world = new World();
    world.addRecord(8);
    world.addTranscript(8);
    // The pane gets the environment of the tmux server, not of the script that opened it: tell the server where the fixture transcripts are.
    assert.equal(server.own('set-environment', '-g', 'NEXUS_TASK_WATCH_PROJECTS', world.projects).status, 0);

    const opened = await world.run(['open', world.taskDir, '--agents', world.agents, '--project', world.project, '--host', 'tmux', '--summary'], server.env);
    assert.equal(opened.status, 0, opened.stdout + opened.stderr);
    const watch = world.watch()!;
    assert.equal(watch.panes.length, 1);
    const recorded = watch.panes[0]!;
    assert.equal(recorded.kind, 'summary');
    assert.equal(recorded.host, 'tmux');
    assert.equal(recorded.scope, server.pid, 'the pid of the isolated server is recorded');
    assert.equal(server.panes().length, 3, `one new pane: ${server.panes().join(' ')}`);
    assert.ok(server.panes().includes(recorded.pane), 'watch.json holds the id of the pane that exists');
    assert.ok(![server.first, server.second].includes(recorded.pane));
    const startCommand = server.own('display-message', '-p', '-t', recorded.pane, '#{pane_start_command}').stdout;
    assert.match(startCommand, /task-watch\.mts/);
    assert.match(startCommand, /stream/);

    const screen = await screenWith(server, recorded.pane, '[task-8] Reading the issue first.');
    assert.match(screen, /^\[task-8\] /m, `the summary pane printed no [task-8] line: ${JSON.stringify(screen.slice(0, 300))}`);
    assert.ok(screen.includes('[task-8] Reading the issue first.'), screen);

    const closed = await world.run(['close', world.taskDir, '--project', world.project], server.env);
    assert.equal(closed.status, 0, closed.stdout + closed.stderr);
    assert.match(closed.stdout, /^closed: summary \(tmux %[0-9]+\)$/m);
    assert.deepEqual(server.panes().sort(), [server.first, server.second].sort(), 'the summary pane is gone and the other two stay');
    assert.deepEqual(world.watch()!.panes, []);
  });

  test('a transcript written after the pane opened is followed: the pane stays open, and the [task-8] line shows once the file is there', async (t) => {
    const server = isolatedServer(t);
    const world = new World();
    world.addRecord(8);
    assert.equal(server.own('set-environment', '-g', 'NEXUS_TASK_WATCH_PROJECTS', world.projects).status, 0);
    assert.equal(server.own('set-environment', '-g', 'NEXUS_TASK_WATCH_POLL_MS', '50').status, 0);

    // No transcript yet, as right after `run` has started a session.
    const opened = await world.run(['open', world.taskDir, '--agents', world.agents, '--project', world.project, '--host', 'tmux', '--summary', '8'], server.env);
    assert.equal(opened.status, 0, opened.stdout + opened.stderr);
    const pane = world.watch()!.panes[0]!.pane;
    const first = await screenWith(server, pane, 'skipped: task-8 (transcript missing)');
    assert.ok(first.includes('skipped: task-8 (transcript missing)'), first);
    assert.ok(server.panes().includes(pane), 'the pane is still open: the stream waits');

    world.addTranscript(8);
    const screen = await screenWith(server, pane, '[task-8] Reading the issue first.');
    assert.ok(screen.includes('following: task-8'), screen);
    assert.ok(screen.includes('[task-8] Reading the issue first.'), screen);
    assert.ok(server.panes().includes(pane));

    const closed = await world.run(['close', world.taskDir, '--summary', '--project', world.project], server.env);
    assert.equal(closed.status, 0, closed.stdout + closed.stderr);
    assert.deepEqual(server.panes().sort(), [server.first, server.second].sort());
  });
});
