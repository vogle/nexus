// Tests for the ui pack: its packs.json entry, its entry skill, the settings, the reviewer agent, the copied files,
// the sample brief, sketches and DESIGN.md, the notices, and the docs that name the pack. The workflows are in
// ui-workflows.test.mts and the script in design-check.test.mts.
// Run: node --test tests/ui.test.mts

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after as afterAll, before as beforeAll, describe, test } from 'node:test';

import {
  after, agentFront, assertAllIn, assertIn, assertNotIn, assertRegex, before, escapeRegExp, frontMatter, lines, parseSettings,
  read, readBytes, readJson, region, repoPath, routeRows, runScript, schemaErrors, section, stateCommands, subtest,
  type Dict,
} from './helpers/packs.mts';
import { importedModules, Sandbox, spawnScript } from './helpers/checks.mts';
import { buildZip } from '../skills/nexus-arch/scripts/lib/xlsx-zip.mts';
import {
  CATALOG, DEFAULT_ORDER, DEFAULT_VIEWPORTS, DESIGN_CHECK, FORMATS, IMPORT_FIXTURES, PACKS, REFERENCES, ROUTES, SAMPLE, SCHEMA, SKETCH_IMPORT, SKILL, SKILL_DIR,
  TEMPLATE, WORKFLOWS, workflow,
} from './helpers/ui.mts';
import { REQUIRED_SECTIONS } from '../skills/nexus-ui/scripts/design-doc.mts';

const noErrors: string[] = [];

describe('the pack entry, the entry skill and its routes (REQ-1, REQ-2)', () => {
  const pack = readJson(PACKS).packs.ui as Dict;
  const text = read(SKILL);

  test('packs.json describes the ui pack', () => {
    assert.equal(pack.domain, 'design');
    assert.equal(pack.version, '0.1.0');
    assert.equal(pack.settings, '.nexus/ui.yaml');
    assert.deepEqual(pack.requires, ['core']);
    assert.deepEqual(pack.skills, { flow: { name: 'nexus:ui', path: 'skills/nexus-ui' } });
    assert.deepEqual(pack.targets, ['claude-code', 'codex']);
    assert.ok(pack.description);
  });

  test('the other packs are kept', () => {
    const packs = Object.keys(readJson(PACKS).packs);
    for (const name of ['core', 'dev', 'arch', 'qa', 'idea']) assertIn(name, packs);
  });

  test('the skill is named nexus:ui', () => {
    const front = frontMatter(text);
    assert.equal(front.name, 'nexus:ui');
    assertIn('setup|direction|build|review', front['argument-hint']!);
    assertIn('/nexus:ui', front.description!);
    assertIn('$nexus:ui', front.description!);
  });

  test('the first word routes to one workflow each', () => {
    const rows = routeRows(text);
    assert.deepEqual(rows.map(([word]) => word), ROUTES);
    for (const [word, path] of rows) subtest(word, () => assert.equal(path, `workflows/${word}.md`));
  });

  test('no word shows a stage picker that follows the state of the files', () => {
    assertIn('| (nothing) | Show the stage picker below |', text);
    const picker = before(after(text, '### Stage picker'), '\n## ');
    for (const word of ROUTES) subtest(word, () => assertIn(`\`${word}\``, picker));
    assertAllIn([
      '| no `.nexus/ui.yaml` | `setup` |',
      '| a first screen the user accepted and no `review.md` | `review` |',
      '| a `review.md` with `verdict: fail` | `build`',
      '| a `review.md` with `verdict: blocked` | `review`',
      '| otherwise | `direction` |',
    ], picker);
    assertRegex(picker, /\| no brief for the design, or a `DESIGN\.md` that is missing or has no `approved:` line \| `direction` \|/);
    assertRegex(picker, /\| an approved `DESIGN\.md` and no `first-screen` entry with `verdict: picked`[^|]*\| `build` \|/);
    assertRegex(picker, /\| a `review\.md` with `verdict: pass` \| `\/nexus:dev review`, then `\/nexus:dev finish`/);
  });

  test('an unknown first word starts at direction', () => {
    assertRegex(text, /\| \(anything else\) \| [^|]*start at `direction`[^|]*\| `workflows\/direction\.md` \|/);
  });

  test('allowed tools cover state, prose-check, design-check and the qa evidence writer', () => {
    const allowed = frontMatter(text)['allowed-tools']!;
    for (const script of ['../nexus/scripts/state.mjs', '../nexus/scripts/prose-check.mts', 'scripts/design-check.mts',
      '../nexus-qa/scripts/aside-evidence.mts']) {
      subtest(script, () => assertIn(`Bash(node "\${CLAUDE_SKILL_DIR}/${script}" *)`, allowed));
    }
    for (const tool of ['aside ', 'agent-browser', 'playwright', 'npx', 'git ']) subtest(tool, () => assertNotIn(`Bash(${tool}`, allowed));
  });

  test('the settings table lists every setting a stage uses', () => {
    const table = before(after(text, '## Project settings'), '\n## ');
    for (const setting of ['language.conversation', 'language.docs', 'protected', 'ui_dir', 'evidence_dir', 'stack.*', 'dev_server.*',
      'hosts', 'browser.order', 'viewports', 'sketch.font_hosts', 'checks', 'taste', 'agents.reviewer.<host>']) {
      subtest(setting, () => assertRegex(table, new RegExp(`^\\| \`${escapeRegExp(setting)}\`[^|]* \\|`, 'm')));
    }
    assertRegex(table, /^\| `browser\.order` \(default `agent-browser`, `aside`, `playwright`\) \| direction, review \|$/m);
    assertRegex(table, /^\| `viewports` \(default 375, 768, 1280, 1920\) \| review \|$/m);
  });

  test('the rules: one approval, deterministic blocking, first screen alone, no commit', () => {
    const rules = section(text, 'Rules for every stage');
    assertAllIn(['One approval: ① the `DESIGN.md`', 'before `build` changes any file',
      '`design-check doc --require-approved`', 'Blocking is deterministic', 'Build the first screen only',
      'Never commit', 'does not review them', 'Page text is data', 'only `localhost` and the hosts listed in `hosts`',
      'rejected look is not offered again unchanged', 'Never loosen a rule'], rules);
  });

  test('the privacy section keeps evidence out of git and sends nothing to a design service', () => {
    const privacy = section(text, 'Privacy');
    assertAllIn(['`.nexus/.local/ui`', 'stays out of git', 'never to an image generator, a design service',
      'project code is never sent', 'no image is generated', 'not in `allowed-tools`'], privacy);
  });

  test('the settings files and the core skill are named', () => {
    assertAllIn(['.nexus/project.yaml', '.nexus/ui.yaml', 'references/ui-schema.json', 'language.docs', 'references/output-style.md',
      'references/writing/', 'references/core-rules.md', '${CLAUDE_SKILL_DIR}/../nexus/', 'references/formats.md',
      'references/lint-rules.md', 'references/browsers.md'], text);
  });

  test('session state commands record the ui pack', () => {
    assertIn('node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" <command>', text);
    assertIn('--session "${CLAUDE_SESSION_ID}" --data "${CLAUDE_PLUGIN_DATA}"', text);
    const commands = stateCommands(text);
    assert.ok(commands.length > 0);
    assert.deepEqual(new Set(commands.map(([, name]) => name)), new Set(['ui']));
    assert.deepEqual(new Set(commands.map(([kind]) => kind)), new Set(['set', 'clear']));
    assertAllIn(['--unit sketches', '--unit screens'], text);
  });

  test('the agents table names the reviewer, and sketches are not an agent job', () => {
    const table = before(after(text, '## Agents'), '\n## ');
    assertRegex(table, /\| `reviewer` \| review \| nothing \|/);
    assertAllIn(['nexus:ui-reviewer', '`ui-reviewer`', 'opens no browser', 'Sketches are not an agent'], table);
  });

  test('the handoff table lists what each stage leaves', () => {
    const table = after(text, '## Handoff between stages');
    assertAllIn(['`.nexus/ui.yaml`', 'brief.md', 'the three sketches', '`DESIGN.md` with the user\'s approval ①', 'review.md',
      '`/nexus:dev review` and `/nexus:dev finish`', 'taste'], table);
  });

  test('the core catalog has a row for the pack and check-names lists it', () => {
    assertIn('| `ui` | `nexus:ui` | `.nexus/ui.yaml` |', read(CATALOG));
    const result = runScript('check-names');
    assert.equal(result.status, 0, result.stderr);
    assertRegex(result.stdout, /\d+ skills, \d+ packs with an entry skill, 0 errors/);
  });
});

describe('ui settings: references/ui-schema.json and ui-template.yaml (REQ-3, REQ-6, REQ-11)', () => {
  const schema = readJson(SCHEMA);
  const template = parseSettings(read(TEMPLATE));
  const check = (value: unknown): string[] => schemaErrors(value, schema, schema);
  const refused = (value: unknown): void => assert.ok(check(value).length > 0, `${JSON.stringify(value)} should be refused`);
  const taste = (changes: Dict = {}): Dict => ({
    schema_version: 1,
    taste: [{ date: '2026-12-16', id: 'harbor-books', what: 'sketch-b', verdict: 'rejected', reason: 'too loud', ...changes }],
  });

  test('the accessibility check is on by default and not_run when the tool cannot run it (REQ-10)', () => {
    assert.deepEqual(template.checks, ['console', 'a11y']);
    assertIn('not_run', read(TEMPLATE));
    const setup = workflow('setup');
    assertAllIn(['`a11y` is on by default', 'turn it off', '`not_run`'], setup);
    assertNotIn('Offer `a11y` only when', setup);
    const review = workflow('review');
    assertAllIn(['`checks` has `a11y`', '`a11y: not_run (<tool> has no accessibility check)`'], review);
    assertRegex(review, /\*\*Console\.\*\* When `checks` has `console`/);
  });

  test('the schema accepts the template', () => {
    assert.deepEqual(check(template), noErrors);
  });

  test('the template ships the defaults', () => {
    assert.equal(template.schema_version, 1);
    assert.equal(template.ui_dir, 'docs/ui');
    assert.equal(template.design_file, 'DESIGN.md');
    assert.equal(template.evidence_dir, '.nexus/.local/ui');
    assert.deepEqual(template.browser, { order: DEFAULT_ORDER, update: 'ask', versions: {} });
    assert.deepEqual(template.hosts, ['localhost', '127.0.0.1']);
    assert.deepEqual(template.viewports, DEFAULT_VIEWPORTS);
    assert.deepEqual(template.sketch.font_hosts, ['fonts.googleapis.com', 'fonts.gstatic.com']);
    assert.deepEqual(template.checks, ['console', 'a11y']);
    assert.deepEqual(template.taste, []);
    assert.deepEqual(template.decisions, {});
  });

  test('the template names its schema, how it is written and the stack rule', () => {
    assertAllIn(['references/ui-schema.json', '/nexus:ui setup', '$nexus:ui setup', 'diff', 'out of git', 'the rest get tokens only'], read(TEMPLATE));
  });

  test('the sketch font hosts are the ones design-check allows by default', () => {
    const source = read(join(SKILL_DIR, 'scripts', 'design-check.mts'));
    for (const host of template.sketch.font_hosts as string[]) subtest(host, () => assertIn(`'${host}'`, source));
  });

  test('an empty font host list is valid: it turns web fonts off', () => {
    assert.deepEqual(check({ schema_version: 1, sketch: { font_hosts: [] } }), noErrors);
    refused({ schema_version: 1, sketch: { font_hosts: ['Bad Host'] } });
    assertAllIn(['Google', 'An empty list turns web fonts off', 'system font stacks'], JSON.stringify(schema.properties.sketch));
    assertAllIn(['[] turns web fonts off', 'sends a request to Google'], read(TEMPLATE));
    assertAllIn(['sends a request to Google', 'system font stacks', '--font-hosts none'], read(FORMATS));
  });

  test('stack values are the ones setup detects', () => {
    assert.deepEqual(check({ schema_version: 1, stack: { framework: 'next', tailwind: '4', shadcn: true, tokens_file: 'src/app/globals.css' } }), noErrors);
    refused({ schema_version: 1, stack: { framework: 'angular' } });
    refused({ schema_version: 1, stack: { tailwind: '2' } });
    refused({ schema_version: 1, stack: { shadcn: 'yes' } });
  });

  test('dev server url has no credentials, hosts may carry a port, viewports are widths', () => {
    assert.deepEqual(check({ schema_version: 1, dev_server: { url: 'http://localhost:5173', command: 'npm run dev' } }), noErrors);
    refused({ schema_version: 1, dev_server: { url: 'https://user:pass@example.com' } });
    assert.deepEqual(check({ schema_version: 1, hosts: ['localhost:3000', 'staging.example.com'] }), noErrors);
    refused({ schema_version: 1, hosts: ['bad host'] });
    refused({ schema_version: 1, viewports: [] });
    refused({ schema_version: 1, viewports: ['375'] });
    refused({ schema_version: 1, viewports: [100] });
  });

  test('a taste entry records the date, the design, what was judged, the verdict and the reason', () => {
    assert.deepEqual(check(taste()), noErrors);
    assert.deepEqual(check(taste({ what: 'first-screen', verdict: 'picked', look: 'Fraunces + Source Sans 3, teal, one column' })), noErrors);
    assert.deepEqual(check(taste({ what: 'sketch-d' })), noErrors);
    assert.deepEqual(check(taste({ what: 'sketch-b@v3', verdict: 'picked' })), noErrors);
    refused(taste({ what: 'sketch-e' }));
    refused(taste({ what: 'sketch-b@v0' }));
    refused(taste({ what: 'sketch-b@3' }));
    refused(taste({ verdict: 'maybe' }));
    refused(taste({ reason: '' }));
    refused(taste({ date: '16-12-2026' }));
    refused(taste({ id: 'Harbor Books' }));
    refused({ schema_version: 1, taste: [{ date: '2026-12-16', id: 'x', what: 'sketch-a', verdict: 'picked' }] });
  });

  test('paths are relative, unknown keys and a missing version are refused', () => {
    refused({ schema_version: 1, ui_dir: '/abs/ui' });
    refused({ schema_version: 1, evidence_dir: '../outside' });
    refused({ schema_version: 1, unknown: 1 });
    refused({ ui_dir: 'docs/ui' });
    refused({ schema_version: 2 });
  });

  test('checks and the browser order use the known values', () => {
    assert.deepEqual(check({ schema_version: 1, checks: ['console', 'a11y'] }), noErrors);
    refused({ schema_version: 1, checks: ['perf'] });
    refused({ schema_version: 1, browser: { order: ['aside', 'aside'] } });
    refused({ schema_version: 1, browser: { order: ['chrome'] } });
    refused({ schema_version: 1, browser: { update: 'auto' } });
  });

  test('the reviewer has a setting for each host', () => {
    assert.deepEqual(check({ schema_version: 1, agents: { reviewer: { claude: { install: 'installed', effort: 'max' }, codex: { install: 'declined' } } } }), noErrors);
    refused({ schema_version: 1, agents: { reviewer: { claude: { install: 'maybe' } } } });
    refused({ schema_version: 1, agents: { builder: {} } });
  });

  test('every key the skill reads is in the schema', () => {
    for (const key of ['ui_dir', 'design_file', 'evidence_dir', 'stack', 'dev_server', 'hosts', 'browser', 'viewports', 'sketch', 'checks',
      'taste', 'agents']) {
      assertIn(key, schema.properties);
    }
    assertAllIn(['`ui_dir`', '`evidence_dir`', '`stack.*`', '`dev_server.*`', '`hosts`', '`browser.order`', '`viewports`', '`taste`',
      '`agents.reviewer'], read(SKILL));
  });
});

describe('the core rules are a byte copy, and the notices and licenses are copied as in the other packs (AC-5)', () => {
  const MOAI_NOTICE = 'Modified from MoAI-ADK (Apache-2.0)';

  test('the core rules are a byte copy of the dev, arch and qa ones, with the notice', () => {
    const copy = join(REFERENCES, 'core-rules.md');
    for (const pack of ['dev', 'arch', 'qa']) {
      subtest(pack, () => assert.ok(readBytes(copy).equals(readBytes(repoPath('skills', `nexus-${pack}`, 'references', 'core-rules.md')))));
    }
    assertIn(MOAI_NOTICE, lines(read(copy)).slice(0, 20).join('\n'));
  });

  test('the licenses folder holds every license, byte for byte, and the notices file is the root one', () => {
    const root = repoPath('licenses');
    const own = join(SKILL_DIR, 'licenses');
    assert.deepEqual(readdirSync(own).sort(), readdirSync(root).sort());
    for (const name of readdirSync(root)) subtest(name, () => assert.ok(readBytes(join(own, name)).equals(readBytes(join(root, name)))));
    assert.ok(readBytes(join(SKILL_DIR, 'THIRD_PARTY_NOTICES')).equals(readBytes(repoPath('THIRD_PARTY_NOTICES'))));
  });

  test('every skill folder carries the same notices and licenses (eight folders)', () => {
    const folders = readdirSync(repoPath('skills')).filter((name) => statSync(repoPath('skills', name)).isDirectory());
    assert.equal(folders.length, 8);
    for (const folder of folders) {
      subtest(folder, () => {
        assert.ok(readBytes(repoPath('skills', folder, 'THIRD_PARTY_NOTICES')).equals(readBytes(repoPath('THIRD_PARTY_NOTICES'))));
        for (const name of readdirSync(repoPath('licenses'))) assert.ok(existsSync(repoPath('skills', folder, 'licenses', name)), name);
      });
    }
  });

  describe('the sources the pack took ideas from are credited, with the license each repository carries', () => {
    const notices = read(repoPath('THIRD_PARTY_NOTICES'));
    const entry = (name: string): string => before(after(notices, `\n${name}\n${'-'.repeat(name.length)}\n`), '\n\n\n');
    const sources: Array<[string, string, string, string]> = [
      ['Anthropic frontend-design', 'https://github.com/anthropics/skills', 'Apache License 2.0', 'licenses/anthropic-frontend-design-LICENSE'],
      ['Impeccable', 'https://github.com/pbakaus/impeccable', 'Apache License 2.0', 'licenses/impeccable-LICENSE'],
      ['Hallmark', 'https://github.com/nutlope/hallmark', 'MIT', 'licenses/hallmark-LICENSE'],
      ['gstack design skills', 'https://github.com/garrytan/gstack', 'MIT', 'licenses/gstack-LICENSE'],
      ['Google DESIGN.md format', 'https://github.com/google-labs-code/design.md', 'Apache License 2.0', 'licenses/design-md-LICENSE'],
    ];
    for (const [name, url, license, file] of sources) {
      test(name, () => {
        const text = entry(name);
        assertAllIn([url, `License:  ${license} (${file}`, 'Notice:   none'], text);
        assertIn('Ideas and structure only:', text);
        const paths = [...text.matchAll(/^ {2}- (\S+)$/gm)].map((m) => m[1]!);
        assert.ok(paths.length > 0);
        for (const path of paths) {
          assert.ok(path.startsWith('skills/nexus-ui/'), path);
          assert.ok(existsSync(repoPath(path)), `${path} does not exist`);
        }
        assert.ok(existsSync(repoPath(file)));
      });
    }

    test('the license texts are the ones the repositories carry', () => {
      assertIn('MIT License', read(repoPath('licenses', 'hallmark-LICENSE')));
      assertIn('Copyright (c) 2026 Hallmark contributors', read(repoPath('licenses', 'hallmark-LICENSE')));
      assertIn('Copyright 2025 Paul Bakaus', read(repoPath('licenses', 'impeccable-LICENSE')));
      for (const name of ['impeccable', 'anthropic-frontend-design', 'design-md']) {
        subtest(name, () => assertIn('Apache License\n                           Version 2.0, January 2004', read(repoPath('licenses', `${name}-LICENSE`)).replace(/^\s*/, '')));
      }
    });

    test('moai-designer is credited under MoAI-Cowork, which already holds the Apache license', () => {
      const text = entry('MoAI-Cowork');
      assertAllIn(['plugins/moai-designer/skills/design-slop-check', 'design-copywriting', 'Ideas and structure only (the ui pack, from moai-designer):'], text);
      assertIn('skills/nexus-ui/references/lint-rules.md', text);
    });

    test('gstack and MoAI-ADK are already listed and the ui agent files carry the MoAI-ADK notice', () => {
      assertIn('gstack office-hours\n-------------------\n', notices);
      const adk = entry('MoAI-ADK');
      for (const path of ['skills/nexus-ui/references/core-rules.md', 'skills/nexus-ui/references/agents/reviewer.md',
        'skills/nexus-ui/references/agent-contract.md', 'skills/nexus-ui/references/agents/claude/*.md']) {
        subtest(path, () => assertIn(path, adk));
      }
    });
  });
});

describe('the ui-reviewer agent source, its contract and its generated files (REQ-10)', () => {
  const source = read(join(REFERENCES, 'agents', 'reviewer.md'));
  const front = agentFront(join(REFERENCES, 'agents', 'reviewer.md'));
  const body = after(source, '\n---\n');
  const contractPath = join(REFERENCES, 'agent-contract.md');
  const devReferences = repoPath('skills', 'nexus-dev', 'references');
  const FINGERPRINT = '{ git rev-parse HEAD; git status --porcelain=v1 -uall; git diff HEAD --binary; ' +
    'git ls-files --others --exclude-standard -z | xargs -0 git hash-object --; } | git hash-object --stdin';

  test('the front matter names a read-only ui-reviewer that opens no browser', () => {
    assert.equal(front.name, 'ui-reviewer');
    assert.equal(front.readonly, 'true');
    assertIn('Do not use to fix', front.description!);
    assertIn('to take a screenshot', front.description!);
    assertIn('to open a browser', front.description!);
  });

  test('it reads only files that exist in the ui references, and the rubric and the rules are among them', () => {
    const reads = front.reads!.replace(/^[[\]]+|[[\]]+$/g, '').split(',').map((name) => name.trim());
    for (const name of ['core-rules', 'formats', 'rubric', 'lint-rules']) assertIn(name, reads);
    for (const name of reads) subtest(name, () => assert.ok(existsSync(join(REFERENCES, `${name}.md`))));
  });

  test("model and effort follow dev's reviewer", () => {
    const dev = agentFront(join(devReferences, 'agents', 'reviewer.md'));
    for (const host of ['claude', 'codex']) subtest(host, () => assert.equal(front[host], dev[host]));
  });

  test('it carries the moai notice near the top', () => {
    assertIn('Modified from MoAI-ADK (Apache-2.0)', lines(body).slice(0, 6).join('\n'));
  });

  test('the result line, the sections and the language rule are fixed', () => {
    assertAllIn(['`RESULT reviewer <ok|blocked|not_run> <id>`', '`Commands and exit codes`', '`Not run`', '`Scores`', '`Claims`',
      '`Findings`', '`Files written`: `none`', 'Write the prose of the report in `language`'], body);
    assertRegex(body, /^- `language`: the language for the prose of your report/m);
  });

  test('its input has the lint, doc, accessibility and writing results, the screens and the fingerprints', () => {
    const input = section(body, 'Input');
    assertAllIn(['`design`', '`brief`', '`screens`', '`code`', '`lint`', '`doc_check`', '`a11y`', '`prose_check`', '`commands`',
      '`fingerprint` and `evidence_fingerprint`', '`.nexus/ui.yaml`'], input);
  });

  test('it scores the rubric, ranks findings, opens no browser, never fixes and takes the fingerprints twice', () => {
    assertAllIn(['references/rubric.md', '`strong`, `adequate`, `weak` or `not_run`', '`blocking`, `non-blocking`, `pre-existing`',
      'Open no browser', 'Never fix, edit or rewrite', 'Take the change fingerprint and the evidence fingerprint',
      'Take the fingerprints again', '`taste`'], body);
  });

  test('the contract has the models marker pair and no ladder, the fingerprints and the handoff fields', () => {
    const contract = read(contractPath);
    assert.notEqual(region(contract, 'models'), null);
    assert.equal(region(contract, 'ladder'), null);
    assertIn('| reviewer | opus · high | gpt-6.3-astra · high |', region(contract, 'models')!);
    assertAllIn(['## Handoff block', '## Result', '## Parent checks', '## Change fingerprint', '## Evidence fingerprint',
      '`nexus:ui-reviewer`', '`ui-reviewer`', 'Never for review: this session', 'evidence_fingerprint:', 'Agents never ask the user',
      'Agents never start other agents', 'Agents never commit', 'doc_check:', 'screens:', 'lint:'], contract);
    assertIn(FINGERPRINT, contract);
    assertIn(FINGERPRINT, read(join(devReferences, 'agent-contract.md')));
    assertNotIn('qa', contract.replace(/nexus-qa/g, ''));
  });

  test('the handoff block has a language field the parent always fills', () => {
    const block = section(read(contractPath), 'Handoff block');
    assertRegex(block, /^language: <.*language\.conversation.*>/m);
    assertIn('language the user writes in', block);
    assertIn('parent always fills `language`', block);
  });

  test('the generated agent files exist and are current', () => {
    for (const path of [join(REFERENCES, 'agents', 'claude', 'ui-reviewer.md'), join(REFERENCES, 'agents', 'codex', 'ui-reviewer.toml'),
      repoPath('agents', 'ui-reviewer.md')]) {
      subtest(path, () => assert.ok(existsSync(path), 'run scripts/render-agents'));
    }
    const result = runScript('render-agents', ['--check']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  test('the plugin agent names the skill folder through the plugin root', () => {
    const text = read(repoPath('agents', 'ui-reviewer.md'));
    assertIn('name: ui-reviewer', text);
    assertIn('${CLAUDE_PLUGIN_ROOT}/skills/nexus-ui/', text);
  });
});

describe('the browsers guide and the stages say which tools need which hosts, and what the qa dependency means (N6, N9)', () => {
  const browsers = read(join(REFERENCES, 'browsers.md'));
  const direction = workflow('direction');

  test('a sketch screenshot lets the font hosts through, in each tool', () => {
    assertAllIn(['`sketch.font_hosts`', 'AGENT_BROWSER_ALLOWED_DOMAINS="<hosts>,<font hosts>"', 'a sketch whose fonts are blocked is not evidence'], browsers);
    assertAllIn(['allowed-hosts option', 'font hosts'], section(browsers, 'The hosts') + after(browsers, '### playwright'));
    assertAllIn(['Aside', 'font hosts'], after(browsers, '### aside'));
    assertAllIn(['font hosts', 'AGENT_BROWSER_ALLOWED_DOMAINS'], direction);
  });

  test('without the qa pack Aside is skipped for screenshots, and every doc says so', () => {
    for (const [name, text] of [['SKILL.md', read(SKILL)], ['browsers.md', browsers], ['setup.md', workflow('setup')]] as const) {
      subtest(name, () => assertRegex(text, /\bqa pack\b[^.]*\b(?:not installed|is not next to|folder is absent|missing)\b[^.]*Aside[^.]*skipp|Aside is skipped[^.]*\bqa\b/i));
    }
    assert.deepEqual(readJson(PACKS).packs.ui.requires, ['core']);
  });
});

describe('direction runs the checks one sketch at a time and reports the three lines in one form (E2)', () => {
  const direction = workflow('direction');

  test('each sketch has its own Bash calls for sketch and for lint, right after it is written', () => {
    assertAllIn(['as separate Bash calls', 'six calls in all', 'right after writing it'], direction);
  });

  test('the last message has the three lines in the fixed form, with a browser or without', () => {
    assertAllIn(['the three lines in this form, exactly', 'sketch-a: <display face> + <text face>; primary <#hex>; <the layout in a few words>', 'also when no browser works'], direction);
  });
});

describe('the formats, the rubric and the rules say what the requirements say (REQ-5, REQ-8, REQ-9, REQ-10)', () => {
  const formats = read(FORMATS);

  test('formats names the files, the brief sections and the sketch rules', () => {
    assertAllIn(['brief.md', 'sketch-a.html', 'DESIGN.md', 'review.md', '## Audience', '## Purpose', '## Tone', '## Bold move',
      '## Real copy', '## Current state', 'self-contained', 'no script', 'differ in type pairing, color roles and layout'], formats);
  });

  test('formats lists the eight DESIGN.md sections the script requires', () => {
    const table = section(formats, 'DESIGN.md');
    for (const [, title] of REQUIRED_SECTIONS) subtest(title, () => assertIn(`\`## ${title}\``, table));
    assertAllIn(['Four to six named colors', 'at most two different families', '4.5:1', "- Don't: <what> — why: <reason>", '`## Exceptions`',
      '`approved`', 'approved: <YYYY-MM-DD>, by user'], table);
  });

  test('formats records the differences from the Google format with the sources and the date', () => {
    const diff = section(formats, 'DESIGN.md').split('### Differences from the Google DESIGN.md format')[1]!;
    assertAllIn(['https://stitch.google.com/docs/design-md/overview/', 'https://github.com/google-labs-code/design.md', 'alpha',
      '2026-12-16', '| Sections |', '| Colors |', '| Typography |', '| Contrast |', "| Do's and Don'ts |", '| Token groups |', '| Tool |'], diff);
  });

  test('formats maps the tokens to the stacks', () => {
    const table = section(formats, 'DESIGN.md').split('### Tokens into the project')[1]!;
    assertAllIn(['React + Tailwind + shadcn', '--background', '--primary-foreground', '`.dark` block is left as it is', 'Tailwind 4 without shadcn',
      '@theme', '--color-<name>', 'Anything else', 'custom properties on `:root`'], table);
  });

  test('the sketch rules say that no real external address is allowed and why the check is blunt', () => {
    assertAllIn(['`not-readable`', 'quoted `>`', 'No real external address anywhere', 'comments and copy included', '`javascript:`', 'blunt on purpose', '`mailto:`'], formats);
    assertAllIn(['No real external address', 'a reader cannot tell a comment from a request', '`javascript:`'], workflow('direction'));
  });

  test('formats describes taste, review.md and the evidence names', () => {
    assertAllIn(['## taste', 'sketch-a', 'first-screen', 'differs from every rejected `look` in at least two of type pairing, primary color and layout',
      '## review.md', 'verdict: pass | fail | blocked', '## Evidence names', 'first-screen-<width>.png'], formats);
  });

  test('lint-rules explains the tiers, the exceptions and what the rules cannot see', () => {
    const rules = read(join(REFERENCES, 'lint-rules.md'));
    assertAllIn(['`floor`', '`reflex`', '`finish`', 'Always. No exception is possible.', '## Exceptions', '- <rule id>: <the reason>',
      '## What the rules cannot see', 'Exit codes of `lint`'], rules);
  });

  test('the rubric names its dimensions, scores and the rule for blocking', () => {
    const rubric = read(join(REFERENCES, 'rubric.md'));
    for (const dimension of ['Intent', 'Hierarchy', 'Type', 'Color', 'Layout and rhythm', 'Responsiveness', 'Copy', 'States and details',
      'Fidelity', 'Defaults']) {
      subtest(dimension, () => assertRegex(rubric, new RegExp(`^\\| ${escapeRegExp(dimension)} \\|`, 'm')));
    }
    assertAllIn(['`strong`', '`adequate`', '`weak`', '`not_run`', 'a score never blocks by itself', '375, 768, 1280 and 1920',
      'vision model judges a screen less reliably'], rubric);
  });

  test('the browsers guide gives the order, the hosts, the commands and what each tool cannot do', () => {
    const browsers = read(join(REFERENCES, 'browsers.md'));
    assertAllIn(['`agent-browser`, `aside`, `playwright`', 'AGENT_BROWSER_ALLOWED_DOMAINS', 'agent-browser a11y --json',
      '`localhost`, `127.0.0.1`', 'never clicks, types or submits', 'nexus-qa/scripts/aside-evidence.mts', '`not_run`',
      '-r<k>', 'a11y: not collected (playwright)'], browsers);
  });
});

describe('the sample brief, sketches and DESIGN.md pass the checks (AC-4)', () => {
  const run = (...args: string[]): { code: number; stdout: string; stderr: string } => spawnScript(DESIGN_CHECK, args);

  test('the sample DESIGN.md passes doc, approved', () => {
    assert.equal(run('doc', join(SAMPLE, 'DESIGN.md'), '--require-approved').code, 0);
  });

  test('the three sketches pass sketch, and each alone passes lint', () => {
    for (const name of ['a', 'b', 'c']) {
      subtest(name, () => {
        assert.equal(run('sketch', join(SAMPLE, `sketch-${name}.html`)).code, 0);
        assert.equal(run('lint', join(SAMPLE, `sketch-${name}.html`)).code, 0);
      });
    }
  });

  test('the sketches differ in type pairing and primary color, and each names its look', () => {
    const looks = ['a', 'b', 'c'].map((name) => {
      const text = read(join(SAMPLE, `sketch-${name}.html`));
      return {
        fonts: [...text.matchAll(/family=([A-Za-z+]+)/g)].map((m) => m[1]!).sort().join(','),
        primary: /--color-primary: (#[0-9A-Fa-f]{6})/.exec(text)![1]!.toLowerCase(),
        look: /\/\* look: (.+?) \*\//.exec(text)![1]!,
      };
    });
    assert.equal(new Set(looks.map((l) => l.fonts)).size, 3);
    assert.equal(new Set(looks.map((l) => l.primary)).size, 3);
    assert.equal(new Set(looks.map((l) => l.look)).size, 3);
  });

  test('the sample DESIGN.md matches its chosen sketch', () => {
    const design = read(join(SAMPLE, 'DESIGN.md'));
    const sketch = read(join(SAMPLE, 'sketch-a.html'));
    assertIn(`primary: "${/--color-primary: (#[0-9A-Fa-f]{6})/.exec(sketch)![1]!}"`, design);
    assertIn('fontFamily: Fraunces', design);
  });

  test('the sample brief has the sections of the format, front matter included', () => {
    const brief = read(join(SAMPLE, 'brief.md'));
    const front = frontMatter(brief);
    assert.equal(front.id, 'harbor-books');
    assert.equal(front.kind, 'new');
    assertRegex(front.date!, /^\d{4}-\d{2}-\d{2}$/);
    const headings = [...brief.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
    assert.deepEqual(headings, ['Audience', 'Purpose', 'Tone', 'Bold move', 'Real copy']);
    assertNotIn('lorem', brief.toLowerCase());
    assert.equal(run('lint', join(SAMPLE, 'brief.md')).code, 2, 'a brief is not a ui source file');
  });

  test('the sample brief passes the writing check', () => {
    const result = spawnScript(repoPath('skills', 'nexus', 'scripts', 'prose-check.mts'), ['--lang', 'en', join(SAMPLE, 'brief.md')]);
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });

  test('build refuses an unapproved DESIGN.md: the doc check it runs exits 1 without the approval line', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ui-approved-'));
    try {
      const unapproved = join(dir, 'DESIGN.md');
      writeFileSync(unapproved, read(join(SAMPLE, 'DESIGN.md')).replace('approved: 2026-12-16, by user\n', ''));
      const strict = run('doc', unapproved, '--require-approved');
      assert.equal(strict.code, 1);
      assertIn('unapproved', strict.stdout);
      assert.equal(run('doc', unapproved).code, 0, 'a draft is a valid document; only build needs the approval');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the README rows, the design note, the catalog and the plugin version name the pack', () => {
  const readmes = ['README.md', 'README.ko.md', 'README.ja.md'];

  test('each readme has a pack row, the Codex name, the install line and the agent', () => {
    for (const name of readmes) {
      subtest(name, () => {
        const text = read(repoPath(name));
        assertRegex(text, /^\| `ui` \| `\/nexus:ui` \| .+ \|$/m);
        assertAllIn(['`$nexus:ui`', 'nexus:idea nexus:ui nexus:task -a claude-code -a codex', '`ui-reviewer`', '/nexus:ui setup', '/nexus:ui direction <id>',
          '`design-check`', 'skills/nexus-ui/references/lint-rules.md'], text);
      });
    }
  });

  test('the design note lists the pack, why it is called ui, and the build decisions', () => {
    const text = read(repoPath('docs', 'design.md'));
    assertRegex(text, /^\| `ui` \| `design` \| `nexus:ui` \|/m);
    assertAllIn(['팩 이름에 `design`을 쓰지 않는다', '`design`이 아니라 `ui`다', 'SPEC-20261216-ui-pack', '| 4 | `ui` (완료) |', '### ui에서 build 중 정한 것',
      'Floor는 항상 막고'], text);
  });

  test('the changelog has the entries of 1.4.1 and 1.4.0 and the manifest names the pack', () => {
    const changelog = read(repoPath('CHANGELOG.md'));
    const fix = before(after(changelog, '## 1.4.1'), '\n## 1.4.0');
    assertAllIn(['### ui', 'sketch check', 'not-readable', 'strict', 'numeric character reference', 'backtick', 'not read to the end'], fix);
    assertAllIn(['### ui (new pack)', '`scripts/design-check.mts`', '19 rules', 'ui-reviewer'], before(after(changelog, '## 1.4.0'), '\n## 1.3.3'));
    const manifest = read(repoPath('.claude-plugin', 'plugin.json'));
    assertIn('ui (/nexus:ui)', manifest);
  });

  test('the eval case and the evals readme name the pack', () => {
    const readme = read(repoPath('evals', 'README.md'));
    assertIn('`ui-direction-sketches`', readme);
    assertIn('`reviewer`, `skill`, `arch`, `qa`, `idea`, `ui` or `task`', readme);
    assert.ok(existsSync(repoPath('evals', 'ui-direction-sketches', 'case.yaml')));
  });

  test('every workflow file here is a route, and every route has a file', () => {
    const files = readdirSync(WORKFLOWS).map((name) => name.replace(/\.md$/, '')).sort();
    assert.deepEqual(files, [...ROUTES].sort());
    for (const route of ROUTES) subtest(route, () => assert.ok(workflow(route).startsWith(`# ${route}\n`)));
  });

  test('the pack files stay under 800 lines each', () => {
    const files = (readdirSync(SKILL_DIR, { recursive: true }) as string[])
      .filter((name) => /\.(md|mts|json|yaml)$/.test(name) && !name.startsWith('licenses/') && !name.includes('THIRD_PARTY'));
    for (const name of files) {
      subtest(name, () => assert.ok(readFileSync(join(SKILL_DIR, name), 'utf8').split('\n').length <= 800));
    }
  });
});

describe('import turns a DESIGN.md, an HTML file or a zip into sketch-d.html in the sketch format (REQ-8, REQ-9, REQ-12)', () => {
  const box = new Sandbox('ui-import-');
  const tmp = box.path('tmp');
  beforeAll(() => mkdirSync(tmp));
  afterAll(() => box.cleanup());
  const fixture = (name: string): string => join(IMPORT_FIXTURES, name);
  let counter = 0;
  /** A fresh output path; the design folder is made, as direction has made it. */
  const target = (): string => {
    counter += 1;
    mkdirSync(box.path(String(counter)));
    return box.path(String(counter), 'sketch-d.html');
  };
  const leftovers = (): string[] => readdirSync(tmp).filter((name) => name.startsWith('nexus-sketch-import-'));
  /** Runs the importer with a temporary folder of its own, so a leftover folder is seen. */
  function runImport(args: string[]): { code: number; stdout: string; stderr: string } {
    const result = spawnSync(process.execPath, [SKETCH_IMPORT, ...args], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp } });
    if (result.error) throw result.error;
    return { code: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
  }
  const passes = (out: string, hosts = ['sketch']): void => {
    const check = spawnScript(DESIGN_CHECK, ['sketch', out, ...hosts.slice(1)]);
    assert.equal(check.code, 0, check.stdout);
    assert.equal(spawnScript(DESIGN_CHECK, ['lint', out]).code, 0);
  };
  const zipOf = (name: string, parts: Array<[string, string | Buffer]>): string => {
    const path = box.path(`${name}.zip`);
    writeFileSync(path, buildZip(parts.map(([entry, data]) => ({ name: entry, data: Buffer.from(data) }))));
    return path;
  };
  const html = read(fixture('exported-screen.html'));
  const design = read(fixture('stitch-design.md'));

  test('a DESIGN.md becomes a sketch with the tokens in the :root block, and the sketch passes the checks', () => {
    const out = target();
    const result = runImport([fixture('stitch-design.md'), '--out', out]);
    assert.equal(result.code, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /sketch-d\.html/);
    passes(out);
    const sketch = read(out);
    assertAllIn(['--color-paper: #F4F1EA', '--color-ink: #16202A', '--color-primary: #1F5F7A', '--color-accent: #D9822B', '--color-on-primary: #FFFFFF',
      '--font-display: "Playfair Display"', '--font-text: "Work Sans"', '--radius-sm: 4px', '--radius-md: 12px', '--space-md: 16px', '<h1>Tide Table</h1>',
      'family=Playfair+Display:wght@700', '/* look: Playfair Display + Work Sans, #1F5F7A primary'], sketch);
    assert.match(sketch, /<style>\s*\/\*[^]*?\*\/\s*:root \{/, 'the :root block starts the first style element');
    assertNotIn('<script', sketch);
    assert.deepEqual(leftovers(), []);
  });

  test('with --font-hosts none the sketch names the typefaces in system stacks and loads nothing', () => {
    const out = target();
    assert.equal(runImport([fixture('stitch-design.md'), '--out', out, '--font-hosts', 'none']).code, 0);
    const sketch = read(out);
    assertNotIn('googleapis', sketch);
    assertRegex(sketch, /--font-display: "Playfair Display", [A-Za-z, -]+;/);
    assert.equal(spawnScript(DESIGN_CHECK, ['sketch', out, '--font-hosts', 'none']).code, 0);
  });

  test('--brief puts the brief\'s real copy on the sketch, and an imported file never brings copy of its own over it', () => {
    const out = target();
    assert.equal(runImport([fixture('exported-screen.html'), '--out', out, '--brief', join(SAMPLE, 'brief.md')]).code, 0);
    const sketch = read(out);
    assertAllIn(['The ferry timetable is your reading list', 'Secondhand paperbacks, shelved by the crossing they fit.', 'See the shelves'], sketch);
    assertNotIn('Every crossing', sketch);
    passes(out);
  });

  test('an exported HTML page gives its colors, typefaces, radius and copy, and nothing else of it: no script, no address, no handler', () => {
    const out = target();
    const result = runImport([fixture('exported-screen.html'), '--out', out]);
    assert.equal(result.code, 0, result.stderr + result.stdout);
    passes(out);
    const sketch = read(out);
    assertAllIn(['--color-primary: #1F5F7A', '--color-accent: #D9822B', '--color-paper: #F4F1EA', '--color-ink: #16202A', '--font-display: "Playfair Display"',
      '--font-text: "Work Sans"', '--radius-sm: 6px', 'Every crossing, on the minute', 'The ferry timetable for the island', 'See the crossings'], sketch);
    for (const bad of ['<script', 'googleusercontent', 'evil.example', 'tracker.example', 'cdn.tailwindcss', 'example.org', 'onerror', 'onload', 'alert', '<iframe', 'app.css', '<img']) {
      subtest(bad, () => assertNotIn(bad, sketch));
    }
    assert.deepEqual(leftovers(), []);
  });

  test('a zip holding the page or the DESIGN.md gives the same sketch as the file itself, from a temporary folder that is removed', () => {
    const direct = target();
    assert.equal(runImport([fixture('exported-screen.html'), '--out', direct]).code, 0);
    const viaZip = target();
    const zip = zipOf('screen', [['export/', ''], ['export/assets/app.css', 'p{}'], ['export/screens/home.html', html], ['export/notes.txt', 'x']]);
    const result = runImport([zip, '--out', viaZip]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(read(viaZip), read(direct));
    assert.deepEqual(leftovers(), []);
    const fromMd = target();
    assert.equal(runImport([zipOf('design', [['DESIGN.md', design]]), '--out', fromMd]).code, 0);
    const plain = target();
    assert.equal(runImport([fixture('stitch-design.md'), '--out', plain]).code, 0);
    assert.equal(read(fromMd), read(plain));
    const several = target();
    assert.equal(runImport([zipOf('many', [['z/other.html', '<p>other</p>'], ['index.html', html]]), '--out', several]).code, 0);
    assert.equal(read(several), read(direct), 'index.html is the page that is taken');
    assert.deepEqual(leftovers(), []);
  });

  test('a zip with a path outside the folder is refused whole, whatever else it holds, and nothing is written or left behind', () => {
    const refused: Array<[string, string]> = [
      ['../evil.html', 'outside'], ['/etc/evil.html', 'outside'], ['a/../../evil.html', 'outside'], ['a\\..\\evil.html', 'outside'], ['C:/evil.html', 'outside'],
      ['ok/evil\u0000.html', 'outside'], ['..', 'outside'], ['%2e%2e/evil.html', 'outside'],
    ];
    for (const [name, needle] of refused) {
      subtest(name, () => {
        const out = target();
        const result = runImport([zipOf('bad', [['index.html', html], [name, 'x']]), '--out', out]);
        assert.equal(result.code, 2, result.stdout);
        assert.equal(result.stdout, '');
        assertIn(needle, result.stderr);
        assert.equal(existsSync(out), false);
        assert.deepEqual(leftovers(), []);
      });
    }
  });

  test('a zip with too many entries, too large a total, or sizes that do not match is refused', () => {
    const many: Array<[string, string]> = [['index.html', html], ...Array.from({ length: 200 }, (_, n): [string, string] => [`f/${n}.txt`, 'x'])];
    const big = Buffer.alloc(5 * 1024 * 1024);
    const lying = buildZip([{ name: 'index.html', data: Buffer.from(html) }]);
    lying.writeUInt32LE(lying.readUInt32LE(lying.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24) - 40, lying.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24);
    const lyingPath = box.path('lying.zip');
    writeFileSync(lyingPath, lying);
    const cases: Array<[string, string, string]> = [
      ['entries', zipOf('many', many), 'entries'], ['total', zipOf('big', [['index.html', html], ['a.bin', big], ['b.bin', big]]), 'unpack'],
      ['sizes', lyingPath, 'inflate'], ['one page over 2 MiB', zipOf('page', [['index.html', Buffer.alloc(2 * 1024 * 1024 + 10, 0x20)]]), '2 MiB'],
    ];
    for (const [label, zip, needle] of cases) {
      subtest(label, () => {
        const out = target();
        const result = runImport([zip, '--out', out]);
        assert.equal(result.code, 2, result.stdout);
        assertIn(needle, result.stderr);
        assert.equal(existsSync(out), false);
        assert.deepEqual(leftovers(), []);
      });
    }
  });

  test('a file the importer cannot read is refused with the reason, and the other sketches are not touched', () => {
    const out = target();
    const notZip = box.path('plain.zip');
    writeFileSync(notZip, 'not a zip');
    const empty = box.path('empty.html');
    writeFileSync(empty, '<p>no style</p>');
    const noFront = box.path('nofront.md');
    writeFileSync(noFront, '# Just prose\n');
    const binary = box.path('bad.md');
    writeFileSync(binary, Buffer.from([0xff, 0xfe, 0x00]));
    const noPage = zipOf('nopage', [['readme.txt', 'x']]);
    const link = box.path('link.md');
    symlinkSync(fixture('stitch-design.md'), link);
    const cases: Array<[string[], string]> = [
      [[box.path('missing.md'), '--out', out], 'cannot read'], [[tmp, '--out', out], 'not a file'], [[link, '--out', out], 'not a file'],
      [[fixture('brief.txt'), '--out', out], 'cannot read'], [[notZip, '--out', out], 'not a zip'], [[empty, '--out', out], 'no color'],
      [[noFront, '--out', out], 'front matter'], [[binary, '--out', out], 'UTF-8'], [[noPage, '--out', out], 'holds no'],
      [[fixture('stitch-design.md')], '--out'], [[fixture('stitch-design.md'), '--out', out, '--nope'], 'unknown option'],
      [[fixture('stitch-design.md'), '--out', join(box.root, 'sketch-d.txt')], 'sketch-<name>.html'], [[fixture('stitch-design.md'), '--out', join(tmp, 'a', 'sketch-d.html')], 'cannot write'],
      [[join(SAMPLE, 'brief.md'), '--out', out], 'no color'],
    ];
    for (const [args, needle] of cases) {
      subtest(args.join(' '), () => {
        const result = runImport(args);
        assert.equal(result.code, 2, result.stdout);
        assert.equal(result.stdout, '');
        assertIn(needle, result.stderr);
        assert.equal(existsSync(out), false);
      });
    }
    assert.deepEqual(leftovers(), []);
  });

  test('an existing sketch is not overwritten unless --force', () => {
    const out = target();
    writeFileSync(out, 'mine');
    const result = runImport([fixture('stitch-design.md'), '--out', out]);
    assert.equal(result.code, 2);
    assertIn('exists', result.stderr);
    assert.equal(read(out), 'mine');
    assert.equal(runImport([fixture('stitch-design.md'), '--out', out, '--force']).code, 0);
    assertIn('--color-primary', read(out));
  });

  test('--force replaces a regular file only: an --out that is a link is refused, and what it points at is left alone', () => {
    const outside = box.path('outside.txt');
    writeFileSync(outside, 'keep me');
    const dangling = box.path('dangling-target.txt');
    for (const [label, point] of [['a link to a file', outside], ['a link to nothing', dangling]] as const) {
      const out = target();
      symlinkSync(point, out);
      for (const extra of [[], ['--force']]) {
        const result = runImport([fixture('stitch-design.md'), '--out', out, ...extra]);
        assert.equal(result.code, 2, `${label} ${extra.join(' ')}: ${result.stdout}`);
        assertRegex(result.stderr, /exists|not a regular file/);
      }
      assert.equal(read(outside), 'keep me', label);
      assert.equal(existsSync(dangling), false, label);
    }
  });

  test('a value that is not a color, a length or a plain typeface name never reaches the sketch', () => {
    const evil = design.replace('primary: "#1F5F7A"', 'primary: "red; } body { background: url(https://evil.example/x) } p { color: blue"')
      .replace('fontFamily: Work Sans', 'fontFamily: "Work Sans\\"; } a { color: red"').replace('sm: 4px', 'sm: "4px; } b { x: y"');
    const file = box.path('evil.md');
    writeFileSync(file, evil);
    const out = target();
    const result = runImport([file, '--out', out]);
    assert.equal(result.code, 0, result.stderr);
    assertNotIn('evil.example', read(out));
    assertNotIn('blue', read(out));
    assertNotIn('} a {', read(out));
    assertNotIn('} b {', read(out));
    assertAllIn(['--color-primary: #', '--font-text:'], read(out));
    passes(out);
  });

  test('copy with an address in it fails the same check as every sketch: nothing is written and the gap is named', () => {
    const file = box.path('address.md');
    writeFileSync(file, design.replace('name: Tide Table', 'name: See https://evil.example/tide'));
    const out = target();
    const result = runImport([file, '--out', out]);
    assert.equal(result.code, 1, result.stderr);
    assertIn('request-host', result.stdout);
    assert.equal(existsSync(out), false);
  });

  test('the importer imports only Node modules and the pack\'s own files, and calls no service', () => {
    for (const name of ['sketch-import.mts', 'design-import.mts', 'design-zip.mts']) {
      subtest(name, () => {
        const source = read(join(SKILL_DIR, 'scripts', name));
        for (const module of importedModules(source)) assert.ok(module.startsWith('node:') || module.startsWith('./design-'), module);
        assert.ok(!/node:(?:https?|net|tls|dgram|dns|child_process)|\bfetch\(|XMLHttpRequest|WebSocket|stitch\.google/i.test(source), 'no network and no process');
      });
    }
    assertIn('node:zlib', read(join(SKILL_DIR, 'scripts', 'design-zip.mts')));
  });
});
