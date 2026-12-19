// Tests for the wording that helps a user run several builds at once, one session per git worktree, without Nexus
// creating a worktree itself: skills/nexus-dev/references/worktrees.md, the rule line in the dev SKILL.md, the worktree
// lines of `/nexus status`, dev finish (no merge), the design note and the changelog, plus one run of the documented
// git command in a real temporary repository. Plain text checks otherwise. Setup does not touch `.worktreeinclude`: Claude Code
// reads the main checkout's skills and agents into a worktree unless the worktree has its own `.claude/skills` or
// `.claude/agents`, which a `.worktreeinclude` line for them would create.
// Run: node --test tests/dev-worktrees.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { read, REPO, section } from './helpers/core.mts';

const DEV = join(REPO, 'skills/nexus-dev');
const GUIDE = read(join(DEV, 'references/worktrees.md'));
const SKILL = read(join(DEV, 'SKILL.md'));
const SETUP = read(join(DEV, 'workflows/setup.md'));
const FINISH = read(join(DEV, 'workflows/finish.md'));
const STATUS = read(join(REPO, 'skills/nexus/workflows/status.md'));
const DESIGN = read(join(REPO, 'docs/design.md'));
const CHANGELOG = read(join(REPO, 'CHANGELOG.md'));

function assertAllIn(text: string, ...needles: string[]): void {
  for (const needle of needles) assert.ok(text.includes(needle), `missing: ${needle}`);
}

/** The text of a numbered step (`10b. **Name.**`), up to the next step or the next heading. */
function stepOf(text: string, start: string): string {
  const at = text.indexOf(start);
  assert.notEqual(at, -1, `no step ${start}`);
  const rest = text.slice(at + start.length);
  const stop = rest.search(/\n(?:\d+b?\. \*\*|## )/);
  return stop === -1 ? rest : rest.slice(0, stop);
}

describe('references/worktrees.md', () => {
  test('it is short', () => {
    assert.ok(GUIDE.split('\n').length <= 150, `${GUIDE.split('\n').length} lines`);
  });

  test('it says the user starts one session per worktree and Nexus creates none', () => {
    assertAllIn(GUIDE, 'one session per git worktree', 'Nexus never creates a worktree', '`/nexus:dev`');
  });

  test('creating a worktree: both ways, the start point, the fallback to the local HEAD and the branch name', () => {
    assertAllIn(GUIDE, '`claude --worktree <name>`', '`git worktree add', '.claude/worktrees/', 'origin', '`worktree.baseRef`', '`head`',
      'uncommitted changes', 'no remote, or when origin\'s HEAD cannot be fetched, from the local HEAD', '`worktree-<name>`');
  });

  test('Claude Code reads the main checkout\'s skills, agents and commands into a worktree, so Nexus files are not listed in .worktreeinclude', () => {
    const files = section(GUIDE, 'Local files in a new worktree');
    assertAllIn(files, '`.claude/skills`', '`.claude/agents`', '`.claude/commands`', 'main checkout', '2.1.277 or newer for skills',
      'whether the worktree was made with `--worktree` or `git worktree add`',
      'Do not list Nexus files in `.worktreeinclude`', 'turns that read-through off', 'a link is not copied');
  });

  test('Codex in a worktree Claude Code made: two lines the user may add, links are not copied', () => {
    const files = section(GUIDE, 'Local files in a new worktree');
    assertAllIn(files, '`.codex/agents/`', '`.agents/skills/nexus*`', 'add these two lines yourself', 'links are not copied',
      'a worktree Claude Code or the Codex app created', 'up to the repository root, which in a worktree is that worktree');
  });

  test('.worktreeinclude applies to Claude Code worktrees and Codex app worktrees, not to git worktree add; .env is the user\'s decision', () => {
    const files = section(GUIDE, 'Local files in a new worktree');
    assertAllIn(files, 'applies to worktrees Claude Code creates and to worktrees the Codex app manages',
      'does not apply to a worktree made with `git worktree add` on the command line, nor to a remote one', 'does not overwrite a file that already exists', 'skips a link',
      'Nexus never lists `.env` or other secret files; copying one into every worktree is your decision');
    assert.ok(!files.includes('only to worktrees Claude Code creates'), 'the Claude-only claim is back');
    assert.ok(!files.includes('neither overwrites'), 'the overwrite claim names Claude Code without a source');
  });

  test('the sources are the Claude Code and the Codex documentation, with the read date', () => {
    const head = GUIDE.split('\n').slice(0, 8).join('\n');
    assertAllIn(head, 'code.claude.com/docs/en/worktrees', 'developers.openai.com/codex/environments/git-worktrees', 'builds skills', '2026-12-19');
  });

  test('each worktree commits to its own branch; pushing follows git.push and finish step 7; Nexus merges nothing', () => {
    const work = section(GUIDE, 'Work in each worktree');
    assertAllIn(work, 'own branch', '`git.push`', '`workflows/finish.md` step 7', '`never` pushes nothing', '`ask` asks', '`auto` pushes only',
      'Nexus never merges');
    assertAllIn(GUIDE, 'pull request', 'merge locally');
  });

  test('what overlaps: SPEC slug, version numbers, CHANGELOG, resolved at merge', () => {
    assertAllIn(GUIDE, 'SPEC', 'slug', 'version', 'CHANGELOG', 'at merge');
  });

  test('cleanup: remove the worktree, keep a branch with unmerged commits, and reusing a name overwrites worktree-<name>', () => {
    const clean = section(GUIDE, 'Clean up');
    assertAllIn(clean, '`git worktree remove', '`git worktree prune`', 'unmerged',
      'Reusing a name makes Claude Code overwrite the `worktree-<name>` branch without checking it for unmerged commits');
  });

  test('the headings are the steps in order', () => {
    const headings = GUIDE.split('\n').filter((line) => line.startsWith('## '));
    assert.deepEqual(headings, ['## Create a worktree', '## Local files in a new worktree', '## Work in each worktree', '## Where changes collide', '## Merge', '## Clean up']);
  });
});

describe('the dev SKILL.md', () => {
  test('the rule against creating a worktree stays and points to the guide', () => {
    assertAllIn(SKILL, '- Work in the checkout the session was started in. Never create a git worktree; when the session already runs in one, stay inside it.');
    assertAllIn(SKILL, 'To run several builds at once, start one session per worktree yourself: `references/worktrees.md`.');
  });

  test('the build workflow keeps its own rule', () => {
    assertAllIn(read(join(DEV, 'workflows/build.md')), 'Never create a git worktree; if the session already runs in one, stay in it.');
  });
});

describe('/nexus status', () => {
  const step = stepOf(STATUS, '1d. **Worktree.**');

  test('a linked worktree is told by the two git directories differing', () => {
    assertAllIn(step, '`git rev-parse --path-format=absolute --git-dir --git-common-dir`', 'differ');
  });

  test('it shows one worktree line and lists the other worktrees with their branches', () => {
    assertAllIn(step, '`worktree: <name> (<branch>), main checkout: <path>`', '`git worktree list`', 'with its branch');
  });

  test('it shows nothing in the main checkout and writes nothing', () => {
    assertAllIn(step, 'main checkout', 'nothing', 'Writes nothing');
  });

  test('it sits after the agent copies step and before the older layout step', () => {
    assert.ok(STATUS.indexOf('1c. **Agent copies.**') < STATUS.indexOf('1d. **Worktree.**'));
    assert.ok(STATUS.indexOf('1d. **Worktree.**') < STATUS.indexOf('2. **Older layout.**'));
  });
});

describe('dev setup', () => {
  test('setup does not write .worktreeinclude or propose lines for it', () => {
    assert.ok(!SETUP.includes('.worktreeinclude'), 'setup names .worktreeinclude');
    assert.ok(!SETUP.includes('10b.'), 'step 10b is still there');
    assert.ok(!SETUP.includes('Worktree files'));
  });

  test('the Never list is as before: templates last', () => {
    assertAllIn(section(SETUP, 'Never'), 'and `.nexus/templates/*.md` when they do not exist yet (step 10).');
  });
});

describe('dev finish in a linked worktree', () => {
  test('the report ends with the branch and that nothing was merged', () => {
    const output = section(FINISH, 'Output');
    assertAllIn(output, 'linked worktree', '`git rev-parse --path-format=absolute --git-dir --git-common-dir`', 'the branch', 'nothing was merged',
      'a pull request or a local merge');
  });

  test('finish never merges or rebases onto the default branch from a linked worktree', () => {
    assertAllIn(section(FINISH, 'Never'), 'Merge or rebase into or onto `git.default_branch` in a linked worktree');
  });
});

describe('the documented comparison, run in a real repository', () => {
  const ARGS = ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'];
  const git = (cwd: string, args: string[]) => {
    const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  /** True when the two directories the documented command prints differ: a linked worktree. */
  const linked = (cwd: string) => {
    const [gitDir, common] = git(cwd, ARGS).split('\n');
    assert.ok(gitDir !== undefined && common !== undefined);
    return gitDir !== common;
  };

  test('the same command is written in status and in finish', () => {
    for (const text of [STATUS, FINISH]) assertAllIn(text, `\`git ${ARGS.join(' ')}\``);
  });

  test('it answers no in the main root and in a main subfolder, and yes in a linked worktree', (t) => {
    const probe = spawnSync('git', ['--version'], { encoding: 'utf8' });
    if (probe.status !== 0) return t.skip('git is not installed');
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'nexus-worktree-')));
    try {
      const main = join(root, 'main');
      mkdirSync(join(main, 'sub', 'deeper'), { recursive: true });
      git(main, ['init', '-q', '-b', 'main']);
      writeFileSync(join(main, 'sub', 'deeper', 'a.txt'), 'a\n');
      git(main, ['add', '.']);
      git(main, ['commit', '-q', '-m', 'first']);
      const wt = join(root, 'wt');
      git(main, ['worktree', 'add', '-q', wt, '-b', 'feature']);
      mkdirSync(join(wt, 'sub'), { recursive: true });
      assert.equal(linked(main), false, 'main checkout root');
      assert.equal(linked(join(main, 'sub', 'deeper')), false, 'a folder inside the main checkout');
      assert.equal(linked(wt), true, 'linked worktree root');
      assert.equal(linked(join(wt, 'sub')), true, 'a folder inside the linked worktree');
      // Why the flag is there: without it a subfolder of the main checkout looks like a linked worktree.
      const [plainDir, plainCommon] = git(join(main, 'sub', 'deeper'), ['rev-parse', '--git-dir', '--git-common-dir']).split('\n');
      assert.notEqual(plainDir, plainCommon);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the design note and the changelog', () => {
  test('the design note gives the reason for manual parallel runs', () => {
    assertAllIn(DESIGN, '여러 변경의 병렬 실행은 사용자가 worktree마다 세션을 띄워 한다', 'references/worktrees.md');
  });

  test('the changelog has the 1.5.2 entry, and the plugin version is 1.5.2 or newer', () => {
    assert.match(CHANGELOG, /^## 1\.5\.2 — 2026-12-19$/m);
    const version = (JSON.parse(read(join(REPO, '.claude-plugin/plugin.json'))) as { version: string }).version;
    const parts = version.split('.').map(Number);
    assert.ok(parts[0] > 1 || (parts[0] === 1 && (parts[1] as number) > 5) || (parts[0] === 1 && parts[1] === 5 && (parts[2] as number) >= 2), version);
    assert.ok(CHANGELOG.indexOf('## 1.5.2 —') < CHANGELOG.indexOf('## 1.5.1 —'));
    const entry = CHANGELOG.slice(CHANGELOG.indexOf('## 1.5.2 —'), CHANGELOG.indexOf('## 1.5.1 —'));
    assert.ok(!entry.includes('setup'), 'the entry still mentions setup');
    assertAllIn(entry, 'read-through', 'Nexus files stay out of `.worktreeinclude`', 'Codex app worktrees');
  });

  test('the design note says setup leaves .worktreeinclude alone', () => {
    assert.ok(!DESIGN.includes('setup의 `.worktreeinclude` 제안'), 'the design note still names the setup proposal');
  });
});
