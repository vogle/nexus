// scripts/key-scan in the dev skill finds key formats in staged added lines.
// The script is a shell script, so every test runs it as a process in a throw-away git repository.
// Run: node --test tests/key-scan.test.mts

import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, test, type TestContext } from 'node:test';
import { delimiter, join } from 'node:path';

import { REPO, subtest } from './helpers/checks.mts';
import { GIT_NULL, portable } from './helpers/platform.mts';

const SCRIPT = join(REPO, 'skills', 'nexus-dev', 'scripts', 'key-scan');

/** A key-shaped body built at run time, so no literal key sits in the repo. */
function token(seed: string, length: number, alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'): string {
  const digest = createHash('sha256').update(seed).digest();
  const bytes = Buffer.concat([digest, digest, digest, digest]);
  return [...bytes.subarray(0, length)].map((byte) => alphabet[byte % alphabet.length]).join('');
}

function keys(): Record<string, string> {
  return {
    anthropic: 'sk-' + 'ant-api03-' + token('a', 40).toLowerCase(),
    'openai legacy': 'sk-' + token('b', 48),
    'openai project': 'sk-' + 'proj-' + 'Ab-' + token('h', 12) + '_' + token('i', 30),
    'openai service account': 'sk-' + 'svcacct-' + 'Ab_cDe-' + token('j', 40),
    'openai admin': 'sk-' + 'admin-' + token('k', 8) + '-' + token('l', 30),
    'github token': 'gh' + 'p_' + token('c', 36),
    'github pat': 'github' + '_pat_' + token('d', 60),
    'aws access key': 'AK' + 'IA' + token('e', 16),
    slack: 'xo' + 'xb-' + token('f', 24),
    google: 'AI' + 'za' + token('g', 35),
    'rsa private key': '-----BEGIN RSA ' + 'PRIVATE KEY-----',
    'pgp private key': '-----BEGIN PGP ' + 'PRIVATE KEY BLOCK-----',
  };
}

describe('key-scan', () => {
  let repo: string;
  let env: NodeJS.ProcessEnv;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'nexus-keyscan-'));
    env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
    env.GIT_CONFIG_GLOBAL = GIT_NULL;
    env.GIT_CONFIG_NOSYSTEM = '1';
    git('init', '-q');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  function git(...args: string[]): void {
    const result = spawnSync('git', args, { cwd: repo, env, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }

  function stage(name: string, text: string | Buffer): void {
    writeFileSync(join(repo, name), text);
    git('add', name);
  }

  function scan(cwd = repo, scanEnv = env): SpawnSyncReturns<string> {
    return spawnSync('sh', [portable(SCRIPT)], { cwd, env: scanEnv, encoding: 'utf8' });
  }

  test('each key format is found with file and line and masked', () => {
    for (const [name, key] of Object.entries(keys())) {
      subtest(name, () => {
        stage('conf.txt', `first line\nvalue = ${key}\n`);
        const result = scan();
        assert.equal(result.status, 1, result.stderr);
        assert.ok(result.stdout.includes('conf.txt:2:'), result.stdout);
        if (key.length > 12) assert.ok(!result.stdout.includes(key), 'the key is printed in full');
      });
    }
  });

  test('clean staged lines pass', () => {
    stage('names.txt', [
      'task-list-item-checkbox-container-wrapper',
      'risk-assessment-for-the-checkout-flow.md',
      'desk-reservation-service-timeout-config-v2',
      'the sk-ant- prefix and AKIA are documented here',
      '-----BEGIN PUBLIC KEY-----',
    ].join('\n') + '\n');
    const result = scan();
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  test('only added lines count', () => {
    const key = keys()['aws access key']!;
    stage('old.txt', `value = ${key}\n`);
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'base');
    stage('new.txt', 'clean\n');
    assert.equal(scan().status, 0);
  });

  test('colour settings do not hide a key', () => {
    git('config', 'color.diff', 'always');
    git('config', 'color.ui', 'always');
    stage('conf.txt', `value = ${keys()['github token']}\n`);
    assert.equal(scan().status, 1);
  });

  test('a line starting with plus signs is scanned', () => {
    stage('conf.txt', `++ ${keys()['aws access key']}\n`);
    const result = scan();
    assert.equal(result.status, 1);
    assert.ok(result.stdout.includes('conf.txt:1:'), result.stdout);
  });

  test('a scan from a subfolder covers the whole change', () => {
    git('config', 'diff.relative', 'true');
    mkdirSync(join(repo, 'sub'));
    stage('sub/clean.txt', 'clean\n');
    stage('top.txt', `value = ${keys()['github token']}\n`);
    const result = scan(join(repo, 'sub'));
    assert.equal(result.status, 1);
    assert.ok(result.stdout.startsWith('top.txt:1: '), result.stdout);
  });

  test('paths print as written whatever the prefix setting', () => {
    git('config', 'diff.mnemonicPrefix', 'true');
    stage('tést.txt', `value = ${keys()['aws access key']}\n`);
    const result = scan();
    assert.equal(result.status, 1);
    assert.ok(result.stdout.startsWith('tést.txt:1: '), result.stdout);
  });

  test('a file git treats as binary is still scanned', () => {
    stage('.gitattributes', '*.dat -diff\n');
    stage('blob.dat', `value = ${keys()['github token']}\n`);
    const result = scan();
    assert.equal(result.status, 1);
    assert.ok(result.stdout.startsWith('blob.dat:1: '), JSON.stringify(result.stdout));
  });

  test('a textconv filter does not hide a key', () => {
    stage('.gitattributes', '*.cfg diff=hide\n');
    git('config', 'diff.hide.textconv', 'true');
    stage('app.cfg', `value = ${keys()['aws access key']}\n`);
    assert.equal(scan().status, 1);
  });

  test('a line with a nul byte is scanned', () => {
    writeFileSync(join(repo, 'raw.bin'), Buffer.concat([Buffer.from([0, 1]), Buffer.from(` value = ${keys()['aws access key']}\n`)]));
    git('add', 'raw.bin');
    const result = scan();
    assert.equal(result.status, 1);
    assert.ok(result.stdout.startsWith('raw.bin:1: '), JSON.stringify(result.stdout));
  });

  /** Runs the scan in an en_US.UTF-8 locale; null when that locale is not installed, so the case cannot be shown. */
  function utf8Scan(): SpawnSyncReturns<string> | null {
    const listed = spawnSync('locale', ['-a'], { encoding: 'utf8' });
    const found = listed.error ? [] : listed.stdout.split(/\s+/);
    if (!found.includes('en_US.UTF-8') && !found.includes('en_US.utf8')) return null;
    return scan(repo, { ...env, LC_ALL: 'en_US.UTF-8', LANG: 'en_US.UTF-8' });
  }

  const SKIP_LOCALE = 'the en_US.UTF-8 locale is not installed, so the locale case cannot be shown';

  test('a binary file passes in a utf8 locale', (t: TestContext) => {
    const bytes = Array.from({ length: 256 * 4 }, (_, index) => index % 256);
    writeFileSync(join(repo, 'image.png'), Buffer.from(bytes));
    git('add', 'image.png');
    const result = utf8Scan();
    if (result === null) return t.skip(SKIP_LOCALE);
    assert.equal(result.status, 0, result.stderr);
  });

  test('a key after an invalid byte is found in a utf8 locale', (t: TestContext) => {
    writeFileSync(join(repo, 'latin1.txt'), Buffer.concat([Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0xff]),
      Buffer.from(`${keys()['aws access key']}\n`)]));
    git('add', 'latin1.txt');
    const result = utf8Scan();
    if (result === null) return t.skip(SKIP_LOCALE);
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stdout.startsWith('latin1.txt:1: '), JSON.stringify(result.stdout));
  });

  test('a path with a space prints clean', () => {
    stage('my file.txt', `clean\nvalue = ${keys()['aws access key']}\n`);
    const result = scan();
    assert.equal(result.status, 1);
    assert.ok(result.stdout.startsWith('my file.txt:2: '), JSON.stringify(result.stdout));
  });

  test('a key-shaped path alone is not a hit', () => {
    mkdirSync(join(repo, 'cred'));
    stage(`cred/${keys()['aws access key']}.json`, '{}\n');
    const result = scan();
    assert.equal(result.status, 0, result.stdout);
  });

  // The eval sandbox lets mktemp fail. A plain "mktemp" that fails while one given a template in TMPDIR works still
  // scans from a file; when both fail the scan reads the diff from variables and pipes instead of files.
  describe('where mktemp fails', () => {
    const cleanups: string[] = [];
    afterEach(() => {
      for (const path of cleanups.splice(0)) rmSync(path, { recursive: true, force: true });
    });

    /** A PATH whose first folder holds a mktemp that behaves as `body` says. */
    function withMktemp(body: string): NodeJS.ProcessEnv {
      const bin = mkdtempSync(join(tmpdir(), 'nexus-keyscan-bin-'));
      writeFileSync(join(bin, 'mktemp'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
      cleanups.push(bin);
      return { ...env, PATH: `${bin}${delimiter}${env.PATH ?? ''}` };
    }

    function noTempEnvs(): Array<[string, NodeJS.ProcessEnv]> {
      const real = spawnSync('sh', ['-c', 'command -v mktemp'], { env, encoding: 'utf8' }).stdout.trim();
      return [
        ['mktemp always fails', withMktemp('exit 1')],
        ['only the plain call fails', withMktemp(`[ "$#" -eq 0 ] && exit 1\nexec "${real}" "$@"`)],
      ];
    }

    test('a key is found with file and line and masked', () => {
      for (const [mode, scanEnv] of noTempEnvs()) {
        subtest(mode, () => {
          stage('conf.txt', `first line\nvalue = ${keys()['github token']}\n`);
          const result = scan(repo, scanEnv);
          assert.equal(result.status, 1, result.stderr);
          assert.equal(result.stdout, 'conf.txt:2: ' + keys()['github token']!.slice(0, 10) + '...\n');
          git('reset', '-q');
        });
      }
    });

    test('clean staged lines pass and only added lines count', () => {
      for (const [mode, scanEnv] of noTempEnvs()) {
        subtest(mode, () => {
          stage('old.txt', `value = ${keys()['aws access key']}\n`);
          git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'base');
          stage('new.txt', 'clean\n');
          const result = scan(repo, scanEnv);
          assert.equal(result.status, 0, result.stdout + result.stderr);
        });
      }
    });

    test('a repository with nothing staged passes', () => {
      for (const [mode, scanEnv] of noTempEnvs()) {
        subtest(mode, () => {
          assert.equal(scan(repo, scanEnv).status, 0);
        });
      }
    });

    test('a path with a space, a plus-sign line and a nul byte are handled as with a file', () => {
      for (const [mode, scanEnv] of noTempEnvs()) {
        subtest(mode, () => {
          stage('my file.txt', `clean\n++ ${keys()['aws access key']}\n`);
          writeFileSync(join(repo, 'raw.bin'), Buffer.concat([Buffer.from([0, 1]), Buffer.from(` value = ${keys()['github token']}\n`)]));
          git('add', 'raw.bin');
          const result = scan(repo, scanEnv);
          assert.equal(result.status, 1, result.stderr);
          assert.deepEqual(
            result.stdout.trim().split('\n').map((line) => line.split(' ').slice(0, -1).join(' ')),
            ['my file.txt:2:', 'raw.bin:1:'],
          );
          git('reset', '-q');
        });
      }
    });

    test('a failed diff is exit 2', () => {
      const outside = mkdtempSync(join(tmpdir(), 'nexus-keyscan-outside-'));
      try {
        for (const [mode, scanEnv] of noTempEnvs()) {
          subtest(mode, () => assert.equal(scan(outside, scanEnv).status, 2));
        }
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    });
  });

  test('a failed diff is exit 2', () => {
    const outside = mkdtempSync(join(tmpdir(), 'nexus-keyscan-outside-'));
    try {
      assert.equal(scan(outside).status, 2);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
