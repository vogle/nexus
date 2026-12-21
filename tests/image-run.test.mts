// Tests for the image pack's script (skills/nexus-image/scripts/image-run.mts): SPEC-20261221-image-pack, AC-1 to AC-8.
// No test calls a real engine: `codex` and `agy` are the fakes of tests/fixtures/image/bin, put alone on PATH, and the
// API engines talk to a fake HTTP server on 127.0.0.1 (both in tests/fixtures/image/world.mts).
// Run: scripts/run-tests --only image-run

import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after as afterAll, describe, test } from 'node:test';

import { parseJob } from '../skills/nexus-image/scripts/image-run.mts';
import { DEFAULT_TIMEOUT_S, MAX_TIMEOUT_S } from '../skills/nexus-image/scripts/image-locations.mts';
import { acknowledged, PERSONAL_FILE } from '../skills/nexus-image/scripts/image-personal.mts';
import { read } from './helpers/packs.mts';
import { runProgram, type Run } from './helpers/scripts.mts';
import { windowsSkip } from './helpers/platform.mts';
import {
  ACK, geminiAnswer, JPG_BYTES, openAiAnswer, PNG_BYTES, projectWith, REAL_GIT, removeWorlds, SCRIPTS, sidecar, withApi, World,
  type FakeApi,
} from './fixtures/image/world.mts';

const FAKES = windowsSkip('posix-feature', 'the fake engines are scripts that need the executable bit on PATH');

afterAll(removeWorlds);

describe('the script holds no shell (SPEC-20261221-image-pack REQ-10)', () => {
  test('no module of the script runs a command through a shell', () => {
    const files = readdirSync(SCRIPTS).filter((name) => name.endsWith('.mts'));
    assert.ok(files.length > 0);
    for (const name of files) {
      const source = read(join(SCRIPTS, name));
      assert.doesNotMatch(source, /\bshell\s*:\s*(?!false)/, `${name} sets the shell option`);
      assert.doesNotMatch(source, /(?<![.\w])(?:exec|execSync|spawnSync|fork)\s*\(/, `${name} starts a process another way than execFile or spawn of an argument array`);
      assert.doesNotMatch(source, /\bspawn\s*\([^)]*shell/, `${name} spawns with a shell`);
      assert.doesNotMatch(source, /import\s*\{[^}]*\b(?:exec|execSync|spawnSync|fork)\b[^}]*\}\s*from\s*'node:child_process'/, `${name} imports a way to start a process other than execFile`);
    }
  });
});

describe('versioned names and the sidecar (REQ-3, REQ-4; AC-3, AC-1)', { skip: FAKES }, () => {
  test('SPEC-20261221-image-pack AC-3: a second run saves icon-v2.png and icon.png stays byte for byte', async () => {
    const world = new World();
    world.install('codex');
    const first = await world.make('codex', 'a red circle', [], { FAKE_IMAGE_TAG: 'first' });
    assert.equal(first.status, 0, first.stderr);
    const before = readFileSync(world.out('icon.png'));
    assert.equal(before.includes('tag:first'), true);

    const second = await world.make('codex', 'a blue square', [], { FAKE_IMAGE_TAG: 'second' });
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(world.outFiles(), ['icon-v2.png', 'icon-v2.png.json', 'icon.png', 'icon.png.json']);
    assert.deepEqual(readFileSync(world.out('icon.png')), before);
    assert.equal(readFileSync(world.out('icon-v2.png')).includes('tag:second'), true);
    assert.equal(sidecar(world.out('icon-v2.png')).prompt, 'a blue square');
    assert.equal(sidecar(world.out('icon.png')).prompt, 'a red circle');

    const third = await world.make('codex', 'a green star', [], { FAKE_IMAGE_TAG: 'third' });
    assert.equal(third.status, 0, third.stderr);
    assert.ok(world.outFiles().includes('icon-v3.png'), world.outFiles().join(','));
  });

  test('a sidecar without its image does not let the name be taken over: the next free name skips it', async () => {
    const world = new World();
    world.install('codex');
    mkdirSync(world.out(), { recursive: true });
    writeFileSync(world.out('icon.png.json'), '{"note":"left by hand"}');
    const result = await world.make('codex', 'a lamp');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(world.out('icon.png.json'), 'utf8'), '{"note":"left by hand"}');
    assert.ok(world.outFiles().includes('icon-v2.png'), world.outFiles().join(','));
  });

  test('REQ-4: the sidecar holds the prompt, the engine, the model (unknown here), the source path, the time and the format', async () => {
    const world = new World();
    world.install('codex');
    const result = await world.make('codex', 'a small boat\nat dawn');
    assert.equal(result.status, 0, result.stderr);
    const info = sidecar(world.out('icon.png'));
    assert.equal(info.prompt, 'a small boat\nat dawn');
    assert.equal(info.engine, 'codex');
    assert.equal(info.model, 'unknown');
    assert.equal(info.format, 'png');
    assert.equal(info.file, 'icon.png');
    assert.match(String(info.source), /generated_images/);
    assert.ok(String(info.source).startsWith(world.codexHome), String(info.source));
    assert.ok(existsSync(String(info.source)), 'the source file is the one Codex saved');
    assert.ok(Math.abs(Date.parse(String(info.time)) - Date.now()) < 60_000, String(info.time));
    assert.match(result.stdout, new RegExp(`^saved: ${world.out('icon.png').replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}$`, 'm'));
  });
});

describe('a prompt never goes through a shell (REQ-10; AC-8)', { skip: FAKES }, () => {
  test('SPEC-20261221-image-pack AC-8: $(touch pwned), a backtick and quotes reach the engine in one argument, and nothing runs', async () => {
    const world = new World();
    world.install('codex');
    const text = '$(touch pwned) `touch pwned2` "double" \'single\' ; touch pwned3 & echo $HOME\n-- --dangerously-skip-permissions\n';
    const result = await world.make('codex', text);
    assert.equal(result.status, 0, result.stderr);
    const exec = world.calls().find((call) => call.args[0] === 'exec');
    assert.ok(exec, 'the fake codex was called with exec');
    const holders = exec.args.filter((arg) => arg.includes(text));
    assert.equal(holders.length, 1, 'the prompt is inside exactly one argument, unchanged');
    assert.equal(exec.args.includes('--dangerously-skip-permissions'), false, 'a line of the prompt is not an option');
    for (const folder of [world.project, exec.cwd]) {
      for (const name of ['pwned', 'pwned2', 'pwned3']) assert.equal(existsSync(join(folder, name)), false, `${name} was created in ${folder}`);
    }
    assert.equal(sidecar(world.out('icon.png')).prompt, text);
  });
});

describe('arguments and the output folder (usage errors exit 2)', { skip: FAKES }, () => {
  const refused = async (world: World, args: string[], needle: string): Promise<void> => {
    const result = await world.run(args);
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr.includes(needle), `${JSON.stringify(needle)} is not in: ${result.stderr}`);
    assert.deepEqual(world.outFiles(), []);
    assert.deepEqual(world.calls(), [], 'no engine was started');
  };

  test('a missing engine, prompt file, folder or name; an unknown engine; an unknown option', async () => {
    const world = new World();
    world.install('codex');
    const file = world.prompt('a cat');
    await refused(world, ['--prompt-file', file, '--out', 'o', '--name', 'n'], 'usage:');
    await refused(world, ['--engine', 'codex', '--out', 'o', '--name', 'n'], 'usage:');
    await refused(world, ['--engine', 'codex', '--prompt-file', file, '--name', 'n'], 'usage:');
    await refused(world, ['--engine', 'codex', '--prompt-file', file, '--out', 'o'], 'usage:');
    await refused(world, ['--engine', 'dalle', '--prompt-file', file, '--out', 'o', '--name', 'n'], 'unknown engine: dalle');
    await refused(world, ['--engine', 'codex', '--prompt-file', file, '--out', 'o', '--name', 'n', '--shell'], 'usage:');
  });

  test('an empty, a missing and a too long prompt file', async () => {
    const world = new World();
    world.install('codex');
    const base = ['--engine', 'codex', '--out', 'o', '--name', 'n'];
    await refused(world, [...base, '--prompt-file', world.prompt('  \n\t\n')], 'prompt-bad');
    await refused(world, [...base, '--prompt-file', join(world.dir, 'nope.txt')], 'prompt-bad');
    await refused(world, [...base, '--prompt-file', world.prompt('x'.repeat(20_001))], 'prompt-bad');
    const edge = await world.run([...base, '--prompt-file', world.prompt('x'.repeat(20_000))]);
    assert.equal(edge.status, 0, edge.stderr);
  });

  test('a name that is not a plain file name', async () => {
    const world = new World();
    world.install('codex');
    const file = world.prompt('a cat');
    for (const name of ['../x', 'a/b', 'a\\b', '.hidden', '-flag', '', 'a b', 'x'.repeat(101), 'end.']) {
      await refused(world, ['--engine', 'codex', '--prompt-file', file, '--out', 'o', `--name=${name}`], 'name-bad');
    }
    const edge = await world.run(['--engine', 'codex', '--prompt-file', file, '--out', 'o', '--name', 'x'.repeat(100)]);
    assert.equal(edge.status, 0, edge.stderr);
  });

  test('an output folder outside the project, absolute outside it, or in .git or .nexus', async () => {
    const world = new World();
    world.install('codex');
    const file = world.prompt('a cat');
    for (const out of ['../elsewhere', join(world.dir, 'elsewhere'), '.git/hooks', '.nexus/x', 'a/../../b', '.NEXUS/x', '.Git/objects', '.git./x', '.git /x', 'a/.NeXuS.', '.nexus...']) {
      await refused(world, ['--engine', 'codex', '--prompt-file', file, '--out', out, '--name', 'n'], 'out-bad');
    }
    assert.equal(existsSync(join(world.dir, 'elsewhere')), false);
  });

  test('an absolute output folder inside the project is fine', async () => {
    const world = new World();
    world.install('codex');
    const result = await world.run(['--engine', 'codex', '--prompt-file', world.prompt('a cat'), '--out', join(world.project, 'img'), '--name', 'n']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(join(world.project, 'img', 'n.png')));
  });

  test('a link in the output folder path is refused, not followed (posix)', { skip: windowsSkip('posix-feature', 'the test makes a symbolic link') }, async () => {
    const world = new World();
    world.install('codex');
    mkdirSync(join(world.dir, 'outside'));
    mkdirSync(join(world.project, 'assets'));
    symlinkSync(join(world.dir, 'outside'), join(world.project, 'assets', 'generated'));
    assert.ok(lstatSync(join(world.project, 'assets', 'generated')).isSymbolicLink());
    const result = await world.make('codex', 'a cat');
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.ok(result.stderr.includes('out-bad'), result.stderr);
    assert.deepEqual(readdirSync(join(world.dir, 'outside')), []);
  });
});

describe('the numbers of a call: --timeout, --count and the poll time', () => {
  const job = (world: World, extra: string[], env: NodeJS.ProcessEnv = {}): ReturnType<typeof parseJob> =>
    parseJob(['--engine', 'codex', '--prompt-file', world.prompt('a cat'), '--out', 'o', '--name', 'n', ...extra], env, world.project);

  test('SPEC-20261221-image-pack REQ-9: without --timeout the wait is the default, 180 seconds', () => {
    const world = new World();
    assert.equal(DEFAULT_TIMEOUT_S, 180);
    assert.equal(job(world, []).timeoutMs, DEFAULT_TIMEOUT_S * 1000);
    assert.equal(job(world, ['--timeout', '2']).timeoutMs, 2000);
  });

  test('--timeout from 1 to the maximum, --count from 1 to 100, and the poll time from 10 to 10000 pass; the next value does not (N, N+1, empty)', () => {
    const world = new World();
    assert.equal(job(world, ['--timeout', '1']).timeoutMs, 1000);
    assert.equal(job(world, ['--timeout', String(MAX_TIMEOUT_S)]).timeoutMs, MAX_TIMEOUT_S * 1000);
    assert.equal(job(world, ['--count', '1']).count, 1);
    assert.equal(job(world, ['--count', '100']).count, 100);
    assert.equal(job(world, [], { NEXUS_IMAGE_POLL_MS: '10' }).pollMs, 10);
    assert.equal(job(world, [], { NEXUS_IMAGE_POLL_MS: '10000' }).pollMs, 10_000);
    const refuses = (extra: string[], env: NodeJS.ProcessEnv = {}): void => assert.throws(() => job(world, extra, env), (error: Error & { exitCode?: number }) => error.exitCode === 2 && error.message.startsWith('usage:'));
    for (const value of ['0', String(MAX_TIMEOUT_S + 1), '', '-1', '1.5', '1e3', 'abc', ' 5']) refuses(['--timeout', value]);
    for (const value of ['0', '101', '', '-1', 'two']) refuses(['--count', value]);
    for (const value of ['9', '10001', '', 'fast']) refuses([], { NEXUS_IMAGE_POLL_MS: value });
  });
});

describe('the output folder is checked again when the image is written', { skip: FAKES }, () => {
  test('a folder swapped for a link while the engine runs is refused, and nothing is written outside (posix)', { skip: windowsSkip('posix-feature', 'the test swaps a folder for a symbolic link') }, async () => {
    const world = new World();
    world.install('codex');
    mkdirSync(world.out(), { recursive: true });
    mkdirSync(join(world.dir, 'outside'));
    const result = await world.make('codex', 'a cat', [], { FAKE_SWAP_LINK: world.out(), FAKE_SWAP_TARGET: join(world.dir, 'outside') });
    assert.equal(lstatSync(world.out()).isSymbolicLink(), true, 'the fake engine did swap the folder');
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.ok(result.stderr.startsWith('out-bad'), result.stderr);
    assert.deepEqual(readdirSync(join(world.dir, 'outside')), []);
    assert.equal(result.stdout, '');
  });

  test('a path component swapped for a link above the folder is refused the same way (posix)', { skip: windowsSkip('posix-feature', 'the test swaps a folder for a symbolic link') }, async () => {
    const world = new World();
    world.install('codex');
    mkdirSync(world.out(), { recursive: true });
    mkdirSync(join(world.dir, 'outside', 'generated'), { recursive: true });
    const result = await world.make('codex', 'a cat', [], { FAKE_SWAP_LINK: join(world.project, 'assets'), FAKE_SWAP_TARGET: join(world.dir, 'outside') });
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.ok(result.stderr.startsWith('out-bad'), result.stderr);
    assert.deepEqual(readdirSync(join(world.dir, 'outside', 'generated')), []);
  });
});

describe('engine codex (REQ-1, REQ-2, REQ-9; AC-1, AC-2)', { skip: FAKES }, () => {
  test('SPEC-20261221-image-pack AC-1: the PNG Codex saved after the run started is copied, with its sidecar', async () => {
    const world = new World();
    world.install('codex');
    // An image from an earlier run is already there; only the new one may be taken.
    const old = join(world.codexHome, 'generated_images', 'old-thread');
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, 'ig_old.png'), Buffer.from('89504e470d0a1a0a6f6c64', 'hex'));
    // Its time is in the future, so it would be the newest file and pass the time filter: only the snapshot of before the run keeps it out.
    const future = new Date(Date.now() + 3_600_000);
    utimesSync(join(old, 'ig_old.png'), future, future);

    const result = await world.make('codex', 'a lighthouse at night', [], { FAKE_IMAGE_TAG: 'fresh' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(world.outFiles(), ['icon.png', 'icon.png.json']);
    const info = sidecar(world.out('icon.png'));
    const source = readFileSync(String(info.source));
    assert.deepEqual(readFileSync(world.out('icon.png')), source, 'the copy is byte for byte what Codex saved');
    assert.equal(source.includes('tag:fresh'), true, 'it is the new image, not the old one');
    assert.equal(info.prompt, 'a lighthouse at night');
    assert.equal(info.engine, 'codex');
    const calls = world.calls().filter((call) => call.args[0] === 'exec');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0]!.args.slice(0, 2), ['exec', '--skip-git-repo-check']);
    assert.equal(calls[0]!.args.length, 3, 'exec, the one option and the prompt: nothing else is passed');
    assert.ok(calls[0]!.args[2]!.includes('image_gen'), 'the prompt asks for the built-in image tool');
    assert.notEqual(calls[0]!.cwd, world.project, 'Codex does not run in the project folder');
  });

  test('SPEC-20261221-image-pack AC-2: with no codex on PATH the script exits 1 with engine-unavailable: codex and saves nothing', async () => {
    const world = new World();
    const result = await world.make('codex', 'a cat');
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'engine-unavailable: codex');
    assert.equal(result.stdout, '');
    assert.deepEqual(world.outFiles(), []);
  });

  test('a user who is not signed in to Codex gets engine-unavailable too, and exec is never started', async () => {
    const world = new World();
    world.install('codex');
    const result = await world.make('codex', 'a cat', [], { FAKE_CODEX_SIGNED_OUT: '1' });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'engine-unavailable: codex');
    assert.deepEqual(world.outFiles(), []);
    assert.deepEqual(world.calls().map((call) => call.args[0]), ['login']);
  });

  test('Codex that fails, that saves nothing, or that hangs ends with a named error and no file', async () => {
    const world = new World();
    world.install('codex');
    const failed = await world.make('codex', 'a cat', [], { FAKE_CODEX_MODE: 'fail' });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /^engine-failed: codex \(exit 3\)\n.*something went wrong/s);

    const nothing = await world.make('codex', 'a cat', [], { FAKE_CODEX_MODE: 'nothing' });
    assert.equal(nothing.status, 1);
    assert.match(nothing.stderr, /^no-image: codex/);
    assert.ok(nothing.stderr.includes(`watched: ${join(world.codexHome, 'generated_images')}`), nothing.stderr);

    const hung = await world.make('codex', 'a cat', ['--timeout', '1'], { FAKE_CODEX_MODE: 'hang' });
    assert.equal(hung.status, 1);
    assert.equal(hung.stderr.split('\n')[0], 'timeout: codex');
    assert.ok(hung.stderr.includes(`watched: ${join(world.codexHome, 'generated_images')}`), hung.stderr);
    assert.deepEqual(world.outFiles(), []);
  });
});

describe('API engines: the confirmation and the key (REQ-5, REQ-6; AC-4, AC-5)', () => {
  test('SPEC-20261221-image-pack AC-4: openai-api without --confirmed exits 2 with confirm-needed and sends no request', () => withApi(async (api, env) => {
    const world = new World();
    const result = await world.make('openai-api', 'a fox', [], { ...env, OPENAI_API_KEY: 'sk-test-key' });
    assert.equal(result.status, 2, result.stdout + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'confirm-needed: openai-api, 1 image(s)');
    assert.equal(result.stdout, '');
    assert.equal(api.seen.length, 0, 'the fake server saw no request');
    assert.deepEqual(world.outFiles(), []);
  }));

  test('the confirmation line counts the images the request will make, for both API engines, and comes before the key check', () => withApi(async (api, env) => {
    const world = new World();
    const open = await world.make('openai-api', 'a fox', ['--count', '4'], env);
    assert.equal(open.status, 2);
    assert.equal(open.stderr.split('\n')[0], 'confirm-needed: openai-api, 4 image(s)');
    const gemini = await world.make('gemini-api', 'a fox', ['--count', '2'], env);
    assert.equal(gemini.status, 2, 'no key is set, and the confirmation is still what is asked first');
    assert.equal(gemini.stderr.split('\n')[0], 'confirm-needed: gemini-api, 2 image(s)');
    assert.equal(api.seen.length, 0);
  }));

  test('SPEC-20261221-image-pack AC-5: gemini-api --confirmed without GEMINI_API_KEY exits 1 with key-missing and sends no request', () => withApi(async (api, env) => {
    const world = new World();
    const result = await world.make('gemini-api', 'a fox', ['--confirmed'], env);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'key-missing: GEMINI_API_KEY');
    assert.equal(api.seen.length, 0);
    assert.deepEqual(world.outFiles(), []);
  }));

  test('openai-api --confirmed without OPENAI_API_KEY, or with a key of only spaces, exits 1 with key-missing: OPENAI_API_KEY', () => withApi(async (api, env) => {
    const world = new World();
    for (const more of [{}, { OPENAI_API_KEY: '' }, { OPENAI_API_KEY: '   ' }] as Record<string, string>[]) {
      const result = await world.make('openai-api', 'a fox', ['--confirmed'], { ...env, ...more });
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.equal(result.stderr.split('\n')[0], 'key-missing: OPENAI_API_KEY');
    }
    // The key of the other engine does not stand in for it.
    const other = await world.make('openai-api', 'a fox', ['--confirmed'], { ...env, GEMINI_API_KEY: 'g-key' });
    assert.equal(other.stderr.split('\n')[0], 'key-missing: OPENAI_API_KEY');
    assert.equal(api.seen.length, 0);
  }));
});

describe('API engines: the request and the saved image', () => {
  test('openai-api: one JSON POST with the model, the prompt, n 1 and the size; the image comes from data[0].b64_json', () => withApi(async (api, env) => {
    api.reply = { status: 200, body: openAiAnswer(PNG_BYTES) };
    const world = new World();
    const text = 'a fox $(touch pwned) `touch pwned2` "in a hat"';
    const result = await world.make('openai-api', text, ['--confirmed'], { ...env, OPENAI_API_KEY: 'sk-test-key' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(api.seen.length, 1);
    const request = api.seen[0]!;
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/v1/images/generations');
    assert.equal(request.headers.authorization, 'Bearer sk-test-key');
    assert.match(String(request.headers['content-type']), /^application\/json/);
    assert.deepEqual(JSON.parse(request.body), { model: 'gpt-image-2.5-sunburst', prompt: text, n: 1, size: '1024x1024' });
    assert.deepEqual(readFileSync(world.out('icon.png')), PNG_BYTES);
    const info = sidecar(world.out('icon.png'));
    assert.equal(info.engine, 'openai-api');
    assert.equal(info.model, 'gpt-image-2.5-sunburst');
    assert.equal(info.prompt, text);
    assert.equal(info.source, `${env.NEXUS_IMAGE_OPENAI_BASE_URL}/v1/images/generations`);
    for (const name of ['pwned', 'pwned2']) assert.equal(existsSync(join(world.project, name)), false);
    assert.equal((result.stdout + result.stderr).includes('sk-test-key'), false, 'the key is never printed');
    assert.equal(JSON.stringify(info).includes('sk-test-key'), false);
  }));

  test('openai-api: --model and --size change the request', () => withApi(async (api, env) => {
    api.reply = { status: 200, body: openAiAnswer(PNG_BYTES) };
    const world = new World();
    const result = await world.make('openai-api', 'a fox', ['--confirmed', '--model', 'gpt-image-9', '--size', '1536x1024'], { ...env, OPENAI_API_KEY: 'k' });
    assert.equal(result.status, 0, result.stderr);
    const sent = JSON.parse(api.seen[0]!.body) as Record<string, unknown>;
    assert.equal(sent.model, 'gpt-image-9');
    assert.equal(sent.size, '1536x1024');
    assert.equal(sidecar(world.out('icon.png')).model, 'gpt-image-9');
  }));

  test('gemini-api: a generateContent POST with the key in x-goog-api-key; the image is the inline data, saved in the format it came in', () => withApi(async (api, env) => {
    api.reply = { status: 200, body: geminiAnswer(JPG_BYTES, 'image/jpeg') };
    const world = new World();
    const result = await world.make('gemini-api', 'a fox', ['--confirmed'], { ...env, GEMINI_API_KEY: 'g-test-key' });
    assert.equal(result.status, 0, result.stderr);
    const request = api.seen[0]!;
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/v1beta/models/gemini-nano-banana-3:generateContent');
    assert.equal(request.headers['x-goog-api-key'], 'g-test-key');
    assert.equal(request.url.includes('g-test-key'), false, 'the key is in a header, never in the URL');
    const sent = JSON.parse(request.body) as { contents: { parts: { text: string }[] }[]; generationConfig: { responseModalities: string[] } };
    assert.equal(sent.contents[0]!.parts[0]!.text, 'a fox');
    assert.ok(sent.generationConfig.responseModalities.includes('IMAGE'));
    assert.deepEqual(world.outFiles(), ['icon.jpg', 'icon.jpg.json']);
    assert.deepEqual(readFileSync(world.out('icon.jpg')), JPG_BYTES);
    assert.equal(sidecar(world.out('icon.jpg')).model, 'gemini-nano-banana-3');
    assert.equal(sidecar(world.out('icon.jpg')).format, 'jpg');
  }));

  test('gemini-api: a snake_case inline_data answer is read too, and a second image of the answer is ignored', () => withApi(async (api, env) => {
    api.reply = { status: 200, body: { candidates: [{ content: { parts: [{ inline_data: { mime_type: 'image/png', data: PNG_BYTES.toString('base64') } }, { inline_data: { mime_type: 'image/png', data: JPG_BYTES.toString('base64') } }] } }] } };
    const world = new World();
    const result = await world.make('gemini-api', 'a fox', ['--confirmed', '--model', 'gemini-test.1'], { ...env, GEMINI_API_KEY: 'g' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(api.seen[0]!.url, '/v1beta/models/gemini-test.1:generateContent');
    assert.deepEqual(readFileSync(world.out('icon.png')), PNG_BYTES);
  }));

  test('a second run keeps the first image: the API engines use the versioned names too (AC-3)', () => withApi(async (api, env) => {
    api.reply = { status: 200, body: openAiAnswer(PNG_BYTES) };
    const world = new World();
    for (let run = 0; run < 2; run += 1) assert.equal((await world.make('openai-api', 'a fox', ['--confirmed'], { ...env, OPENAI_API_KEY: 'k' })).status, 0);
    assert.deepEqual(world.outFiles(), ['icon-v2.png', 'icon-v2.png.json', 'icon.png', 'icon.png.json']);
  }));
});

describe('API engines: what goes wrong', () => {
  const confirmedRun = (world: World, env: Record<string, string>, engine = 'openai-api', extra: string[] = []): Promise<Run> =>
    world.make(engine, 'a fox', ['--confirmed', ...extra], { ...env, OPENAI_API_KEY: 'sk-secret-123', GEMINI_API_KEY: 'g-secret-456' });

  test('an HTTP error says the status and the message the API gave, and never the key', () => withApi(async (api, env) => {
    api.reply = { status: 401, body: { error: { message: 'Incorrect API key provided: sk-secret-123.' } } };
    const world = new World();
    const result = await confirmedRun(world, env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^engine-failed: openai-api \(HTTP 401\)/);
    assert.ok(result.stderr.includes('Incorrect API key'), result.stderr);
    assert.equal((result.stdout + result.stderr).includes('sk-secret-123'), false, 'the key is not repeated, even when the API echoes it');
    assert.deepEqual(world.outFiles(), []);
  }));

  test('an answer without an image, with bytes that are not an image, or that is not JSON ends with bad-response', () => withApi(async (api, env) => {
    const world = new World();
    for (const body of [{ data: [] }, { data: [{ url: 'https://example.com/x.png' }] }, openAiAnswer(Buffer.from('just some text')), 'not an object', null]) {
      api.reply = { status: 200, body };
      const result = await confirmedRun(world, env);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /^bad-response: openai-api/);
    }
    api.reply = { status: 200, body: { candidates: [{ content: { parts: [{ text: 'I cannot draw that.' }] } }] } };
    const gemini = await confirmedRun(world, env, 'gemini-api');
    assert.match(gemini.stderr, /^bad-response: gemini-api/);
    assert.deepEqual(world.outFiles(), []);
  }));

  test('a request that takes longer than --timeout ends with timeout: <engine>', () => withApi(async (api, env) => {
    api.reply = { status: 200, body: openAiAnswer(PNG_BYTES), delayMs: 5000 };
    const world = new World();
    const result = await confirmedRun(world, env, 'openai-api', ['--timeout', '1']);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'timeout: openai-api');
    assert.deepEqual(world.outFiles(), []);
  }));

  test('a redirect is not followed, so the key is never sent to another host', () => withApi(async (api, env) => {
    api.reply = { status: 307, body: {}, location: 'http://127.0.0.1:9/elsewhere' };
    const world = new World();
    const result = await confirmedRun(world, env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^engine-failed: openai-api/);
    assert.equal(api.seen.length, 1);
  }));

  test('a server that is not there is a network error, not a crash', async () => {
    const world = new World();
    const result = await confirmedRun(world, { NEXUS_IMAGE_OPENAI_BASE_URL: 'http://127.0.0.1:1' });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /^engine-failed: openai-api \(network error/);
  });

  test('a base URL that is neither https nor this machine is refused before anything is sent (exit 2)', async () => {
    const world = new World();
    for (const url of ['http://example.com', 'ftp://example.com', 'not a url', 'https://user:pass@example.com']) {
      const result = await confirmedRun(world, { NEXUS_IMAGE_OPENAI_BASE_URL: url });
      assert.equal(result.status, 2, `${url}: ${result.stderr}`);
      assert.match(result.stderr, /^base-url-bad: /);
    }
  });

  test('a model or a size that could change the request is refused (exit 2)', () => withApi(async (api, env) => {
    const world = new World();
    for (const [flag, value] of [['--model', '../x'], ['--model', 'a b'], ['--model', 'a?key=1'], ['--size', '1024'], ['--size', '10x10;rm']]) {
      const result = await confirmedRun(world, env, 'gemini-api', [`${flag}=${value}`]);
      assert.equal(result.status, 2, `${flag} ${value}: ${result.stderr}`);
    }
    assert.equal(api.seen.length, 0);
  }));
});

// ---------------------------------------------------------------------------------------------------------------
// Engine agy


describe('the personal file holds the agy acknowledgement (REQ-7; AC-6)', () => {
  test('only the line agy: terms_acknowledged: true counts; every other reading is no', () => {
    assert.equal(acknowledged(ACK), true);
    assert.equal(acknowledged('agy:\n  terms_acknowledged: true # I read the terms\n'), true);
    assert.equal(acknowledged('# my settings\n\nagy:   # google\n    terms_acknowledged:   true\r\n'), true);
    assert.equal(acknowledged('﻿agy:\n  terms_acknowledged: true\n'), true);
    for (const text of [
      '', 'agy:\n  terms_acknowledged: false\n', 'agy:\n  terms_acknowledged: "true"\n', 'agy:\n  terms_acknowledged: True\n',
      'agy:\n  terms_acknowledged: yes\n', 'agy: {terms_acknowledged: true}\n', 'terms_acknowledged: true\n',
      'other:\n  terms_acknowledged: true\n', 'agy:\n  deeper:\n    terms_acknowledged: true\n  terms_acknowledged: false\n',
      'agy:\n  terms_acknowledged: true\n  terms_acknowledged: false\n', 'agy:\n  terms_acknowledged: false\n  terms_acknowledged: true\n',
      'agy:\n  other: 1\nterms_acknowledged: true\n', '# agy:\n#   terms_acknowledged: true\n', 'agy: true\n',
      'agy:\n\tterms_acknowledged: true\n', 'agy:\n  terms_acknowledged: true extra\n',
    ]) assert.equal(acknowledged(text), false, JSON.stringify(text));
  });

  test('SPEC-20261221-image-pack AC-6: with no personal file the script exits 1 with agy-not-acknowledged and never starts agy', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, null);
    const result = await world.make('agy', 'a cat');
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'agy-not-acknowledged');
    assert.equal(result.stdout, '');
    assert.deepEqual(world.calls(), []);
    assert.deepEqual(world.outFiles(), []);
  });

  test('SPEC-20261221-image-pack AC-6: the value set only in the committed .nexus/image.yaml does not count, and the script says so', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, null);
    mkdirSync(join(world.project, '.nexus'), { recursive: true });
    writeFileSync(join(world.project, '.nexus', 'image.yaml'), `schema_version: 1\nengine: agy\n${ACK.split('\n').slice(1).join('\n')}`);
    const result = await world.make('agy', 'a cat');
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'agy-not-acknowledged');
    assert.ok(result.stderr.includes('.nexus/image.yaml') && result.stderr.includes('ignored'), result.stderr);
    assert.deepEqual(world.calls(), []);
  });

  test('a personal file that says false, is not ignored by git, is outside a git repository or is tracked is refused, with the reason', async () => {
    const cases: [string, string | null, { ignore?: boolean; git?: boolean }, string][] = [
      ['false', 'agy:\n  terms_acknowledged: false\n', {}, 'does not hold'],
      ['not ignored', ACK, { ignore: false }, 'not ignored by git'],
      ['no git repository', ACK, { git: false, ignore: false }, 'not ignored by git'],
    ];
    for (const [label, text, options, reason] of cases) {
      const world = new World();
      world.install('agy');
      await projectWith(world, text, options);
      const result = await world.make('agy', 'a cat');
      assert.equal(result.status, 1, `${label}: ${result.stdout}${result.stderr}`);
      assert.equal(result.stderr.split('\n')[0], 'agy-not-acknowledged', label);
      assert.ok(result.stderr.includes(reason), `${label}: ${result.stderr}`);
      assert.deepEqual(world.calls(), [], label);
    }
  });

  test('a personal file that git tracks is refused even when .gitignore lists it', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    const env = world.env();
    assert.equal((await runProgram(REAL_GIT, ['add', '-f', PERSONAL_FILE], { cwd: world.project, env })).status, 0);
    const result = await world.make('agy', 'a cat');
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'agy-not-acknowledged');
    assert.deepEqual(world.calls(), []);
  });

  test('a personal file or a folder on its path that is a symbolic link is refused (posix)', { skip: windowsSkip('posix-feature', 'the test makes a symbolic link') }, async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, null);
    mkdirSync(join(world.project, '.nexus', '.local'), { recursive: true });
    writeFileSync(join(world.dir, 'elsewhere.yaml'), ACK);
    symlinkSync(join(world.dir, 'elsewhere.yaml'), join(world.project, PERSONAL_FILE));
    const linkedFile = await world.make('agy', 'a cat');
    assert.equal(linkedFile.status, 1, linkedFile.stderr);
    assert.equal(linkedFile.stderr.split('\n')[0], 'agy-not-acknowledged');
    assert.ok(linkedFile.stderr.includes('symbolic link'), linkedFile.stderr);

    rmSync(join(world.project, '.nexus'), { recursive: true });
    mkdirSync(join(world.dir, 'real-local'), { recursive: true });
    writeFileSync(join(world.dir, 'real-local', 'image.yaml'), ACK);
    mkdirSync(join(world.project, '.nexus'));
    symlinkSync(join(world.dir, 'real-local'), join(world.project, '.nexus', '.local'));
    const linkedFolder = await world.make('agy', 'a cat');
    assert.equal(linkedFolder.status, 1, linkedFolder.stderr);
    assert.ok(linkedFolder.stderr.includes('symbolic link'), linkedFolder.stderr);
    assert.deepEqual(world.calls(), []);
  });
});

describe('engine agy (REQ-8, REQ-9; AC-7)', { skip: FAKES }, () => {
  test('SPEC-20261221-image-pack AC-7: agy returns first, the JPG lands in the brain folder later, and the script copies it', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    // An image from an earlier conversation is already there and must not be taken.
    mkdirSync(join(world.brain, 'earlier'), { recursive: true });
    writeFileSync(join(world.brain, 'earlier', 'old_1.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x6f, 0x6c, 0x64]));

    const result = await world.make('agy', 'a calm sea', [], { FAKE_IMAGE_TAG: 'new' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(world.outFiles(), ['icon.jpg', 'icon.jpg.json']);
    const info = sidecar(world.out('icon.jpg'));
    assert.equal(info.engine, 'agy');
    assert.equal(info.model, 'unknown');
    assert.equal(info.prompt, 'a calm sea');
    assert.equal(info.format, 'jpg');
    assert.ok(String(info.source).startsWith(world.brain) && !String(info.source).includes('earlier'), String(info.source));
    assert.deepEqual(readFileSync(world.out('icon.jpg')), readFileSync(String(info.source)));
    assert.equal(readFileSync(world.out('icon.jpg')).includes('tag:new'), true);

    const calls = world.calls();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0]!.args.slice(0, 1), ['-p']);
    assert.deepEqual(calls[0]!.args.slice(2), ['--output-format', 'json']);
    assert.ok(calls[0]!.args[1]!.includes('a calm sea'));
    assert.equal(calls[0]!.args.includes('--dangerously-skip-permissions'), false, 'the permission bypass is never passed');
    assert.equal(calls[0]!.args.some((arg) => arg.startsWith('--dangerously')), false);
    assert.notEqual(calls[0]!.cwd, world.project, 'agy does not run in the project folder');
  });

  test('SPEC-20261221-image-pack AC-7: an agy that writes nothing ends with timeout: agy after --timeout 2, naming the folder watched', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    const result = await world.make('agy', 'a calm sea', ['--timeout', '2'], { FAKE_AGY_MODE: 'nothing' });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'timeout: agy');
    assert.ok(result.stderr.includes(`watched: ${world.brain}`), result.stderr);
    assert.equal(result.stdout, '');
    assert.deepEqual(world.outFiles(), []);
    assert.ok(result.stderr.includes('waited: 2 seconds'), result.stderr);
    assert.equal(world.calls().every((call) => !call.args.includes('--dangerously-skip-permissions')), true);
  });

  test('an image that lands well after agy returned but inside the timeout is still taken (the wait is the timeout, not one poll)', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    const result = await world.make('agy', 'a calm sea', ['--timeout', '5'], { FAKE_AGY_DELAY_MS: '1500' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(world.outFiles(), ['icon.jpg', 'icon.jpg.json']);
  });

  test('an image that lands after the timeout is not taken: the run is over', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    const result = await world.make('agy', 'a calm sea', ['--timeout', '1'], { FAKE_AGY_DELAY_MS: '3000' });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.split('\n')[0], 'timeout: agy');
    assert.deepEqual(world.outFiles(), []);
  });

  test('a prompt with shell characters reaches agy in one argument and nothing runs (AC-8)', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    const text = '$(touch pwned) `touch pwned2` "q" \'s\' ; touch pwned3\n--dangerously-skip-permissions\n';
    const result = await world.make('agy', text);
    assert.equal(result.status, 0, result.stderr);
    const call = world.calls()[0]!;
    assert.equal(call.args.filter((arg) => arg.includes(text)).length, 1);
    assert.equal(call.args.includes('--dangerously-skip-permissions'), false);
    for (const folder of [world.project, call.cwd]) for (const name of ['pwned', 'pwned2', 'pwned3']) assert.equal(existsSync(join(folder, name)), false);
  });

  test('agy that fails, that asks the user to sign in, or that is not installed ends with a named error and no file', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    const failed = await world.make('agy', 'a cat', [], { FAKE_AGY_MODE: 'fail' });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /^engine-failed: agy \(exit 4\)\n.*the agent failed/s);
    const signedOut = await world.make('agy', 'a cat', [], { FAKE_AGY_MODE: 'signedout' });
    assert.equal(signedOut.status, 1);
    assert.equal(signedOut.stderr.split('\n')[0], 'engine-unavailable: agy');
    assert.deepEqual(world.outFiles(), []);

    const bare = new World();
    await projectWith(bare, ACK);
    const missing = await bare.make('agy', 'a cat');
    assert.equal(missing.status, 1, missing.stderr);
    assert.equal(missing.stderr.split('\n')[0], 'engine-unavailable: agy');
    assert.deepEqual(bare.outFiles(), []);
  });

  test('only a clear signed-out message is engine-unavailable; an ordinary failure that mentions login or sign-in is engine-failed', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    const signedOut = ['You are not signed in.', 'Error: not logged in to Antigravity', 'Please sign in to continue', 'please log in first', 'Authentication required', 'login required', 'Sign-in is required', 'user is not authenticated', 'Unauthenticated: request has no credentials'];
    const ordinary = ['error: could not read the login shell environment', 'failed to load the sign-in cache directory', 'model overloaded, retry later (after login refresh)', 'logging in is not the problem: disk full', 'authenticated session reused, then the tool crashed', 'panic: index out of range'];
    for (const text of signedOut) {
      const result = await world.make('agy', 'a cat', [], { FAKE_AGY_MODE: 'custom', FAKE_AGY_STDERR: text, FAKE_AGY_EXIT: '1' });
      assert.equal(result.stderr.split('\n')[0], 'engine-unavailable: agy', `${text}: ${result.stderr}`);
    }
    for (const text of ordinary) {
      const result = await world.make('agy', 'a cat', [], { FAKE_AGY_MODE: 'custom', FAKE_AGY_STDERR: text, FAKE_AGY_EXIT: '5' });
      assert.equal(result.stderr.split('\n')[0], 'engine-failed: agy (exit 5)', `${text}: ${result.stderr}`);
    }
  });

  test('agy needs no --confirmed: it runs on the subscription, not on a paid key', async () => {
    const world = new World();
    world.install('agy');
    await projectWith(world, ACK);
    const result = await world.make('agy', 'a cat');
    assert.equal(result.status, 0, result.stderr);
  });
});
