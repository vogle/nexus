// Tests for the core skill's status line: skills/nexus/scripts/statusline.sh, fed by the state that state.mjs
// writes (SESSION state files, one <session>.line per session).
// Run: node --test tests/statusline.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { read, SESSION, STATUSLINE, StateEnv } from './helpers/core.mts';

const NERD_LEAD = '\u{F018C}'; // Nerd Font md-compass_outline
const NERD_PASS = '\u{F012C}'; // md-check
const RESET = '\x1b[0m';
const SEP = `\x1b[38;5;246m · ${RESET}`;
const [VIOLET, SKY, GRAY, AMBER, DIM] = ['1;38;5;141', '1;38;5;75', '38;5;252', '38;5;179', '38;5;245'].map((code) => `\x1b[${code}m`);

let env: StateEnv;
beforeEach(() => {
  env = new StateEnv();
});
afterEach(() => {
  env.cleanup();
});

const now = (): number => Math.floor(Date.now() / 1000);

describe('the status line', () => {
  test('the line for this session', () => {
    env.setState('--pack', 'dev', '--stage', 'build', '--title', 'Add retries', '--done', '2', '--total', '5', '--unit', 'slices', '--checks', 'pass');
    assert.equal(env.statusline(), '🧭 DEV · BUILD · Add retries · 2/5 slices · ✅\n');
    assert.equal(env.statusline(SESSION, 'nerd'), `${NERD_LEAD} DEV · BUILD · Add retries · 2/5 slices · ${NERD_PASS}\n`);
  });

  test('the line file has a value per part', () => {
    env.setState('--pack', 'dev', '--stage', 'build', '--title', 'Add retries', '--done', '2', '--total', '5', '--unit', 'slices', '--checks', 'running', '--note', 'slow  test');
    const values = read(env.stateFile('line')).split('\n').slice(1, 8);
    assert.deepEqual(values, ['main', 'running', 'DEV', 'BUILD', 'Add retries', '2/5 slices', 'slow test']);
  });

  test('the note comes after the check result', () => {
    env.setState('--pack', 'dev', '--stage', 'build', '--checks', 'fail', '--note', 'flaky test');
    assert.equal(env.statusline(), '🧭 DEV · BUILD · ❌ · flaky test\n');
  });

  test('each part has its own color', () => {
    env.setState('--pack', 'dev', '--stage', 'build', '--title', 'Add retries', '--done', '2', '--total', '5', '--unit', 'slices', '--checks', 'pass', '--note', 'flaky test');
    const parts = [
      `${VIOLET}🧭 DEV${RESET}`, `${SKY}BUILD${RESET}`, `${GRAY}Add retries${RESET}`, `${AMBER}2/5 slices${RESET}`,
      `\x1b[38;5;114m✅${RESET}`, `${DIM}flaky test${RESET}`,
    ];
    assert.equal(env.statusline(SESSION, undefined, true), `${parts.join(SEP)}\n`);
  });

  test('the check glyph color follows the result in the nerd set', () => {
    const marks: Record<string, [string, string]> = { pass: ['114', NERD_PASS], fail: ['203', '\u{F0156}'], running: ['221', '\u{F051F}'] };
    for (const [checks, [code, glyph]] of Object.entries(marks)) {
      env.setState('--pack', 'dev', '--stage', 'build', '--checks', checks);
      const expected = [`${VIOLET}${NERD_LEAD} DEV${RESET}`, `${SKY}BUILD${RESET}`, `\x1b[38;5;${code}m${glyph}${RESET}`].join(SEP);
      assert.equal(env.statusline(SESSION, 'nerd', true), `${expected}\n`, checks);
    }
  });

  test('NO_COLOR removes every escape sequence', () => {
    env.setState('--pack', 'dev', '--stage', 'build', '--title', 'T', '--checks', 'pass', '--note', 'n');
    for (const icons of ['emoji', 'nerd']) assert.ok(!env.statusline(SESSION, icons).includes('\x1b'), icons);
    assert.ok(env.statusline(SESSION, undefined, true).includes('\x1b'));
  });

  test('an empty NO_COLOR still colors', () => {
    env.setState('--pack', 'dev', '--stage', 'build');
    const result = spawnSync('sh', [STATUSLINE, env.root], {
      input: JSON.stringify({ session_id: SESSION }),
      env: { ...env.colorEnv(true), NO_COLOR: '' },
      encoding: 'utf8',
    });
    assert.equal(result.stdout, `${[`${VIOLET}🧭 DEV${RESET}`, `${SKY}BUILD${RESET}`].join(SEP)}\n`);
  });

  test('data with percent signs is printed as is', () => {
    env.setState('--pack', 'dev', '--stage', 'build', '--title', '100%s %d done', '--note', '50% %n');
    assert.equal(env.statusline(), '🧭 DEV · BUILD · 100%s %d done · 50% %n\n');
    const colored = [`${VIOLET}🧭 DEV${RESET}`, `${SKY}BUILD${RESET}`, `${GRAY}100%s %d done${RESET}`, `${DIM}50% %n${RESET}`].join(SEP);
    assert.equal(env.statusline(SESSION, undefined, true), `${colored}\n`);
  });

  test('a line file in the older five-line format prints nothing', () => {
    env.setState('--pack', 'dev', '--stage', 'build');
    writeFileSync(env.stateFile('line'), `${now() + 600}\nmain\npass\nDEV · BUILD · Old text\n\n`);
    assert.equal(env.statusline(), '');
    assert.equal(env.statusline(SESSION, undefined, true), '');
  });

  test('nothing for another session, a stale line or another branch', () => {
    env.setState('--pack', 'dev', '--stage', 'build');
    assert.equal(env.statusline('another-session'), '');
    const line = env.stateFile('line');
    const rest = read(line).split('\n').slice(2).join('\n');
    writeFileSync(line, `${now() - 1}\nmain\n${rest}`);
    assert.equal(env.statusline(), '');
    writeFileSync(line, `${now() + 600}\nfeature/other\n${rest}`);
    assert.equal(env.statusline(), '');
  });

  test('bad input prints nothing', () => {
    for (const stdin of ['not json', '', JSON.stringify({ session_id: '../x' }), JSON.stringify({ session_id: '.hidden' })]) {
      const result = spawnSync('sh', [STATUSLINE, env.root], { input: stdin, encoding: 'utf8' });
      assert.deepEqual([result.status, result.stdout], [0, ''], JSON.stringify(stdin));
    }
  });
});
