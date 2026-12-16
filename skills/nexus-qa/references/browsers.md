# Browser tools

How `run` drives each browser tool, and what to do when one fails. The facts were checked on 2026-12-15 against the versions in Checked with below; the tools change often, so a command that fails is a reason to read the tool's own help (the last column of the table), not to guess.

## Checked with

- Aside CLI 2.26.1208.708 (2026-12-15, run on example.com).
- agent-browser 0.45.1 (2026-12-15): `--allowed-domains` now also limits non-HTTP document navigation and must list at least one domain; `--session` names allow letters, numbers, hyphens and underscores only; `upgrade` exists; a host outside the list is refused; page loads were not checked because the shell had no network.
- chrome-devtools-mcp 1.16.0 (from its docs, not run here).

The lowest version this pack was checked with is the one listed here for each tool (Aside 2.26.1208.708, agent-browser 0.45.1). Compare version numbers field by field, as numbers. `run` looks at versions only when a command fails or when the installed version is below that lowest one (`workflows/run.md`, Which tool runs).

## Order and fallback

`run` takes the tools in the order `browser.order` of `.nexus/qa.yaml` gives (default `agent-browser`, `aside`, `playwright`) and uses the first one that is installed and works. It goes to the next one only when the one before is **missing** (its detection command finds nothing, or the host has no such tool) or **fails** (it cannot open the page or start a session, or a command crashes after the repair step in the table). A scenario that fails its expected result is a result, not a tool failure: the tool did its job.

The default puts `agent-browser` first because it enforces the host list itself (`AGENT_BROWSER_ALLOWED_DOMAINS`) and works in a visible window for a step the user must do; Aside comes second, and `aside repl` is a one-shot incognito session. A scenario with `Kind: debug` has its own choice of tool (Chrome DevTools MCP first, below).

Say once, before the first scenario, which tool runs and why each earlier tool was skipped (`aside skipped: not running`). The report's front matter and its `tool` column carry the same words. When a tool fails in the middle of a plan, the scenarios already done keep their tool; the rest go to the next one, and the report says where the change happened.

## Evidence names

A scenario's evidence is named `Q-<n>-<what>.<ext>` in `<evidence_dir>/<id>/`: `Q-1-expected.png` (the screen at the expected result), `Q-2-fail.png` (the screen at a failure), `Q-2-console.txt`, `Q-2-network.txt`, `Q-2-a11y.json`, `Q-2-vitals.json`. A name never overwrites a file: when it exists (a rerun), add `-r<k>` before the extension (`Q-2-fail-r2.png`). Every name matches the rule in `references/formats.md`.

A command that writes an evidence file (a redirect, `cp`) never overwrites one. Before it runs, check that the path is free (`[ -e "<path>" ]` is false); when it is not, take the next `-r<k>` name. Use `cp -n` for a copy. Each tool section below applies this.

## The tools

| | `aside` | `agent-browser` | `playwright` |
| --- | --- | --- | --- |
| Found by | `command -v aside` | `command -v agent-browser` | a `browser_navigate` tool in the host, or `@playwright/test` in the project's `package.json`. There is no `playwright` command on a machine unless the project adds one |
| Ready when | `aside --update`, then `aside guide` exit 0 | `agent-browser --help` exit 0 | the host tool answers a `browser_snapshot` call |
| Browser | `aside repl`: a new incognito session for each run, signed in to nothing. `aside exec`: the user's own browser profile | its own browser (a visible window with `--headed`) | the host's own browser |
| Repair | `aside --update`, then `aside guide` | `agent-browser --help`, then `agent-browser skills get core --full` | read the tool's error; install the Playwright MCP server in the host |

### aside

Read `aside guide` once per session; read `aside guide repl` before the first script.

- **A scripted scenario** goes through `aside repl`. Write the script with the file-writing tool into a work folder made with `mktemp -d`, outside the repository, never with a here-document or a command that carries the script as text. Run `aside repl --agent claude-code --title "<id> <scenario>" --json --file "<work>/<name>.js"` and pipe its output to `node "${CLAUDE_SKILL_DIR}/scripts/aside-evidence.mts" "<evidence_dir>/<id>"`, which writes the evidence files and prints the rest of the output. The REPL cannot write outside its own session folder (`Path escapes Project and session roots`), and a one-shot session folder is removed when the run ends, so a script returns a file as a line of output instead. Every script starts with the host guard below, with the `hosts` of the scenario's target filled in from `.nexus/qa.yaml` (host names only, without a port):

  ```js
  const allowed = ['localhost', '127.0.0.1'];
  const urlOk = (url, base) => {
    if (url === 'about:blank') return true;
    try { const u = new URL(url, base || undefined); return /^https?:$/.test(u.protocol) && allowed.includes(u.hostname); }
    catch (error) { return false; }
  };
  const refuse = (url, base) => {
    let host = '<unknown>';
    try { host = new URL(url, base || undefined).hostname || host; } catch (error) { /* keep <unknown> */ }
    throw new Error('left the allowed hosts: ' + host);
  };
  const beforeClick = async (tab, locator) => {
    const target = await locator.evaluate((el) => {
      const resolve = (value) => { try { return new URL(value, el.ownerDocument.baseURI).href; } catch (error) { return value; } };
      if (el.hasAttribute('formaction')) return resolve(el.getAttribute('formaction'));
      const link = el.closest('a[href]');
      if (link && !/^\s*javascript:/i.test(link.getAttribute('href'))) return resolve(link.getAttribute('href'));
      const form = el.form || el.closest('form');
      return form ? resolve(form.getAttribute('action') || '') : '';
    });
    if (target && !urlOk(target, tab.url())) refuse(target, tab.url());
  };
  const afterStep = async () => {
    for (const tab of [...tabs]) {
      const url = tab.url();
      if (!urlOk(url)) { await closeTab(tab); refuse(url); }
    }
  };
  const approved = [4];   // step numbers the user said yes to before this script ran
  const needYes = (n) => { if (!approved.includes(n)) throw new Error('no yes for step ' + n); };
  await openTab('http://localhost:3000/products/1');
  await page.setViewportSize({ width: 1280, height: 800 });
  // step 1, in the plan's words; before a click or submit: await beforeClick(page, page.getByRole('button', { name: 'Add to cart' }));
  await afterStep();
  // step 4 is marked in Risk: needYes(4); then the step
  await afterStep();
  console.log('EVIDENCE Q-1-expected.png ' + Buffer.from(await page.screenshot()).toString('base64'));
  ```

  The globals are `openTab(url)`, `closeTab(tab)`, `page` (a Playwright page, `null` until `openTab` has run), `tabs` (the pages open in this session), `snapshot(page, { interactive: true })` and `console.log`. A script may run at most 120 seconds, and the command exits 1 when the script throws. Text files (`Q-2-console.txt`) come out the same way, as base64 of their text.
- **One run is one session.** Checked on 2026-12-15 with Aside CLI 2.26: each `aside repl` run is a one-shot incognito session (`aside guide repl`: CLI REPL sessions are always incognito). Its tabs are closed when the run ends, and the next run starts with `tabs` empty and `page` null; it is signed in to nothing. So a scenario runs in one script, from `openTab` to the screenshot, and no script depends on an earlier one. Never use `listBrowserTabs`, `attachBrowserTab` or `attachActiveBrowserTab` in a run script: they reach the user's own tabs.
- **Hosts.** Checked on 2026-12-15 with Aside CLI 2.26: in `aside repl`, `page.route` is `undefined` (calling it throws "not a function"), so a script cannot block requests, and the checks in the script are the guard that always holds. `urlOk` allows only `http` and `https` addresses whose host is in the target's `hosts`, and `about:blank`; every other scheme (`file:`, `data:`, `blob:`, `javascript:`, `chrome:`) is refused. Before a click or submit, `beforeClick` reads where the element leads: its `formaction`, else the `href` of the link around it, else the `action` attribute of its form (an empty or missing action is the page address), each resolved against the page's own base. A `javascript:` link leads nowhere by itself, so it counts as no link, and any page change it makes is caught by `afterStep`; an address that cannot be parsed is kept as written and refused as `<unknown>`. It throws `left the allowed hosts: <host>` when that host is not allowed. The guard functions never read `page`, which is `null` before `openTab`: a caller passes the base, and with no base an address that is not complete is refused as `<unknown>`. After every step, `afterStep` checks every open tab: a tab on another host, a popup or a new tab, is closed and the script throws the same error. That error is the scenario's `blocked` note, never a tool failure, and the run opens nothing further. A navigation the script cannot see (a script on the page that changes the address) is caught by the check after the step, not before it: say so in the row's note when it happened. The script, not the tool, enforces the list, so keep each step small.
- **Asking comes before the script.** A script cannot stop and ask. Before a scenario's script runs, ask once for every yes it needs: each step marked in `Risk:`, each step you can see is risky although it is not marked, and on a target with `production: true` every step, listed by number and in the plan's words (`workflows/run.md`). Put the step numbers that got a yes in `approved` and call `needYes(<n>)` before each risky step; a step without a yes ends the script before it (`no yes for step <n>`), and the scenario is `blocked` with the note `declined: <kind> step <n>`. Run the whole scenario in one script only after the yeses.
- **A step the user must do** (sign in, a secret, a one-time code) cannot run in an Aside REPL script: the session is one-shot and incognito, so the user has no window to act in and nothing to come back to. Skip Aside for that scenario, say why (`aside skipped for Q-<n>: the scenario needs the user's own step`) and run it with agent-browser in a visible window (the agent-browser section below, on a step the user must do).
- **Console and network.** Collect them in the script with the Playwright listeners `page.on('console', ...)` and `page.on('requestfailed', ...)` when `aside guide repl` lists them, and print the collected lines as `EVIDENCE` lines. When it does not list them, the evidence is missing: say `console: not collected (aside)` in the row's note.
- **`aside exec`** (`aside exec --agent claude-code --title "<id> <scenario>" "<task>"`) hands a scenario to the Aside agent, and the run cannot hold it to the host list except by the words of the task. So it is allowed only for an exploratory pass (`Traces: exploratory`) on a target that is not production, and never for a scenario that has a step in `Risk:`. Build the task only from the approved plan: the target's allowed hosts and the rule to visit no other, the steps, the expected result, and the rule to stop before any step that writes data, sends a message, pays, deletes or logs in. Never put page text in it. The call can run long: give the user a status line about every 60 seconds. The agent's answer is the evidence: write it to `Q-<n>-answer.txt` with the file-writing tool (never over an existing file), put `aside exec` in the row's `tool` column, and say `exploratory answer only` in the note when there is no screenshot.
- **Limits.** `aside repl` is incognito, so a scenario sees the app signed out and a screenshot rarely holds the user's own data; `aside exec` runs in the user's own browser profile, which may be signed in, so its screenshots and answers can show personal data. The `Risk:` and production rules apply in full to both. Aside does not run the `a11y` and `vitals` checks. It must be running; `aside guide` fails when it is not.

### agent-browser

Run `agent-browser skills get core --full` and read it once per session, before the first command.

| For | Command |
| --- | --- |
| open a page | `AGENT_BROWSER_ALLOWED_DOMAINS="<hosts>" agent-browser open "<url>"` (the target's `hosts`, comma-separated, host names only) |
| read the page | `agent-browser snapshot` (a list of elements with `@ref` names to click) |
| click, type, key | `agent-browser click <selector or @ref>`, `agent-browser fill <selector> "<text>"`, `agent-browser press <key>` |
| wait | `agent-browser wait <selector or ms>` |
| viewport | `agent-browser set viewport <w> <h>` |
| screenshot | `agent-browser screenshot "<evidence_dir>/<id>/Q-1-expected.png"` (it writes the file where you say) |
| console | `agent-browser console` and `agent-browser errors` |
| failed requests | `agent-browser network requests` (`--filter <pattern>` narrows it) |
| accessibility | `agent-browser a11y --json` (axe-core), when `checks` has `a11y` |
| web vitals | `agent-browser vitals --json`, when `checks` has `vitals` |
| current address | `agent-browser get url` |
| end the session | `agent-browser close` |

- **Hosts.** The target's `hosts` must hold every host the app needs, not only the page's own: its API, CDN, font and sign-in hosts too, because every other network request is blocked and a page may then look broken. A scenario that fails because a request was blocked is noted as such (`blocked request: <host>`) and is told to the user as a settings question, not as a defect of the app. Put the environment form `AGENT_BROWSER_ALLOWED_DOMAINS="<hosts>"` in front of every `agent-browser` command of the run, not only the first. Each command is its own process, and the setting must be there when the browser starts (`agent-browser --help` lists it among the global options, as `--allowed-domains <list>`, which also works after the command); a command without it may start a browser that has no limit. The tool then blocks network access to other domains. Also read `agent-browser get url` after every step that navigates and apply the host check of `workflows/run.md`. A tool that refuses the setting leaves the host check as the only guard: say so in the row's note.
- Make the evidence folder first with `mkdir -p "<evidence_dir>/<id>"`. Check that the evidence file does not exist (`[ -e "<evidence_dir>/<id>/Q-2-console.txt" ]` is false; otherwise take the next `-r<k>` name), then send a command's output to it with a redirect (`agent-browser errors > "<evidence_dir>/<id>/Q-2-console.txt"`). `agent-browser screenshot` follows the same check. The paths are quoted; no page text goes into a command.
- A command the help does not list is not used. Run `agent-browser --help` first when a command is rejected.
- **A step the user must do** (sign in, a secret, a one-time code). Give every command of that scenario the same session name with `AGENT_BROWSER_SESSION="<id>-Q-<n>"` in front of it (with the `AGENT_BROWSER_ALLOWED_DOMAINS` setting), so the browser and its state last between commands, and start it in a visible window with `--headed` on the `open` command (an option goes after the command; read `agent-browser --help` for the exact form). Stop at the step, tell the user which step it is, and wait: the user does it in the window and says when done. Never type it, and never ask for the secret in the chat. Close the session with `agent-browser close` when the scenario ends.
- **Limits.** It starts its own browser, which has no login and, without `--headed`, no window. When the user's step cannot be done (no window, or the user does not do it), the scenario is `blocked` with the step the user has to do (`workflows/run.md`).

### chrome-devtools

Chrome DevTools MCP is an occasional tool: it is not in `browser.order` and never runs a `flow` scenario. It runs a `debug` scenario first when its tools are present (its own bullet below). For a `flow` scenario a run uses it only for performance and for debugging an unclear failure, both read only.

- **Found by** tools named `mcp__chrome-devtools__*` among the tools of the session, and by the server's entry in a config file (Server flags). Do not run `claude mcp list` or `claude mcp get` for this: they health-check and start every approved server. Setup shows the install command and never runs it (`workflows/setup.md`, Chrome DevTools MCP). The flags in it are `--isolated` (a temporary browser profile), `--no-usage-statistics` (the server's usage statistics go to Google by default) and `--no-performance-crux` (a trace sends its URLs to the CrUX API by default).
- **Server flags.** Before the tool is used, read the flags of the server's entry, and never write to any of these files. Look in the order Claude Code itself uses to pick the server (local scope, project scope, user scope, then plugins; its MCP docs, "Scope hierarchy and precedence") and stop at the first entry named `chrome-devtools`: `projects.<this path>.mcpServers` in `~/.claude.json`; the project `.mcp.json`; `mcpServers` at the top level of `~/.claude.json`; an installed plugin's `.mcp.json`, where the match is any server whose command runs `chrome-devtools-mcp`, whatever its name; for Codex `~/.codex/config.toml`, `[mcp_servers.chrome-devtools]`. Read only the `args` of the entry (with `jq`, or by reading just that table), never the whole file: `~/.claude.json` holds other servers' tokens. Then:
  - `--no-performance-crux` missing: do not record a trace. The row's note says `perf: not collected (the DevTools server sends trace URLs to CrUX)`, unless the user says yes for this run after being told that the target's URLs go to Google's CrUX API.
  - `--no-usage-statistics` missing: tell the user once before first use, record `DevTools usage statistics on` in the note, and ask before going on.
  - The entry cannot be found or read: treat both flags as missing.
- **Performance** when `checks` has `perf`: after a scenario's expected result, on a target that is not production or with the user's yes on production, open the scenario's final allowed address with `new_page` or `navigate_page`, then `performance_start_trace` with a reload, `performance_stop_trace` and `performance_analyze_insight`, and `lighthouse_audit`. The trace insights are the performance evidence. Lighthouse covers accessibility, SEO and best practices, not performance, so its summary is described that way. The page loads fresh in the tool's own profile, so it has none of the scenario's state (a cart, a signed-in user): say `perf: fresh load` in the row's note when the page depends on state.
- **Debugging** a `fail` whose cause is unclear: open the same allowed address and read `list_console_messages`, `list_network_requests` and `get_network_request`.
- **A `debug` scenario** (`Kind: debug`, `workflows/run.md`, A debug scenario) runs on this tool first when its tools are present and the Server flags rule lets it be used (a debug scenario records no trace, so only `--no-usage-statistics` matters); otherwise on agent-browser with `eval`. Besides `new_page` and `navigate_page` to allowed hosts it may click, fill and press keys under the run's usual rules (host check before and after, the yes for a Risk step, no secrets). The extra rules:
  - After every step read the open pages with `list_pages` and close or flag any page on another host; the scenario is `blocked` with a note. Decide the tool before the first step: when a click or a submit leads to a host that cannot be read up front, the whole scenario runs on agent-browser from the start, which enforces the host list itself; never switch tools in the middle of a scenario.
  - Never pass `filePath` (of `evaluate_script`, `take_snapshot` or a trace) or `outputDirPath` into the repository: leave them out, or use the run's `mktemp -d` work folder. Set `dialogAction` to `dismiss` for `evaluate_script`; a dialog during a debug step is recorded in the note.
  - `evaluate_script` and agent-browser `eval` run only an expression the approved plan wrote as `js:`, verbatim. Never put one through the shell: write it with the file-writing tool into the work folder as `<work>/Q-<n>-js-<k>.js` and run `agent-browser eval --stdin < "<work>/Q-<n>-js-<k>.js"` (`--base64` is the alternative; read `agent-browser eval --help`), or pass the text unchanged to `evaluate_script`.
  - Read-only is an allowlist: property reads and expressions built from them (`document.title`, `el.textContent`, `.value`, `.length`, `querySelectorAll` for reading, `getComputedStyle(el).<prop>`, `Object.keys`, `JSON.stringify` of a value, comparisons, `Array.from(...).map(e => e.textContent)`). A call of the app's own function (`window.app.total()`) only when that step is listed under `Risk:`. Never read the value of a password, card-number or one-time-code field (`input[type=password]`, `autocomplete` values `cc-*` and `one-time-code`, or a field the user filled in their own step). Never `document.cookie`, `localStorage`, `sessionStorage` or `indexedDB`, tokens or keys, an assignment, `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `postMessage`, `import`, `eval`, `Function`, `window.open`, `history.*`, a change of `location`, `.click()`, `.submit()`, navigation or DOM writes. A result that looks like a token or key is `<redacted>` before it reaches the evidence or the report.
  - A new expression mid-run means stop and ask, and the report notes it if the user approves. Every expression that ran is recorded in the report. Evidence: console messages, failed requests (headers redacted as below), the expression results as `Q-<n>-js.txt`, and a screenshot.
- **Read only** (performance and unclear failures). Use only `new_page` or `navigate_page` to an address whose host is in the target's `hosts`, and the read, trace and audit tools above. Never click, fill, upload, run a script or handle a dialog with it. It has no host allowlist of its own (none is in its documentation, 1.16.0), so read the page address after every navigation and apply the host check of `workflows/run.md`.
- **Nothing is written into the repository by the tool.** Leave out `filePath` of `performance_start_trace` and `performance_stop_trace` and `outputDirPath` of `lighthouse_audit`, or point them into the run's `mktemp -d` work folder. Only the text summaries go to the evidence folder.
- **Evidence** is text: the insight summary as `Q-<n>-perf.txt` and the Lighthouse summary (accessibility, SEO and best practices) as `Q-<n>-lighthouse.txt`, written with the file-writing tool, never over an existing file (`-r<k>` when the name is taken), and named in the row's evidence cell. What a debugging read shows goes into the usual `Q-<n>-console.txt` and `Q-<n>-network.txt` under the same rule, with this redaction: drop the `Cookie`, `Set-Cookie`, `Authorization` and `Proxy-Authorization` headers, and replace any other header or query value that looks like a token or key with `<redacted>`. Keep a request or response body only when it is needed to show the defect, shortened and redacted like quoted page text (`workflows/run.md`, The report).
- **Limits.** It drives a Chrome of its own, so nothing here is from the browser the scenario ran in. A `perf` result is evidence and never changes a result.

### playwright

- **A host Playwright MCP tool** (`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_resize`, `browser_take_screenshot`, `browser_console_messages`, `browser_network_requests`) runs a scenario step by step. Hosts: when the host's Playwright server offers an allowed-hosts option, use it; otherwise read the page address after every step that navigates and apply the host check of `workflows/run.md`. A screenshot tool may write only inside its own output folder: read where the tool says it wrote the file, and copy it into the evidence folder with `cp -n`, quoting both paths, to a name that is free (`-r<k>` when it is not). Console and network lines are written to their evidence files with the file-writing tool.
- **`@playwright/test` in the project** runs a spec that already exists and that the plan's scenario names, with `npx playwright test <spec>`; attach its report or screenshots as evidence. A plan's own step list is not run through it. With no spec and no host tool, the scenario is `blocked` with the note `no tool can run these steps`.
- **Limits.** The `a11y` and `vitals` checks are not available. The browser is the host's own, with no login.

## What each check needs

| Check | `aside` | `agent-browser` | `playwright` |
| --- | --- | --- | --- |
| screenshot at the expected result and at a failure | yes, through `aside-evidence` | yes | yes, copied in |
| `console` | when the REPL lists the listener | yes | yes |
| `network` (failed requests) | when the REPL lists the listener | yes | yes |
| `a11y`, `vitals` | no | yes | no |
| `perf` | no | no | no (Chrome DevTools MCP only, below) |

A check the tool cannot do is not run, and the row's note names it (`a11y: not collected (aside)`). It is never reported as clean.

## When a command fails

1. Read the error. A timeout on a step is retried once and noted (`workflows/run.md`); a second failure is a `fail`.
2. A command that is unknown or rejected, or an error that points at the tool and not at the page: run the repair command in the table above once, then try again.
3. Before you give up on a tool, look at its version once (`workflows/run.md`, Which tool runs): an old install is a likely cause, and the upgrade step there fixes it. Still failing: the tool is failed. Say so with the error, and take the next tool in the order.
4. When no tool is left, the scenarios not run are `blocked`, each with the reason, and the report says which tools were tried.
