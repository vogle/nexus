// Tests for the plugin guard: hooks/hooks.json and skills/nexus/scripts/guard.mjs (SPEC-20261213-plugin-guard).
//
// The decision about a shell command is a pure function (`bypass`) and runs in-process; everything that depends on
// the process (the folder Claude Code was started in, links, standard input and output) spawns the real script.
// Run: node --test tests/guard.test.mts

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { bypass } from '../skills/nexus/scripts/guard.mjs';
import { read, REPO, runNode, tempFolder, writeText } from './helpers/core.mts';

const GUARD = join(REPO, 'skills/nexus/scripts/guard.mjs');
const HOOKS = join(REPO, 'hooks/hooks.json');
const COMMAND = 'node "${CLAUDE_PLUGIN_ROOT}/skills/nexus/scripts/guard.mjs"';

describe('hooks file (AC-1)', () => {
  test('both matchers run the guard', () => {
    const hooks = (
      JSON.parse(read(HOOKS)) as { hooks: { PreToolUse: Array<{ matcher: string; hooks: Array<{ type: string; command: string }> }> } }
    ).hooks.PreToolUse;
    const byMatcher = Object.fromEntries(hooks.map((entry) => [entry.matcher, entry.hooks]));
    assert.deepEqual(Object.keys(byMatcher).sort(), ['Bash', 'Edit|Write|MultiEdit|NotebookEdit']);
    for (const entries of Object.values(byMatcher)) {
      assert.deepEqual(entries.map((e) => [e.type, e.command]), [['command', COMMAND]]);
    }
  });
});

type Payload = Record<string, unknown>;
type Decision = [string | null, string];

class Project {
  readonly temp = tempFolder('guard-');
  readonly root: string;

  constructor() {
    this.root = join(this.temp.path, 'project');
    mkdirSync(this.root);
  }

  cleanup(): void {
    this.temp.cleanup();
  }

  path(...parts: string[]): string {
    return join(this.root, ...parts);
  }

  write(rel: string, text: string): void {
    writeText(this.path(rel), text);
  }

  writeProject(text: string): void {
    this.write('.nexus/project.yaml', text);
  }

  // The standard output of the guard for a payload (or for raw text), the way Claude Code runs it.
  runGuard(payload: Payload, raw?: string): string {
    const input = raw ?? JSON.stringify({ cwd: this.root, ...payload });
    const result = runNode(GUARD, [], {
      input,
      cwd: this.root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: this.root },
      timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }

  decision(payload: Payload): Decision {
    const out = this.runGuard(payload);
    if (out.trim() === '') return [null, ''];
    const body = (JSON.parse(out) as { hookSpecificOutput: Record<string, string> }).hookSpecificOutput as Record<string, string>;
    assert.equal(body.hookEventName, 'PreToolUse');
    return [body.permissionDecision as string, body.permissionDecisionReason as string];
  }

  edit(rel: string, tool = 'Edit'): Decision {
    return this.decision({ tool_name: tool, tool_input: { file_path: this.path(rel) } });
  }

  bash(command: string): Decision {
    return this.decision({ tool_name: 'Bash', tool_input: { command } });
  }
}

let project: Project;
beforeEach(() => {
  project = new Project();
});
afterEach(() => {
  project.cleanup();
});

const asked = (decision: Decision): string | null => decision[0];

describe('protected paths (AC-2)', () => {
  test('default patterns ask', () => {
    for (const path of ['.env', '.env.local', 'config/app-secret.txt', 'certs/server.pem', 'deploy/id.key', 'sub/.env']) {
      const [decision, reason] = project.edit(path);
      assert.equal(decision, 'ask', path);
      assert.ok(reason.includes(path), path);
    }
  });

  test('every file tool asks', () => {
    for (const tool of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) assert.equal(asked(project.edit('.env', tool)), 'ask', tool);
  });

  test('the notebook_path key is read', () => {
    const [decision] = project.decision({ tool_name: 'NotebookEdit', tool_input: { notebook_path: project.path('keys/a.key') } });
    assert.equal(decision, 'ask');
  });

  test('patterns come from project.yaml', () => {
    project.writeProject(
      'schema_version: 1\nprotected:                # comment\n  - "data/**"\n  - \'*.sqlite\'\n' +
        'decisions:\n  protected: { source: user }\n',
    );
    const [decision, reason] = project.edit('data/raw/x.csv');
    assert.equal(decision, 'ask');
    assert.ok(reason.includes('data/**'));
    assert.equal(asked(project.edit('db/app.sqlite')), 'ask');
    assert.equal(asked(project.edit('.env')), null, 'a project list replaces the defaults');
  });

  test('a list at column zero is read', () => {
    project.writeProject('protected:\n- ".env"\n- "*.pem"\nlanguage:\n  docs: en\n');
    assert.equal(asked(project.edit('.env')), 'ask');
    assert.equal(asked(project.edit('a.pem')), 'ask');
  });

  test('comments inside the list are skipped', () => {
    project.writeProject('protected:\n  # keep these\n  - ".env"\n# a note\n\n  - "*.pem"\n');
    assert.equal(asked(project.edit('a.pem')), 'ask');
  });

  test('gitignore style patterns', () => {
    project.writeProject('protected:\n  - "secrets/"\n  - "/config/prod.yaml"\n  - "[Ss]ecret.txt"\n  - "certs/*.crt"\n');
    assert.equal(asked(project.edit('secrets/a.txt')), 'ask');
    assert.equal(asked(project.edit('config/prod.yaml')), 'ask');
    assert.equal(asked(project.edit('x/config/prod.yaml')), null);
    assert.equal(asked(project.edit('Secret.txt')), 'ask');
    assert.equal(asked(project.edit('certs/a.crt')), 'ask');
  });

  test('a leading slash anchors a plain name', () => {
    project.writeProject('protected:\n  - "/local.cfg"\n');
    assert.equal(asked(project.edit('local.cfg')), 'ask');
    assert.equal(asked(project.edit('sub/local.cfg')), null);
  });

  test('case does not matter', () => {
    for (const path of ['.ENV', 'Certs/A.PEM']) assert.equal(asked(project.edit(path)), 'ask', path);
  });

  test('a link to a protected file asks', () => {
    project.write('.env', 'A=1\n');
    symlinkSync(project.path('.env'), project.path('settings.txt'));
    assert.equal(asked(project.edit('settings.txt')), 'ask');
  });

  test('a nested repository is its own root', () => {
    const tree = project.path('.claude/worktrees/w1');
    mkdirSync(tree, { recursive: true });
    writeText(join(tree, '.git'), 'gitdir: elsewhere\n');
    const payload = { cwd: tree, tool_name: 'Edit', tool_input: { file_path: join(tree, '.github/workflows/ci.yml') } };
    assert.equal(asked(project.decision(payload)), 'ask');
  });

  test('the project stays a root from a nested repository', () => {
    mkdirSync(project.path('.git'));
    const nested = project.path('sub');
    mkdirSync(join(nested, '.git'), { recursive: true });
    for (const path of ['.env', '.github/workflows/ci.yml', '.nexus/dev.yaml']) {
      const payload = { cwd: nested, tool_name: 'Edit', tool_input: { file_path: project.path(path) } };
      assert.equal(asked(project.decision(payload)), 'ask', path);
    }
  });

  test('the project stays a root from an outside repository', () => {
    const other = join(project.temp.path, 'other');
    mkdirSync(join(other, '.git'), { recursive: true });
    const payload = { cwd: other, tool_name: 'Edit', tool_input: { file_path: project.path('REVIEW.md') } };
    assert.equal(asked(project.decision(payload)), 'ask');
  });

  test('a repository above the project is not a root', () => {
    mkdirSync(join(project.temp.path, '.git'));
    project.writeProject('protected:\n  - "data/**"\n');
    assert.equal(asked(project.edit('.env')), null, "the outer repository's defaults must not apply");
  });

  test('a linked working folder still finds the nested repository', () => {
    const nested = project.path('sub');
    mkdirSync(join(nested, '.git'), { recursive: true });
    const link = join(project.temp.path, 'link');
    symlinkSync(project.root, link);
    const payload = { cwd: join(link, 'sub'), tool_name: 'Edit', tool_input: { file_path: join(nested, '.github/workflows/ci.yml') } };
    assert.equal(asked(project.decision(payload)), 'ask');
  });

  test('an outside repository is not a root', () => {
    const other = join(project.temp.path, 'other');
    mkdirSync(join(other, '.git'), { recursive: true });
    const payload = { cwd: other, tool_name: 'Edit', tool_input: { file_path: join(other, 'tsconfig.json') } };
    assert.equal(asked(project.decision(payload)), null);
  });

  test('a link to a missing protected file asks', () => {
    symlinkSync(project.path('.env.local'), project.path('d2'));
    assert.equal(asked(project.edit('d2')), 'ask');
  });

  test('an empty list protects nothing', () => {
    project.writeProject('protected: []\nlanguage:\n  - x\n');
    assert.equal(asked(project.edit('.env')), null);
  });

  test('a flow list is read', () => {
    project.writeProject('protected: [".env", \'*.db\']  # two\n');
    assert.equal(asked(project.edit('a/b.db')), 'ask');
    assert.equal(asked(project.edit('.env')), 'ask');
    assert.equal(asked(project.edit('x.pem')), null);
  });

  test('plain files and outside paths pass', () => {
    assert.equal(asked(project.edit('src/main.py')), null);
    assert.equal(asked(project.edit('src/environment.ts')), null);
    const outside = join(project.temp.path, 'elsewhere', '.env');
    assert.equal(asked(project.decision({ tool_name: 'Write', tool_input: { file_path: outside } })), null);
  });

  test('relative paths resolve against cwd', () => {
    assert.equal(asked(project.decision({ tool_name: 'Edit', tool_input: { file_path: '.env' } })), 'ask');
  });
});

describe('files that configure the checks (AC-3)', () => {
  const GATES = [
    '.nexus/dev.yaml', '.nexus/project.yaml', 'REVIEW.md', '.github/workflows/ci.yml', '.gitlab-ci.yml',
    '.githooks/pre-commit', '.husky/pre-push', '.pre-commit-config.yaml', 'lefthook.yml', '.eslintrc.json',
    'eslint.config.mjs', '.prettierrc', 'prettier.config.js', 'tsconfig.json', 'tsconfig.build.json', 'biome.json',
    'ruff.toml', '.ruff.toml', '.flake8', 'mypy.ini', 'pytest.ini', 'jest.config.ts', 'vitest.config.ts',
    '.golangci.yml', 'clippy.toml', '.rubocop.yml', '.swiftlint.yml', 'web/.eslintrc.cjs', 'packages/a/tsconfig.json',
  ];

  test('gate files ask', () => {
    for (const path of GATES) {
      const [decision, reason] = project.edit(path);
      assert.equal(decision, 'ask', path);
      assert.ok(reason.includes('checks'), path);
    }
  });

  test('gate files ignore case and cover git config', () => {
    for (const path of ['ReView.md', '.GitHub/workflows/ci.yml', '.git/config']) assert.equal(asked(project.edit(path)), 'ask', path);
  });

  test('look-alikes pass', () => {
    for (const path of ['src/eslint_helper.js', 'docs/REVIEW-notes.md', 'src/tsconfig.ts', 'package.json', 'pyproject.toml', '.github/ISSUE_TEMPLATE/bug.md']) {
      assert.equal(asked(project.edit(path)), null, path);
    }
  });
});

const DENIED = [
  'git commit --no-verify -m wip',
  'git commit -n -m wip',
  'git commit -anm wip',
  'git push --no-verify',
  'git merge --no-verify topic',
  'git -c core.hooksPath=/dev/null commit -m x',
  'git -c core.hooksPath= commit -m x',
  'git config core.hooksPath /tmp/none',
  'git config --local core.hooksPath .nohooks',
  'git config --unset core.hooksPath',
  'git push --force',
  'git push -f origin main',
  'git push origin main --force-with-lease',
  'git push --force-with-lease=main:abc origin main',
  'git push --mirror backup',
  'git push origin +main',
  'git push origin +HEAD:refs/heads/main',
  'npm test && git commit --no-verify -m x',
  'cd repo; git push -f',
  'git -C sub push -f',
  'git --git-dir=.git --work-tree=. push --force',
  'echo $(git push --force)',
  'true || git commit -n -m x',
  'ls | git push -f',
  'make\ngit push --force',
  'sudo git push -f',
  'GIT_TRACE=1 git push --force',
  'git --config-env=core.hooksPath=HOOKS commit -m x',
  'git --config-env core.hooksPath=HOOKS commit -m x',
  'if true; then git push -f; fi',
  'while true; do git push -f; done',
  '{ git push -f; }',
  '! git push -f',
  "bash -c 'git push -f'",
  'sh -c "git commit --no-verify -m x"',
  'eval "git push -f"',
  'git commit --no-verif -m x',
  'git push --mirro backup',
  'git push --force-w origin topic',
  'git push --forc',
  'sudo -u bob git push -f',
  'env -i git push -f',
  'timeout 10 git push -f',
  'nice git push -f',
  'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x',
  'g\\it push -f',
  'git commit -m x -n',
  'git push -uf origin topic',
  'GIT_CONFIG_PARAMETERS="\'core.hooksPath\'=\'/dev/null\'" git commit -m x',
  'export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null; git commit -m x',
  'diff <(git push -f) x',
  'exec -a foo git push -f',
  'git commit -uno --no-verify',
  'git commit -am x -n',
  'git commit -mdone --no-verify',
  'git push origin -- +topic',
  'git push -- origin +topic',
  'git config -- core.hooksPath /tmp/none',
  'git config --local -- core.hooksPath x',
  'git config --unset -- core.hooksPath',
  'git config -- core.hooksPath -nohooks',
];

const ALLOWED = [
  'git push',
  'git push origin main',
  "git commit -m 'skip with --no-verify next time'",
  'git commit -m "do not use git push --force"',
  'echo --no-verify --force',
  'git log --force',
  'git config --get core.hooksPath',
  'git config core.hooksPath',
  "git config --get core.hooksPath '^/'",
  'git commit -m "fix; git push -f now"',
  'git commit -m "a \\" --no-verify"',
  'git commit --allow-empty -mdone',
  'git commit -m"refactoring"',
  'git commit -uno -m x',
  'git commit -m -n',
  'git commit --message -n',
  'git config core.hooksPath 2>/dev/null || echo none',
  'git config core.hooksPath > out.txt',
  'git push -o ci.skip origin topic',
  'git push --follow-tags',
  'echo git push -f',
  'git commit -am -n',
  'git commit -m "x" -- -n',
  'git push origin -- --force',
  'git config -- core.hooksPath',
  'git config --get -- core.hooksPath',
  'git status',
  'grep -- --no-verify docs/notes.md',
  'git push --tags',
  'git add -f build/out.txt',
  'git commit --amend -m x',
];

describe('shell commands (AC-4)', () => {
  test('bypasses are denied', () => {
    for (const command of DENIED) assert.notEqual(bypass(command), null, command);
  });

  test('ordinary commands pass', () => {
    for (const command of ALLOWED) assert.equal(bypass(command), null, command);
  });

  test('the hook denies a bypass with the reason and how to run it yourself', () => {
    for (const command of DENIED.slice(0, 6)) {
      const [decision, reason] = project.bash(command);
      assert.equal(decision, 'deny', command);
      assert.ok(reason.includes('!'), command);
    }
  });

  test('the hook gives no decision for an ordinary command', () => {
    for (const command of ALLOWED.slice(0, 6)) assert.equal(asked(project.bash(command)), null, command);
  });

  test('the hook and the function agree on every command', () => {
    for (const command of [...DENIED.slice(6, 16), ...ALLOWED.slice(6, 16)]) {
      assert.equal(project.bash(command)[0], bypass(command) === null ? null : 'deny', command);
    }
  });
});

describe('fail open (AC-5)', () => {
  test('bad input gives no decision', () => {
    for (const raw of ['', 'not json', '[]', 'null', '{"tool_name": 3}', '{"tool_name": "Edit"}', '{"tool_name": "Bash", "tool_input": {"command": 5}}']) {
      assert.equal(project.runGuard({}, raw), '', raw);
    }
  });

  test('an unknown tool gives no decision', () => {
    assert.equal(project.runGuard({ tool_name: 'Read', tool_input: { file_path: project.path('.env') } }), '');
  });

  test('an unreadable project.yaml gives no decision', () => {
    mkdirSync(project.path('.nexus/project.yaml'), { recursive: true });
    assert.equal(project.runGuard({ tool_name: 'Edit', tool_input: { file_path: project.path('.env') } }), '');
  });
});

describe('running the script', () => {
  test('a guard run through a linked folder still decides', () => {
    // The temporary folder of macOS is itself behind a link (/var), and a plugin folder can be linked too.
    const scripts = join(project.temp.path, 'plugin', 'skills', 'nexus', 'scripts');
    mkdirSync(scripts, { recursive: true });
    copyFileSync(GUARD, join(scripts, 'guard.mjs'));
    const link = join(project.temp.path, 'linked-plugin');
    symlinkSync(join(project.temp.path, 'plugin'), link);
    const result = runNode(join(link, 'skills', 'nexus', 'scripts', 'guard.mjs'), [], {
      input: JSON.stringify({ cwd: project.root, tool_name: 'Bash', tool_input: { command: 'git push -f' } }),
      cwd: project.root,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal((JSON.parse(result.stdout) as { hookSpecificOutput: { permissionDecision: string } }).hookSpecificOutput.permissionDecision, 'deny');
  });

  test('the guard answers within a second', () => {
    const started = performance.now();
    project.edit('.env');
    project.bash('git push -f');
    assert.ok((performance.now() - started) / 2 < 1000, 'the guard took a second or more');
  });
});
