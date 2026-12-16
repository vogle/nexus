// Tests for references/browsers.md of the qa pack: how each tool runs a step, takes evidence and is repaired
// (REQ-7, REQ-8).
// Run: node --test tests/qa-browsers.test.mts

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  after, assertAllIn, assertIn, assertNotIn, assertRegex, before, hasHeredoc, indexOf, read, section, subtest,
} from './helpers/packs.mts';
import { BROWSERS } from './helpers/qa.mts';

describe('browsers.md says how each tool runs a step, takes evidence and is repaired', () => {
  const text = read(BROWSERS);
  const devtools = (): string => before(after(text, '### chrome-devtools'), '\n### ');

  test('the order and the fallback are stated', () => {
    assertAllIn(['`browser.order`', '**missing**', '**fails**', 'not a tool failure', 'aside skipped: not running'],
      section(text, 'Order and fallback'));
  });

  test('each tool has a detection command and a repair command', () => {
    assertAllIn(['`command -v aside`', '`command -v agent-browser`', '`aside --update`', '`aside guide`', '`aside guide repl`',
      '`agent-browser --help`', '`agent-browser skills get core --full`', '`browser_navigate`', '`@playwright/test`'], text);
  });

  test('aside evidence goes through the output, not a file', () => {
    assertAllIn(['Path escapes Project and session roots', '`aside repl --agent claude-code', '--json --file', 'aside-evidence.mts',
      'EVIDENCE Q-1-expected.png', 'Buffer.from(await page.screenshot())', '120 seconds', 'aside exec --agent claude-code',
      'about every 60 seconds', '`mktemp -d`'], text);
  });

  test('agent-browser commands are the ones it has', () => {
    for (const command of ['open', 'snapshot', 'click', 'fill', 'press', 'wait', 'set viewport', 'screenshot', 'console', 'errors',
      'network requests', 'a11y --json', 'vitals --json', 'close']) {
      subtest(command, () => assertIn(`agent-browser ${command}`, text));
    }
  });

  test('playwright has a host tool path and a project path', () => {
    assertAllIn(['`browser_take_screenshot`', '`browser_console_messages`', '`browser_network_requests`',
      '`npx playwright test <spec>`', 'no tool can run these steps'], text);
  });

  test('a check a tool cannot do is named and never reported clean', () => {
    const checks = section(text, 'What each check needs');
    assertIn('never reported as clean', checks);
    assertRegex(checks, /\| `a11y`, `vitals` \| no \| yes \| no \|/);
  });

  test('aside scripts carry a host guard without a route block', () => {
    assertAllIn([
      'const allowed = [', 'const beforeClick = async (tab, locator)', "el.hasAttribute('formaction')", "closest('a[href]')",
      "form.getAttribute('action') || ''", 'el.ownerDocument.baseURI', 'const afterStep = async ()', 'for (const tab of [...tabs])',
      'await closeTab(tab)', "'left the allowed hosts: '", 'await afterStep();', 'const needYes = (n)', "'no yes for step '",
      'Checked on 2026-12-15 with Aside CLI 2.26', '`page.route` is `undefined`', 'not a function', 'never a tool failure',
    ], text);
    assertNotIn('route.abort', text);
    assertNotIn('await page.route(', text);
  });

  test('the url check allows only http and https hosts and about:blank', () => {
    assertAllIn(["if (url === 'about:blank') return true;", '/^https?:$/.test(u.protocol) && allowed.includes(u.hostname)',
      '`file:`, `data:`, `blob:`, `javascript:`, `chrome:`', '`<unknown>`'], text);
  });

  test('the guard functions never read the page and no user tab function is called', () => {
    const script = before(after(text, '```js'), '```');
    const guard = before(script, 'await openTab(');
    assertNotIn('page.', guard);
    assertNotIn('page)', guard);
    assertNotIn('listBrowserTabs', script);
    assertNotIn('attachBrowserTab', script);
    assertNotIn('attachActiveBrowserTab', script);
    assertIn('Never use `listBrowserTabs`, `attachBrowserTab` or `attachActiveBrowserTab` in a run script', text);
    assertNotIn('keeps its tabs between runs', text);
  });

  test('an aside run is a one-shot incognito session', () => {
    assertAllIn(['each `aside repl` run is a one-shot incognito session', '`tabs` empty and `page` null',
      'no script depends on an earlier one', "`aside exec`: the user's own browser profile",
      'a new incognito session for each run'], text);
  });

  test('asking comes before the script and a user step skips aside', () => {
    assertAllIn([
      'A script cannot stop and ask', "Before a scenario's script runs, ask once for every yes it needs",
      'on a target with `production: true` every step', '`declined: <kind> step <n>`', 'cannot run in an Aside REPL script',
      "`aside skipped for Q-<n>: the scenario needs the user's own step`", '`--headed`',
      '`AGENT_BROWSER_SESSION="<id>-Q-<n>"`', 'Never type it',
    ], text);
  });

  test("the hosts list must hold the app's own api, cdn, font and auth hosts", () => {
    assertIn('API, CDN, font and sign-in hosts too', text);
    assertIn('`blocked request: <host>`', text);
  });

  test('each tool has a checked-with line', () => {
    assertAllIn([
      'Aside CLI 2.26.1208.708', 'agent-browser 0.45.1', 'chrome-devtools-mcp 1.16.0', '2026-12-15', 'example.com',
      '`--allowed-domains` now also limits non-HTTP document navigation', 'at least one domain',
      'letters, numbers, hyphens and underscores', '`upgrade` exists', 'refused', 'page loads were not checked',
      'from its docs, not run here', 'lowest version',
    ], section(text, 'Checked with'));
  });

  test('chrome devtools mcp has a section with its limits and flags', () => {
    const body = before(after(text, '### chrome-devtools'), '\n## ');
    assertAllIn([
      'not in `browser.order`', '`mcp__chrome-devtools__*`', '`performance_start_trace`', '`lighthouse_audit`',
      '`list_console_messages`', '`get_network_request`', '`new_page`', '`navigate_page`', 'read only',
      'no host allowlist of its own', '`--isolated`', '`--no-usage-statistics`', '`--no-performance-crux`', '`Q-<n>-perf.txt`',
      '`Q-<n>-lighthouse.txt`', '-r<k>', 'The page loads fresh',
    ], body);
  });

  test("the devtools server flags follow claude code's scope order", () => {
    const body = devtools();
    const order = ['`projects.<this path>.mcpServers`', 'the project `.mcp.json`', '`mcpServers` at the top level of `~/.claude.json`',
      "an installed plugin's `.mcp.json`"];
    const places = order.map((part) => indexOf(body, part));
    assert.deepEqual(places, [...places].sort((a, b) => a - b));
    assertIn('whose command runs `chrome-devtools-mcp`, whatever its name', body);
  });

  test('the order default and the reason are stated', () => {
    assertAllIn(['`agent-browser`, `aside`, `playwright`', 'enforces the host list itself', '`AGENT_BROWSER_ALLOWED_DOMAINS`',
      'works in a visible window', '`Kind: debug`'], section(text, 'Order and fallback'));
  });

  test('a debug scenario has its own rules in the devtools section', () => {
    const body = devtools();
    const whole = after(text, '### chrome-devtools');
    assertIn('never runs a `flow` scenario', whole);
    assertIn('It runs a `debug` scenario first when its tools are present', whole);
    assertAllIn(['**A `debug` scenario**', '`evaluate_script`', 'the approved plan', '`js:`', 'Read-only is an allowlist', 'an assignment',
      '`fetch`', '`XMLHttpRequest`', '`sendBeacon`', '`import`', 'navigation', 'DOM writes', 'stop and ask', '`Q-<n>-js.txt`',
      'agent-browser `eval`'], body);
  });

  test('debug expressions go through a file and follow an allowlist', () => {
    assertAllIn([
      'agent-browser eval --stdin < "<work>/Q-<n>-js-<k>.js"', 'file-writing tool', 'Never put one through the shell', 'allowlist',
      'property reads', '`window.app.total()`', 'listed under `Risk:`', '`document.cookie`', '`localStorage`', '`WebSocket`',
      '`.click()`', '`<redacted>`', '`list_pages`', '`dialogAction`', '`dismiss`', 'cannot be read up front', '`take_snapshot`',
      '`outputDirPath`',
    ], devtools());
  });

  test('the devtools server flags are read from the configs without running claude', () => {
    assertAllIn([
      '**Server flags.**', 'project `.mcp.json`', '`~/.claude.json`', '`mcpServers`', '`projects.<this path>.mcpServers`',
      "an installed plugin's `.mcp.json`", '`~/.codex/config.toml`', '`[mcp_servers.chrome-devtools]`', 'only the `args`',
      'never the whole file', "other servers' tokens", 'never write', 'do not record a trace',
      '`perf: not collected (the DevTools server sends trace URLs to CrUX)`', "Google's CrUX API", 'once before first use',
      'ask before going on', 'treat both flags as missing', '`claude mcp list`', 'start every approved server',
    ], devtools());
  });

  test('devtools evidence stays out of the repository and headers are redacted', () => {
    assertAllIn(['`filePath`', '`outputDirPath`', '`Cookie`', '`Set-Cookie`', '`Authorization`', '`Proxy-Authorization`', '`<redacted>`'],
      devtools());
  });

  test('lighthouse is not performance evidence', () => {
    const body = devtools();
    assertIn('accessibility, SEO and best practices', body);
    assertIn('The trace insights are the performance evidence', body);
  });

  test('the perf evidence names follow the name rule', () => {
    const rule = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
    for (const name of ['Q-1-perf.txt', 'Q-1-lighthouse.txt', 'Q-1-perf-r2.txt']) subtest(name, () => assertRegex(name, rule));
  });

  test('aside exec is limited to exploratory non-production passes', () => {
    assertAllIn(['only for an exploratory pass (`Traces: exploratory`) on a target that is not production',
      'never for a scenario that has a step in `Risk:`', "`aside exec` in the row's `tool` column", 'the rule to visit no other'], text);
  });

  test('agent-browser is opened with the allowed domains', () => {
    assertAllIn(['`AGENT_BROWSER_ALLOWED_DOMAINS="<hosts>" agent-browser open "<url>"`',
      'in front of every `agent-browser` command of the run', 'Each command is its own process', 'must be there when the browser starts',
      '`agent-browser get url`'], text);
  });

  test('shell writes check that the file is free and copies use cp -n', () => {
    assertIn('never overwrites one', text);
    assertIn('`[ -e "<path>" ]` is false', text);
    assertIn('`cp -n`', text);
    for (const tool of ['### agent-browser', '### playwright']) {
      subtest(tool, () => assertRegex(before(before(after(text, tool), '\n### '), '\n## '), /-r<k>/));
    }
  });

  test('playwright checks the hosts too', () => {
    const body = before(after(text, '### playwright'), '\n## ');
    assertIn('allowed-hosts option', body);
    assertIn('host check of `workflows/run.md`', body);
  });

  test('evidence names never overwrite', () => {
    assertIn('`-r<k>`', text);
    assertIn('A name never overwrites a file', text);
  });

  test('a failing command has a path to the next tool', () => {
    assertAllIn(['retried once', 'repair command', 'take the next tool', '`blocked`'], section(text, 'When a command fails'));
  });

  test('no here-document in the guide', () => {
    assert.ok(!hasHeredoc(text));
  });
});
