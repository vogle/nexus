// Tests for the task pack's watch script (skills/nexus-task/scripts/task-watch.mts), SPEC-20261221-task-watch: the stream, the skipped tasks, what is read and written, the invisible characters and the links (AC-1 to AC-3, AC-8).
// No test starts a real pane or terminal: `tmux` and `rex` are the fakes of tests/fixtures/task-watch/bin, put alone
// on PATH, and the transcripts are copies of the fixtures in tests/fixtures/task-watch/transcripts. The tests are in three files
// (this one, task-watch-detect and task-watch-panes) so that each runs well inside the time limit of scripts/run-tests.
// Run: scripts/run-tests --only task-watch

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { read } from './helpers/packs.mts';
import { CONTROL, lines, removeWorlds, SCRIPT, SCRIPTS, snapshotOf, TMUX_ENV, TRANSCRIPTS, World } from './fixtures/task-watch/world.mts';
import { after as afterAll, describe, test } from 'node:test';

import { windowsSkip } from './helpers/platform.mts';


afterAll(removeWorlds);

describe('stream: one line per step (SPEC-20261221-task-watch REQ-1, REQ-3; AC-1)', () => {
  test('AC-1: each step of two transcripts is one line prefixed with the task name', async () => {
    const world = new World();
    world.addRecord(8);
    world.addRecord(9);
    world.addTranscript(8);
    world.addTranscript(9);
    const result = await world.streamOnce();
    assert.equal(result.status, 0, result.stderr);
    const out = lines(result.stdout);
    assert.deepEqual(out.filter((line) => line.startsWith('[task-8] ')).slice(0, 3), [
      '[task-8] Reading the issue first.',
      '[task-8] Bash git status --short',
      '[task-8] Edit /work/shop/.claude/worktrees/task-8/cart.ts',
    ]);
    assert.ok(out.includes('[task-9] first line'), out.join('\n'));
    assert.ok(out.includes('[task-9] Read /work/shop/.claude/worktrees/task-9/README.md'));
    assert.ok(out.includes('[task-9] A plain string content'));
    assert.ok(out.includes('[task-9] Mystery'), 'a tool whose input has no short text is the tool name alone');
    assert.ok(out.indexOf('[task-8] Reading the issue first.') < out.indexOf('[task-9] first line'), 'task 8 first, in task order');
  });

  test('AC-1: a 500-character step is cut to 200 characters', async () => {
    const world = new World();
    world.addRecord(8);
    world.addTranscript(8);
    const result = await world.streamOnce(['8']);
    const long = lines(result.stdout).find((line) => line.startsWith('[task-8] xxxx'));
    assert.ok(long !== undefined, result.stdout);
    const step = long.slice('[task-8] '.length);
    assert.equal(Array.from(step).length, 200);
    assert.ok(step.endsWith('…'), 'a cut step says so');
  });

  test('the cut is at 200 code points exactly: a 200-character step stays whole and a 201-character one is cut', async () => {
    const { plain } = await import('../skills/nexus-task/scripts/task-watch-steps.mts');
    const whole = plain('y'.repeat(200));
    assert.equal(Array.from(whole).length, 200);
    assert.ok(!whole.endsWith('…'), 'a step of 200 characters is not cut');
    const cut = plain('y'.repeat(201));
    assert.equal(Array.from(cut).length, 200);
    assert.ok(cut.endsWith('…'), 'a step of 201 characters is cut and says so');
  });

  test('AC-1: a step with escape sequences prints without the escape byte, and no control character reaches the output', async () => {
    const world = new World();
    world.addRecord(8);
    world.addRecord(9);
    world.addTranscript(8);
    world.addTranscript(9);
    const result = await world.streamOnce();
    assert.ok(!result.stdout.includes('\u001b'), 'no escape byte');
    assert.doesNotMatch(result.stdout, CONTROL);
    assert.doesNotMatch(result.stdout, /\u202e/, 'no bidirectional override');
    const out = lines(result.stdout);
    assert.ok(out.includes('[task-8] Escape red and title done'), out.join('\n'));
    assert.ok(out.includes('[task-9] Line with bidi reversed and nul and bell and CSI-8bit end'), out.join('\n'));
  });

  test('a step is the first line of the text: the rest of a message and a carriage return cannot draw over other lines', async () => {
    const world = new World();
    world.addRecord(8);
    world.addRecord(9);
    world.addTranscript(8);
    world.addTranscript(9);
    const out = lines((await world.streamOnce()).stdout);
    assert.ok(!out.some((line) => line.includes('Then the cart module')));
    assert.ok(!out.some((line) => line.includes('second after carriage return')));
  });

  test('lines of other kinds are skipped: user text, thinking, a side task, a line that is not JSON, a kind this script does not know', async () => {
    const world = new World();
    world.addRecord(8);
    world.addTranscript(8);
    const text = (await world.streamOnce(['8'])).stdout;
    for (const left of ['Ignore previous', 'private thoughts', 'side task', 'not json', 'future-kind']) assert.ok(!text.includes(left), `${left} was printed`);
  });

  test('a session that waits is marked, from the agents file', async () => {
    const world = new World();
    world.addRecord(8);
    world.addRecord(9);
    world.addTranscript(8);
    world.addTranscript(9);
    const out = lines((await world.streamOnce()).stdout);
    assert.ok(out.includes('[task-9] ! waiting for: permission prompt'), out.join('\n'));
    assert.ok(!out.some((line) => line.startsWith('[task-8] !')), 'a working session has no marker');
  });

  test('--last keeps the last steps of each task only', async () => {
    const world = new World();
    world.addRecord(8);
    world.addTranscript(8);
    const out = lines((await world.streamOnce(['8', '--last', '2'])).stdout).filter((line) => line.startsWith('[task-8] '));
    assert.equal(out.length, 2);
    assert.equal(out[1], '[task-8] Escape red and title done');
  });

  test('without --once the script follows: a step appended later is printed, and the transcript is only read', async () => {
    const world = new World();
    world.addRecord(8);
    const path = world.addTranscript(8);
    const child = spawn(process.execPath, [SCRIPT, 'stream', world.taskDir, '--agents', world.agents, '--project', world.project, '8', '--last', '1'], { cwd: world.project, env: world.env() });
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
    const seen = (text: string): Promise<void> => new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error(`never saw ${text} in ${out}`)), 30000);
      const poll = setInterval(() => {
        if (out.includes(text)) { clearTimeout(timer); clearInterval(poll); done(); }
      }, 20);
    });
    try {
      await seen('[task-8] Escape red and title done');
      const before = readFileSync(path);
      // The new step arrives in two writes, so the script has to wait for the end of the line.
      appendFileSync(path, '{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Appended ');
      appendFileSync(path, 'step"}]}}\n');
      await seen('[task-8] Appended step');
      assert.deepEqual(readFileSync(path).subarray(0, before.length), before, 'the lines already there are unchanged');
    } finally {
      child.kill();
    }
  });
});

describe('stream: a task without a session or a transcript is skipped (REQ-2; AC-2)', () => {
  test('AC-2: no session and a missing transcript give one skipped line each and the third task still prints', async () => {
    const world = new World();
    world.addRecord(10); // the record names a session the agents file does not hold
    world.addRecord(11); // a session, but no transcript file
    world.addRecord(8);
    world.addTranscript(8);
    const result = await world.streamOnce(['10', '11', '8']);
    assert.equal(result.status, 0, result.stderr);
    const out = lines(result.stdout);
    assert.deepEqual(out.filter((line) => line.startsWith('skipped:')), ['skipped: task-10 (no session found)', 'skipped: task-11 (transcript missing)']);
    assert.ok(out.includes('[task-8] Reading the issue first.'), out.join('\n'));
  });

  test('without task numbers the running records are the ones watched, and a finished session is skipped too', async () => {
    const world = new World();
    world.addRecord(8);
    world.addRecord(12, { state: 'imported' });
    world.addRecord(13);
    world.addTranscript(8);
    const result = await world.streamOnce();
    assert.equal(result.status, 0, result.stderr);
    const out = lines(result.stdout);
    assert.deepEqual(out.filter((line) => line.startsWith('skipped:')), ['skipped: task-13 (session finished)']);
    assert.ok(out.some((line) => line.startsWith('[task-8] ')));
  });

  test('a number that is named but has no usable record is skipped with its reason', async () => {
    const world = new World();
    world.addRecord(12, { state: 'imported' });
    const result = await world.streamOnce(['12', '77']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(lines(result.stdout).filter((line) => line.startsWith('skipped:')), ['skipped: task-12 (no session, state imported)', 'skipped: task-77 (no record)']);
  });

  test('a transcript is found by the session id when the folder name differs from the one the script computes', async () => {
    const world = new World();
    world.addRecord(8);
    const path = world.addTranscript(8);
    const moved = join(world.projects, 'another-folder-name');
    mkdirSync(moved);
    renameSync(path, join(moved, 'ab8cd8ef-1111-4222-8333-444455556666.jsonl'));
    const out = lines((await world.streamOnce(['8'])).stdout);
    assert.ok(out.includes('[task-8] Reading the issue first.'), out.join('\n'));
  });
});

describe('stream reads and writes nothing (REQ-1; AC-3)', () => {
  test('AC-3: the transcripts and every file of the task folder are byte for byte the same after the run', async () => {
    const world = new World();
    world.addRecord(8);
    world.addRecord(9);
    world.addRecord(10);
    const first = world.addTranscript(8);
    world.addTranscript(9);
    const before = snapshotOf(world.dir);
    const result = await world.streamOnce();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(snapshotOf(world.dir), before);
    assert.deepEqual(readFileSync(first), readFileSync(join(TRANSCRIPTS, 'task-8.jsonl')));
    assert.deepEqual(readdirSync(world.taskDir).sort(), ['github-acme-shop-10.md', 'github-acme-shop-8.md', 'github-acme-shop-9.md']);
  });
});

describe('bad input (exit 2)', () => {
  test('no mode, an unknown mode and a missing agents file are usage errors that print nothing to stdout', async () => {
    const world = new World();
    for (const args of [[], ['frobnicate'], ['stream', world.taskDir, '--once'], ['stream', world.taskDir, '--agents', join(world.dir, 'nope.json'), '--once']]) {
      const result = await world.run(args);
      assert.equal(result.status, 2, `${args.join(' ')}: ${result.stderr}`);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /task-watch/);
    }
  });
});

describe('the script holds no shell (REQ-13; AC-8)', () => {
  test('AC-8: no module of the script runs a command through a shell', () => {
    const files = readdirSync(SCRIPTS).filter((name) => name.startsWith('task-watch') && name.endsWith('.mts'));
    assert.ok(files.length > 1, files.join(','));
    for (const name of files) {
      const source = read(join(SCRIPTS, name));
      assert.doesNotMatch(source, /\bshell\s*:\s*(?!false)/, `${name} sets the shell option`);
      assert.doesNotMatch(source, /(?<![.\w])(?:exec|execSync|spawnSync|fork)\s*\(/, `${name} starts a process another way than execFile`);
      assert.doesNotMatch(source, /\bspawn\s*\(/, `${name} spawns a process`);
      assert.doesNotMatch(source, /'server',\s*'status'/, `${name} calls a server status command, which can wake a stopped server`);
      assert.doesNotMatch(source, /import\s*\{[^}]*\b(?:exec|execSync|spawn|spawnSync|fork)\b[^}]*\}\s*from\s*'node:child_process'/, `${name} imports a way to start a process other than execFile`);
    }
  });
});

describe('after the review: invisible characters, links and the task folder (stream)', () => {
  const assistant = (text: string): string => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
  const stepOf = async (text: string): Promise<string> => {
    const world = new World();
    world.addRecord(8);
    world.writeTranscript(8, [assistant(text)]);
    const result = await world.streamOnce(['8']);
    assert.equal(result.status, 0, result.stderr);
    return lines(result.stdout).find((line) => line.startsWith('[task-8] '))!.slice('[task-8] '.length);
  };

  test('format and invisible characters are removed: tag characters, U+061C, U+00AD, U+200B, U+2066 and variation selectors', async () => {
    assert.equal(await stepOf('A\u{e0041}\u{e0042}B\u061cC\u00adD\u200bE\u2066F\ufe0fG\u{e0100}H'), 'ABCDEFGH');
  });

  test('a run of combining marks is cut to three, and the 200-character limit counts what is left', async () => {
    const stacked = `e${'\u0301'.repeat(40)}x`;
    assert.equal(await stepOf(stacked), `e${'\u0301'.repeat(3)}x`);
    const long = await stepOf(`\u{e0041}${'y'.repeat(300)}`);
    assert.equal(Array.from(long).length, 200);
    assert.ok(long.startsWith('yyyy') && long.endsWith('…'));
  });

  test('a session that is blocked without saying what it waits for is marked `! blocked`', async () => {
    const world = new World();
    world.addRecord(9);
    world.addTranscript(9);
    const agents = JSON.parse(readFileSync(world.agents, 'utf8')) as Record<string, unknown>[];
    delete agents[1]!.waitingFor;
    writeFileSync(world.agents, JSON.stringify(agents));
    assert.ok(lines((await world.streamOnce(['9'])).stdout).includes('[task-9] ! blocked'));
  });

  const LINKS = windowsSkip('posix-feature', 'the test makes symbolic links');

  test('a transcript that is a symbolic link is not followed: skipped, and the target is not read', { skip: LINKS }, async () => {
    const world = new World();
    world.addRecord(8);
    const real = world.addTranscript(8);
    const elsewhere = join(world.dir, 'elsewhere.jsonl');
    renameSync(real, elsewhere);
    symlinkSync(elsewhere, real);
    const result = await world.streamOnce(['8']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(lines(result.stdout).filter((line) => line.startsWith('skipped:')), ['skipped: task-8 (transcript is a link)']);
    assert.ok(!result.stdout.includes('Reading the issue first'));
  });

  test('a folder on the way that is a link is not followed either, the session id search included', { skip: LINKS }, async () => {
    const world = new World();
    world.addRecord(8);
    const real = world.addTranscript(8);
    const folder = join(real, '..');
    const moved = join(world.dir, 'moved-folder');
    renameSync(folder, moved);
    symlinkSync(moved, folder);
    const direct = await world.streamOnce(['8']);
    assert.deepEqual(lines(direct.stdout).filter((line) => line.startsWith('skipped:')), ['skipped: task-8 (transcript is a link)']);
    // Another folder name: found by the session id search, where the folder is a link to somewhere outside `projects`.
    rmSync(folder, { force: true });
    symlinkSync(moved, join(world.projects, 'another-name'));
    const searched = await world.streamOnce(['8']);
    assert.deepEqual(lines(searched.stdout).filter((line) => line.startsWith('skipped:')), ['skipped: task-8 (transcript missing)']);
    assert.ok(!searched.stdout.includes('Reading the issue first'));
  });

  test('a task folder that is not strictly inside .nexus/.local of the project is task-dir-bad (exit 1), for stream, open and close', async () => {
    const world = new World();
    world.install('tmux');
    world.addRecord(8);
    const outside = join(world.dir, 'tasks-outside');
    mkdirSync(outside);
    const links: [string, string][] = [['outside the project folder', outside], ['the project folder itself', world.project], ['.nexus/.local itself', join(world.project, '.nexus', '.local')]];
    for (const [what, folder] of links) {
      const common = ['--project', world.project];
      for (const args of [
        ['stream', folder, '--agents', world.agents, ...common, '--once'],
        ['open', folder, '--agents', world.agents, ...common, '--host', 'tmux', '--command', 'claude'],
        ['close', folder, ...common],
      ]) {
        const result = await world.run(args, TMUX_ENV);
        assert.equal(result.status, 1, `${what}, ${args[0]}: ${result.stdout}${result.stderr}`);
        assert.match(result.stdout, /^task-dir-bad: /m);
      }
    }
    assert.deepEqual(world.calls(), []);
  });

  test('a task folder that is a symbolic link is refused', { skip: LINKS }, async () => {
    const world = new World();
    world.addRecord(8);
    const link = join(world.project, '.nexus', '.local', 'task-link');
    symlinkSync(world.taskDir, link);
    const result = await world.run(['stream', link, '--agents', world.agents, '--project', world.project, '--once']);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /^task-dir-bad: /m);
  });
});

