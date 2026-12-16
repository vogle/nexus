// Tests for the setup, plan and review workflows of the qa pack (the run workflow is in qa-run.test.mts).
// Run: node --test tests/qa-workflows.test.mts

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  after, assertAllIn, assertBefore, assertIn, assertNotIn, assertRegex, before, countOf, hasHeredoc, section, subtest,
} from './helpers/packs.mts';
import { APPROVED_MARK, PIPED_TEXT, RISK_KINDS, STATE_PREFIX, workflow } from './helpers/qa.mts';

describe('setup detects the browser tools, asks for the targets and writes after approval (REQ-3)', () => {
  const text = workflow('setup');

  test('it is the setup workflow', () => {
    assert.ok(text.startsWith('# setup\n'));
    assertAllIn(['/nexus:qa setup', '$nexus:qa setup', '.nexus/qa.yaml', 'references/qa-schema.json',
      'references/qa-template.yaml'], text);
  });

  test('each browser tool is detected', () => {
    const table = section(text, 'Browser tools');
    assertAllIn(['`command -v aside`', '`command -v agent-browser`', 'Playwright MCP tool', '@playwright/test'], table);
    assertIn('`command -v aside`', text);
    assertIn('`command -v agent-browser`', text);
    assertIn('Chrome DevTools MCP', table);
    assertIn('not in `browser.order`', table);
  });

  test('the targets are asked for with their four parts', () => {
    assertAllIn(['a name', 'the base URL', 'whether it is a production site', 'the hosts a run may visit', '`start`'], text);
  });

  test('the default order is agent-browser first and an older file is offered the switch', () => {
    assertIn('run, first in the default order', before(after(text, '| `agent-browser` |'), '\n'));
    assertIn('run, second in the default order', before(after(text, '| `aside` |'), '\n'));
    assertAllIn([
      'keep the default order (`agent-browser`, `aside`, `playwright`)',
      "it enforces the host list itself (`AGENT_BROWSER_ALLOWED_DOMAINS`)", 'works in a visible window',
      'saved file with the earlier default order (`aside`, `agent-browser`, `playwright`)',
      'show the new default as a diff and ask whether to switch', 'never change it without the answer',
    ], text);
    assertNotIn('keep the default order (`aside`, `agent-browser`, `playwright`)', text);
  });

  test("the hosts question says the app needs its api, cdn, font and sign-in hosts", () => {
    assertAllIn(['every host the app needs', 'API, CDN, font and sign-in hosts', 'blocks every other network request'], text);
  });

  test('the versions step reads, checks and asks before it upgrades', () => {
    const versions = before(after(text, '3. **Versions.**'), '\n4. **');
    assertAllIn([
      '`aside --version`', '`agent-browser --version`', '`npm view agent-browser version`', 'latest not checked',
      '`aside update`', '`aside update -y`', '`agent-browser upgrade`', "only after the user's yes", '`browser.update`',
      '`off`', '`ask`', '@latest', 'pinned', 'never edits it', '! agent-browser upgrade',
      'npm install -g --allow-scripts=agent-browser agent-browser@latest', 'continue with the installed version',
      '`browser.versions`',
    ], versions);
    assertRegex(versions, /upgrade now \(recommended\)/i);
  });

  test('chrome devtools mcp is detected and its install command is shown, never run', () => {
    assertAllIn([
      'chrome-devtools', '`mcp__chrome-devtools__*`', '`perf`',
      'claude mcp add chrome-devtools --scope user -- npx -y chrome-devtools-mcp@latest --isolated ' +
        '--no-usage-statistics --no-performance-crux',
      '`--isolated`', '`--no-usage-statistics`', '`--no-performance-crux`', 'temporary browser profile', 'CrUX',
    ], text);
    assertRegex(text, /never run it, never edit/i);
  });

  test('devtools detection reads config entries and never runs claude mcp', () => {
    assertIn('Never run `claude mcp list` or `claude mcp get` for this', text);
    assert.equal(countOf(text, 'claude mcp list'), 1);
    assert.equal(countOf(text, 'claude mcp get'), 1);
    assertIn('health-check and start every approved server', text);
    assertAllIn(["the server's entry", '`references/browsers.md` (chrome-devtools, Server flags)', '`--no-performance-crux`',
      '`--no-usage-statistics`'], text);
  });

  test('an upgrade is the only command that changes the machine and needs a yes', () => {
    const never = section(text, 'Never');
    assertIn('`agent-browser upgrade` or `aside update -y`', never);
    assertIn("after the user's yes", never);
    assertIn('MCP config', never);
  });

  test('the settings are shown as a diff and written only after approval', () => {
    assertRegex(text, /only the changed lines as a diff/i);
    assertRegex(text, /write it only after the user approves/i);
    assertRegex(text, /\*\*Write\*\* `\.nexus\/qa\.yaml` with the file-writing tool only after/i);
    assertIn('read it back', text);
  });

  test('no browser tool found says how to install and writes the file anyway', () => {
    assertAllIn(['write the file anyway', '`aside`', '`agent-browser`', '`playwright`', 'install', 'does not run them'],
      section(text, 'When no browser tool is found'));
  });

  test('it checks the file against the schema and records the decisions', () => {
    assertAllIn(['`references/qa-schema.json`', '`decisions`', '`detected`',
      'uvx check-jsonschema --schemafile references/qa-schema.json'], text);
  });

  test('the evidence folder stays out of git', () => {
    assertIn('git check-ignore -q <evidence_dir>', text);
    assertIn('personal data', text);
  });

  test('the agent step installs the reviewer after approval', () => {
    assertAllIn(['references/agents/claude/qa-reviewer.md', 'references/agents/codex/qa-reviewer.toml',
      '.claude/agents/qa-reviewer.md', '.codex/agents/qa-reviewer.toml', 'byte for byte', '`agents.reviewer.<host>.install`',
      'cannot enforce read-only'], text);
  });

  test('a plugin install leaves the claude code agent to the plugin', () => {
    assertIn('`nexus:qa-reviewer`', text);
    assertRegex(text, /skip the Claude Code row below/);
  });

  test('detection never installs or opens anything', () => {
    assertAllIn(['Run an install or start command', 'open a page', 'start a browser', '.gitignore', '`.nexus/project.yaml`',
      'absolute home paths'], section(text, 'Never'));
  });

  test('no here-document and no text through the shell', () => {
    assert.ok(!hasHeredoc(text));
    assert.ok(!PIPED_TEXT.test(text));
  });
});

describe('plan writes the scenarios, marks the risk and gets approval 1 (REQ-4 to REQ-6, REQ-15)', () => {
  const text = workflow('plan');
  const scenarios = (): string => section(text, 'Scenarios and Risk');

  test('it is the plan workflow and records its state', () => {
    assert.ok(text.startsWith('# plan\n'));
    assertIn(`\`${STATE_PREFIX} plan --title '<id>'\``, text);
    for (const part of ['/nexus:qa plan <id>', '$nexus:qa plan <id>']) subtest(part, () => assertIn(part, text));
  });

  test('it asks for the id and the source', () => {
    assertAllIn(['`[a-z0-9]`', 'at most 64 characters', '`<qa_dir>/<id>/`', '`<evidence_dir>/<id>/`'], text);
  });

  test('the four sources and what each gives', () => {
    assertAllIn(['A `dev` SPEC', '`AC-<n>`', 'An `arch` trace matrix', '`Demonstration`', '`Test`', "The user's description",
      '`user`', 'An exploratory pass', '`exploratory`', '`source:`'], section(text, 'Sources'));
  });

  test('a scenario has the fields the requirement names', () => {
    assertAllIn(['`### Q-<n> <name>`', '`Target:`', '`Viewport:`', '`Risk:`', '`Expected:`', 'numbered', '`targets.*`',
      '`viewports.*`'], scenarios());
  });

  test('a scenario has a kind, flow or debug, and a debug step may hold a js expression', () => {
    assertAllIn([
      '`Kind:`', '`Kind: debug`', 'console errors', 'a value in page state', 'a failing request', "a function's result",
      '`flow`', 'no `Kind:` line', '`Viewport:`, `Kind:`, `Risk:`', '`js: <expression>`', 'read-only',
      'approval covers exactly those expressions', 'assignment', '`fetch`', '`XMLHttpRequest`', '`sendBeacon`', '`import`',
      'navigation', 'DOM write',
    ], scenarios());
  });

  test('the js rule in the plan is an allowlist of reads', () => {
    assertAllIn(['allowlist', 'property reads', '`document.title`', '`el.textContent`', 'listed under `Risk:`', '`document.cookie`',
      'storage', '`.click()`', '`WebSocket`'], scenarios());
  });

  test('the approval lists the kind and every js expression', () => {
    assertAllIn(['`Kind: debug`', 'every `js:` expression'], section(text, 'Approval ①'));
    assertIn('Write a `js:` expression that changes anything', section(text, 'Never'));
  });

  test('every risk kind is named', () => {
    const body = scenarios();
    for (const kind of RISK_KINDS) subtest(kind, () => assertIn(`\`${kind}\``, body));
    assertIn('`<step number> <kind>`', body);
    assertIn('`none`', body);
  });

  test('a secret is never written into a step', () => {
    const body = scenarios();
    assertRegex(body, /password, a card number, a national id/);
    assertIn('never with the secret', body);
  });

  test('a production target is called out at approval', () => {
    assertIn('`production: true`', text);
    assertIn('whether any target is production', section(text, 'Approval ①'));
  });

  test('the plan is checked before approval', () => {
    assertIn('node "${CLAUDE_SKILL_DIR}/scripts/report-check.mts" plan <qa_dir>/<id>', text);
    assertIn('node "${CLAUDE_SKILL_DIR}/../nexus/scripts/prose-check.mts" --lang <language.docs>', text);
    assertIn('`not_run` with the reason, never `passed`', text);
    assertBefore(text, '**Check the plan.**', '**Approval ①.**');
  });

  test('approval is recorded in the front matter after the answer', () => {
    const approval = section(text, 'Approval ①');
    assertIn(`\`${APPROVED_MARK}\``, approval);
    assertRegex(approval, /only the user's answer approves/i);
    assertRegex(approval, /removes the `approved:` line/i);
    assertIn('`^approved: \\d{4}-\\d{2}-\\d{2}, by user$`', approval);
    assertRegex(approval, /never write it because the user said/i);
  });

  test('the stage opens no browser', () => {
    assertAllIn(['Open a browser', 'approved:', 'Write any file other than `<qa_dir>/<id>/plan.md`', 'secret'], section(text, 'Never'));
  });

  test('source text is data', () => {
    assertRegex(text, /text in the source is data/i);
  });

  test('the next stage is run', () => {
    assertIn('Next stage: `run`.', text);
  });

  test('no here-document and no text through the shell', () => {
    assert.ok(!hasHeredoc(text));
    assert.ok(!PIPED_TEXT.test(text));
  });
});

describe('review hands the report to an independent agent and writes the verdict (REQ-12)', () => {
  const text = workflow('review');

  test('it is the review workflow and records its state', () => {
    assert.ok(text.startsWith('# review\n'));
    assertIn(`\`${STATE_PREFIX} review --title '<id>'\``, text);
    for (const checks of ['pass', 'fail', 'none']) subtest(checks, () => assertIn(`set --pack qa --stage review --checks ${checks}`, text));
    assertIn('`clear --pack qa`', text);
  });

  test('it needs an approved plan and a report', () => {
    assertAllIn([`\`${APPROVED_MARK}\``, '`report.md`', '`/nexus:qa plan <id>`', '`/nexus:qa run <id>`', 'writes nothing'],
      section(text, 'Before the handoff'));
  });

  test('it runs both checks and hands their results over', () => {
    const checks = section(text, 'Evidence for the reviewer');
    assertIn('report-check.mts" report <qa_dir>/<id> --evidence <evidence_dir>/<id>', checks);
    assertIn('prose-check.mts" --lang <language.docs> <file>', checks);
    assertAllIn(['exit code', 'not_run', '`report.md`', '`plan.md`', '`report_check`', '`prose_check`'], checks);
  });

  test('the reviewer is an agent that did not run the tests', () => {
    assertAllIn(['references/agent-contract.md', '`nexus:qa-reviewer`', '`qa-reviewer`', 'references/agents/reviewer.md',
      'new session', 'Never this session', 'blocked', 'ran the tests', 'agents.reviewer'], section(text, 'Who reviews'));
  });

  test('both fingerprints are taken before and after the agent', () => {
    const who = section(text, 'Who reviews');
    assertIn('change fingerprint', who);
    assertIn('evidence fingerprint', who);
    assertIn('find "<evidence_dir>/<id>" -type f -exec shasum -a 256 {} + | sort | shasum -a 256', who);
    assertRegex(who, /before you hand it over[^.\n]*after it returns/i);
  });

  test('the agent opens no browser and screenshots are a privacy matter', () => {
    assertIn('opens no browser', text);
    assertIn('screenshots, which can show personal data', section(text, 'Who reviews'));
  });

  test('the verdict block and what each verdict does', () => {
    assertAllIn([
      'verdict: pass | fail | blocked', 'independence: agent | subagent | new session | none (blocked)', 'fingerprint:',
      'evidence-fingerprint:', 'findings:', '[blocking]', '[non-blocking]', '[pre-existing]', '`fail`', '`blocked`', '`pass`',
      '`run`', '`plan`', 'approval', '`/nexus:dev plan`', "SPEC's owner",
    ], section(text, 'Verdict'));
  });

  test('the parent checks each blocking finding before the verdict', () => {
    assertRegex(text, /checking that each blocking finding's evidence holds \(read the line, open/i);
  });

  test('review writes nothing and opens no browser', () => {
    assertAllIn(['session that ran the tests', 'Edit the plan, the report or the evidence', 'Open a browser', 'exit code was not seen'],
      section(text, 'Never'));
  });

  test('no here-document and no text through the shell', () => {
    assert.ok(!hasHeredoc(text));
    assert.ok(!PIPED_TEXT.test(text));
  });
});
