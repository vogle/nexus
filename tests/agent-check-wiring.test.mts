// Tests for the wording that wires the agent check (skills/nexus/scripts/agent-check.mts) into the product: the core
// skill's allowed-tools and section, the status workflow's step, and the one line in each pack's agent contract. The
// script itself is tested in agent-check.test.mts. Plain text checks.
// Run: node --test tests/agent-check-wiring.test.mts

import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { read, REPO } from './helpers/core.mts';

const PACKS = ['dev', 'arch', 'qa', 'idea', 'ui'] as const;
const CORE = join(REPO, 'skills/nexus');
const STATUS = read(join(CORE, 'workflows/status.md'));
const CORE_SKILL = read(join(CORE, 'SKILL.md'));
// The command a pack's SKILL.md writes: Claude Code fills in ${CLAUDE_PROJECT_DIR} in SKILL.md only, so the contract and the
// workflows never write the variable themselves.
const COMMAND = 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/agent-check.mts" "${CLAUDE_PROJECT_DIR}" --host claude --fail-on-older';
const CORE_COMMAND = 'node "${CLAUDE_SKILL_DIR}/scripts/agent-check.mts" "${CLAUDE_PROJECT_DIR}"';

function allowedTools(skill: string): string {
  const match = /^allowed-tools: (.*)$/m.exec(skill);
  assert.ok(match, 'no allowed-tools line');
  return match[1] as string;
}

/** The text of a "## <heading>" section, up to the next "## " line. */
function sectionOf(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(`## ${heading}`);
  assert.notEqual(start, -1, `no "## ${heading}" heading`);
  const rest = lines.slice(start + 1);
  const next = rest.findIndex((line) => line.startsWith('## '));
  return (next === -1 ? rest : rest.slice(0, next)).join('\n');
}

describe('the core skill', () => {
  test('the script exists and the core skill may run it without a prompt', () => {
    assert.ok(statSync(join(CORE, 'scripts/agent-check.mts')).isFile());
    assert.ok(allowedTools(CORE_SKILL).includes('Bash(node "${CLAUDE_SKILL_DIR}/scripts/agent-check.mts" *)'));
  });

  test('a section names the script, its flags, its states and what it never does', () => {
    const section = sectionOf(CORE_SKILL, 'Installed agent copies');
    for (const needle of ['scripts/agent-check.mts <project> [--host <claude|codex>] [--json] [--fail-on-older]', '`missing`', '`up to date`',
      '`older version`', '`newer version`', '`edited`', '`no marker`', '`unreadable`', 'writes nothing',
      'workflows/status.md', 'references/agent-contract.md']) {
      assert.ok(section.includes(needle), `missing: ${needle}`);
    }
  });
});

describe('the project folder comes from SKILL.md', () => {
  test('the core skill defines <agent-check> with the filled project folder, and says a workflow never writes the variable', () => {
    const section = sectionOf(CORE_SKILL, 'Installed agent copies');
    assert.ok(section.includes(`\`<agent-check>\` means \`${CORE_COMMAND}\``));
    assert.ok(section.includes('a workflow never writes the variable itself'));
  });

  test('no workflow or reference writes ${CLAUDE_PROJECT_DIR} in an agent-check command', () => {
    const files = [join(CORE, 'workflows/status.md'), ...PACKS.map((p) => join(REPO, `skills/nexus-${p}/references/agent-contract.md`))];
    for (const file of files) {
      for (const line of read(file).split('\n').filter((l) => l.includes('agent-check'))) {
        assert.ok(!line.includes('${CLAUDE_PROJECT_DIR}'), `${file}: ${line.slice(0, 120)}`);
      }
    }
  });

  for (const pack of PACKS) {
    test(`${pack}: SKILL.md writes the command with the project folder, and the Codex substitutions`, () => {
      const skill = read(join(REPO, `skills/nexus-${pack}/SKILL.md`));
      const lines = skill.split('\n').filter((l) => l.startsWith('The agent check ('));
      assert.equal(lines.length, 1);
      for (const needle of [`\`${COMMAND}\``, 'fills in `${CLAUDE_PROJECT_DIR}` here, in `SKILL.md`', 'a shell can inherit another value',
        'In Codex, write the project folder in place of `${CLAUDE_PROJECT_DIR}` and `--host codex` in place of `--host claude`']) {
        assert.ok((lines[0] as string).includes(needle), `missing: ${needle}`);
      }
    });
  }
});

describe('the status workflow', () => {
  const step = STATUS.slice(STATUS.indexOf('1c. **Agent copies.**'), STATUS.indexOf('2. **Older layout.**'));

  test('step 1c runs <agent-check>, with the Claude Code rows left out under a plugin install', () => {
    assert.ok(step.length > 0, 'no step 1c');
    for (const needle of ['Run `<agent-check>` (`SKILL.md` → Installed agent copies)', 'writes nothing',
      'Skip this step when the script or `node` is missing']) {
      assert.ok(step.includes(needle), `missing: ${needle}`);
    }
  });

  test('it recommends the pack setup for an older or edited copy and never for a missing one', () => {
    for (const needle of ['`older version` or `edited`', '`/nexus:<pack> setup`', 'only after approval', 'A `missing` row, which means the folder exists but the file does not, is not a fault', '`unreadable` row is shown but not acted on']) {
      assert.ok(step.includes(needle), `missing: ${needle}`);
    }
  });

  test('a host with no agent folder in the project is skipped and named in the count line', () => {
    for (const needle of ['does not exist in the project is skipped', '`skipped: codex (no .codex/agents)`', 'not listed']) {
      assert.ok(step.includes(needle), `missing: ${needle}`);
    }
    assert.ok(sectionOf(CORE_SKILL, 'Installed agent copies').includes('A host whose agent folder does not exist in the project is skipped'));
  });

  test('under a plugin install the Codex rows are checked like a skill-folder install and only the Claude Code copies are leftovers', () => {
    for (const needle of ['Under a plugin install the plugin ships the Claude Code agents, so run `<agent-check> --host codex` instead',
      'the Codex agents are never in the plugin', 'Under a plugin install, also look for Claude Code copies',
      '`.claude/agents/<pack>-<role>.md` files with a `nexus-agent` marker line', 'the plugin agents are used first and the copies only confuse',
      'Do not run the Claude Code rows of the script there']) {
      assert.ok(step.includes(needle), `missing: ${needle}`);
    }
    assert.ok(!step.includes('.codex/agents/<pack>-<role>.toml'), 'a Codex copy is named as a leftover');
  });

  test('the table note and the next step name the older copies', () => {
    assert.ok(STATUS.includes('older agent copies)'));
    assert.ok(STATUS.includes('- a pack whose agent copies are `older version` or `edited` (step 1c): `/nexus:<pack> setup`;'));
  });

  test('step 1c sits after the packs step and before the older layout step', () => {
    assert.ok(STATUS.indexOf('1b. **Packs.**') < STATUS.indexOf('1c. **Agent copies.**'));
    assert.ok(STATUS.indexOf('1c. **Agent copies.**') < STATUS.indexOf('2. **Older layout.**'));
  });
});

describe('the pack agent contracts', () => {
  for (const pack of PACKS) {
    const contract = read(join(REPO, `skills/nexus-${pack}/references/agent-contract.md`));
    const skill = read(join(REPO, `skills/nexus-${pack}/SKILL.md`));

    test(`${pack}: one line has the parent run the check once, before the first handoff, and go on`, () => {
      const lines = contract.split('\n').filter((line) => line.includes('the parent runs the agent check once'));
      assert.equal(lines.length, 1);
      const line = lines[0] as string;
      for (const needle of ['Unless this is Claude Code with the plugin (it ships the agents itself)', 'once, before the first handoff of a session',
        'the command in `SKILL.md` that ends in `--fail-on-older`, which has the project folder filled in',
        'On exit 1', 'in one line', '`/nexus:<pack> setup`', 'then go on', 'The agent never runs it']) {
        assert.ok(line.includes(needle), `missing: ${needle}`);
      }
    });

    test(`${pack}: the pack skill may run the command without a prompt`, () => {
      assert.ok(allowedTools(skill).includes('Bash(node "${CLAUDE_SKILL_DIR}/../nexus/scripts/agent-check.mts" *)'));
    });
  }
});
