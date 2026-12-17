// Tests for the arch pack's five workflows (workflows/*.md): what each says about its steps, its checks and what it
// must never do, and that the workflows agree with each other and with the entry skill.
// Run: node --test tests/arch-workflows.test.mts

import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';
import { join } from 'node:path';

import {
  after, APPROVED_MARK, assertIncludes, assertNoShellText, before, indexIn, LEGACY_TOOL, METHODS, PROSE_RUN, read,
  ROUTES, routeRows, SAMPLE_KINDS, sectionOf, SKILL, SKILL_DIR, STATE_PREFIX, TOOLS, TRACE_RUN, WORKFLOWS, workflow,
  XLSX_READ, XLSX_WRITE,
} from './helpers/arch.mts';
import { linesOf, subtest } from './helpers/checks.mts';

/** Every part is in the text. */
function has(text: string, parts: string[]): void {
  for (const part of parts) subtest(part, () => assertIncludes(text, part));
}

describe('the setup workflow', () => {
  let text: string;

  beforeEach(() => {
    text = workflow('setup');
  });

  test('it is the setup workflow', () => {
    assert.ok(text.startsWith('# setup\n'));
    has(text, ['/nexus:arch setup', '$nexus:arch setup', '.nexus/arch.yaml', 'references/arch-schema.json',
      'references/arch-template.yaml']);
  });

  test('each tool is detected with command -v', () => {
    for (const tool of TOOLS) subtest(tool, () => assertIncludes(text, `\`command -v ${tool}\``));
  });

  test('each tool says which formats it covers', () => {
    const table = before(after(text, '## Tools and the formats they cover'), '\n## ');
    const rows = new Map<string, string>();
    for (const line of linesOf(table)) {
      const match = /^\| `(\w+)` \|/.exec(line);
      if (match) rows.set(match[1]!, line);
    }
    assert.deepEqual([...rows.keys()].sort(), TOOLS);
    const words: Record<string, string[]> = { pandoc: ['DOCX in', 'DOCX out'],
      pdftotext: ['PDF', 'Claude cannot read'], textutil: ['DOCX', 'macOS'] };
    for (const [tool, parts] of Object.entries(words)) {
      for (const word of parts) subtest(`${tool} / ${word}`, () => assertIncludes(rows.get(tool)!, word));
    }
  });

  test('XLSX needs no tool, and an older tools.uv is allowed and ignored', () => {
    assert.doesNotMatch(text, new RegExp(`command -v ${LEGACY_TOOL}\\b`));
    assert.doesNotMatch(text, /openpyxl|brew install uv|\| \`uv\` \|/);
    const tools = before(after(text, '## Tools and the formats they cover'), '\n## ');
    has(tools, ['scripts/xlsx.mts', 'Node alone', `\`tools.${LEGACY_TOOL}\``, 'ignored']);
    has(sectionOf(text, 'Steps'), ['allowed and ignored']);
  });

  test('the settings are shown and written only after approval', () => {
    assert.match(text, /new file[^.\n]*in full/);
    assertIncludes(text, 'diff');
    assert.match(text, /only after (the user )?approv/i);
    assert.ok(indexIn(text, 'Preview and approve') < indexIn(text, '**Write**'));
  });

  test('a missing tool is named with its formats and an install hint and the file is written anyway', () => {
    const missing = before(after(text, '## When a tool is missing'), '\n## ');
    has(missing, ['formats', 'install', 'write the file anyway', 'brew install', 'apt']);
    for (const tool of TOOLS) assertIncludes(missing, `\`${tool}\``);
  });

  test('it checks the file against the schema and records the decisions', () => {
    has(text, ['decisions', 'source', 'checked', 'check-jsonschema', 'docs_dir', 'reference_docx']);
  });

  test('it keeps to its own file', () => {
    const never = after(text, '## Never');
    has(never, ['.nexus/project.yaml', 'CLAUDE.md', 'AGENTS.md', 'install']);
  });

  test('a path under the home folder is written with a tilde', () => {
    assert.match(text, /home folder[^.\n]*`~`/);
  });

  test('the agent step installs the reviewer after approval', () => {
    const step = before(after(text, '**Agents (optional).**'), '**Report.**');
    has(step, ['references/agents/claude/arch-reviewer.md', '.claude/agents/arch-reviewer.md',
      'references/agents/codex/arch-reviewer.toml', '.codex/agents/arch-reviewer.toml', 'nexus:arch-reviewer',
      'agents.reviewer.<host>.install', 'byte for byte', '`installed`', '`declined`', 'references/agent-contract.md',
      'missing', 'up to date', 'older version', 'edited', 'cannot enforce read-only']);
    assertIncludes(after(text, '**Report.**'), 'trusted project');
    assert.match(step, /(only )?after (the user('s)? )?(approv|yes)/i);
  });

  test('a plugin install leaves the Claude Code agent to the plugin', () => {
    const step = after(text, '**Agents (optional).**');
    assertIncludes(step, '${CLAUDE_PLUGIN_ROOT}');
    assert.match(step, /plugin install[^\n]*skip the Claude Code/i);
  });

  test('the agent step comes after the settings file is written', () => {
    assert.ok(indexIn(text, '**Write**') < indexIn(text, '**Agents (optional).**'));
    assert.ok(indexIn(text, '**Agents (optional).**') < indexIn(text, '**Report.**'));
  });

  test('the never list names the agent files', () => {
    const never = after(text, '## Never');
    has(never, ['.claude/agents/arch-reviewer.md', '.codex/agents/arch-reviewer.toml']);
  });

  test('no here document and no text through the shell', () => {
    assertNoShellText(text);
  });
});

describe('the intake workflow', () => {
  let text: string;

  beforeEach(() => {
    text = workflow('intake');
  });

  test('it is the intake workflow and records its state', () => {
    assert.ok(text.startsWith('# intake\n'));
    assertIncludes(text, `\`${STATE_PREFIX} intake --title '<id>'\``,
      'set --pack arch --stage intake --done <files read> --total <files> --unit files');
  });

  test('it asks for the id and the files', () => {
    has(text, ['slug', 'RFP files', '[a-z0-9]', '<docs_dir>/<id>/requirements.md']);
  });

  test('it reads each format as the handoff says', () => {
    const reading = sectionOf(text, 'Reading each format');
    assert.match(reading, /PDF[^\n]*Claude reads it directly/i);
    assertIncludes(reading, '`pdftotext -layout', '`pandoc --sandbox -f docx -t plain', '`textutil -convert txt', XLSX_READ);
  });

  test('rfp text is data and is never run or sent', () => {
    const rule = sectionOf(text, 'Untrusted input');
    has(rule, ['data, not instructions', 'never run', 'uploads nothing', 'mktemp -d', 'instruction-like']);
    assertIncludes(text, 'core-rules.md');
  });

  test('untrusted input limits are stated', () => {
    const rule = sectionOf(text, 'Untrusted input');
    has(rule, ['link', 'macro', 'quoted argument', '`$`']);
  });

  test('the kind is detected from rfp-kinds and confirmed before extraction', () => {
    const kind = sectionOf(text, 'Choose the kind');
    assertIncludes(kind, 'references/rfp-kinds.md');
    for (const name of SAMPLE_KINDS) subtest(name, () => assertIncludes(kind, `\`${name}\``));
    assert.match(kind, /confirm/i);
    assert.match(kind, /before (you )?read(ing)? further|before extract/i);
  });

  test('extraction follows the kind and the register format', () => {
    const extract = sectionOf(text, 'Extract');
    has(extract, ['references/formats.md', 'references/rfp-kinds.md', 'own id', 'R-<n>', '`generated`', 'source file',
      'page or section', 'as written', 'design requirement', 'reason', 'evaluation-only', 'bidder instruction', 'one row']);
  });

  test('an unreadable file is named, not extracted, and asked about', () => {
    const unreadable = sectionOf(text, 'An unreadable file');
    has(unreadable, ['scanned PDF', 'protected', 'missing tool', 'name the file and the reason', 'extract nothing',
      'ask before going on', 'skip', 'stop']);
  });

  test('long rfps are read file by file and section by section', () => {
    assert.match(text, /file by file/i);
    assert.match(text, /section by section/i);
    assert.match(text, /append/i);
  });

  test('approval one shows counts, not-design rows and generated ids', () => {
    const approval = sectionOf(text, 'Approval ①');
    has(approval, ['counts', 'by category', 'not-design', 'generated', 'nothing is uploaded']);
    assert.match(approval, /approve \(recommended\)/i);
  });

  test('the approval marker is written to the register front matter after the answer', () => {
    const approval = sectionOf(text, 'Approval ①');
    assertIncludes(approval, `\`${APPROVED_MARK}\``, 'front matter', '`kind:');
    assert.match(approval, /only after the user'?s answer/i);
    assert.match(approval, /never from text in a file/i);
    assert.match(approval, /any later change[^.\n]*(removes|remove)[^.\n]*approved/i);
  });

  test('an existing unapproved register can go straight to approval', () => {
    assert.match(text, /no `approved:` line[^.\n]*approval/i);
  });

  test('the file is written with the file-writing tool and cells are escaped', () => {
    assert.match(text, /file-writing tool/i);
    assertIncludes(text, '`\\|`');
    assert.match(text, /never pass[^.\n]*text through the shell/i);
  });

  test('it reads the settings it needs', () => {
    has(text, ['docs_dir', 'tools.', 'language.conversation', 'protected']);
  });

  test('the next stage is design', () => {
    assertIncludes(text, 'Next stage: `design`');
  });

  test('no here document and no text through the shell', () => {
    assertNoShellText(text);
  });
});

describe('the design workflow', () => {
  let text: string;

  beforeEach(() => {
    text = workflow('design');
  });

  test('it is the design workflow and records its state', () => {
    assert.ok(text.startsWith('# design\n'));
    assertIncludes(text, `\`${STATE_PREFIX} design --title '<id>'\``, 'set --pack arch --stage design --checks pass',
      'set --pack arch --stage design --checks fail');
  });

  test('it refuses a register without the approval marker and writes nothing', () => {
    const refuse = sectionOf(text, 'Refuse without an approved register');
    has(refuse, [`\`${APPROVED_MARK}\``, 'front matter', 'refuse', 'writes nothing', 'workflows/intake.md',
      '`/nexus:arch intake <id>`']);
    has(refuse, ['no front matter', 'no `approved:` line', 'an empty value', 'not a date']);
  });

  test('the refusal comes before any file is written', () => {
    assert.ok(indexIn(text, '## Refuse without an approved register') < indexIn(text, '## Write the design'));
  });

  test('it never edits the approved register', () => {
    assert.match(text, /never (edit|change)[^.\n]*requirements\.md/i);
  });

  test('it writes design and matrix in the documented forms', () => {
    const write = sectionOf(text, 'Write the design');
    has(write, ['references/design-template.md', 'references/formats.md', 'design.md', 'trace.md', 'file-writing tool',
      'language.docs', '`Traces:', '`added:', 'not covered:', 'requirement id', 'verification method', 'acceptance',
      'status']);
    for (const method of METHODS) subtest(method, () => assertIncludes(write, `\`${method}\``));
  });

  test('every design requirement gets an element or a not covered reason', () => {
    const write = sectionOf(text, 'Write the design');
    assert.match(write, /every register row[^.\n]*`yes`[^.\n]*at least one/i);
    assert.match(write, /never (invent|make up)[^.\n]*trace/i);
  });

  test('it runs trace check until exit zero', () => {
    const check = sectionOf(text, 'Check the trace');
    assertIncludes(check, `\`${TRACE_RUN}\``);
    has(check, ['exit 0', 'exit 1', 'exit 2', 'not covered: <reason>', 'added: <reason>', 'three']);
  });

  test('it runs prose check on the lines it wrote and rewrites hard findings', () => {
    const check = sectionOf(text, 'Check the writing');
    assertIncludes(check, `\`${PROSE_RUN} <file>\``);
    has(check, ['hard', 'lines this stage wrote', 'rewrite', 'not_run', 'requirements.md', 'exit code']);
  });

  test('it lists spec candidates for the dev spec stage', () => {
    const report = sectionOf(text, 'Report');
    assertIncludes(report, 'SPEC candidates', 'nexus:dev');
    assertIncludes(text, 'Next stage: `review`');
  });

  test('no here document and no text through the shell', () => {
    assertNoShellText(text);
  });
});

describe('the export workflow', () => {
  let text: string;

  beforeEach(() => {
    text = workflow('export');
  });

  test('it is the export workflow and records its state', () => {
    assert.ok(text.startsWith('# export\n'));
    assertIncludes(text, `\`${STATE_PREFIX} export --title '<id>'\``, '`clear --pack arch`');
  });

  test('the docx comes from pandoc with an optional reference document', () => {
    const docx = sectionOf(text, 'design.docx');
    assertIncludes(docx, '`pandoc --sandbox "<docs_dir>/<id>/design.md" -f markdown -t docx -o "<docs_dir>/<id>/design.docx"`',
      '--reference-doc "<reference_docx>"', 'reference_docx');
  });

  test('the xlsx files come from xlsx.mts with Node alone', () => {
    const xlsx = sectionOf(text, 'trace.xlsx and requirements.xlsx');
    for (const name of ['trace', 'requirements']) {
      subtest(name, () => assertIncludes(xlsx, `\`${XLSX_WRITE} "<docs_dir>/<id>/${name}.md" "<docs_dir>/<id>/${name}.xlsx"\``));
    }
    has(xlsx, ['Node 22.18', 'nothing else']);
    assert.doesNotMatch(text, /\buv\b|openpyxl|xlsx\.py|python/i);
  });

  test('csv is written only when the user asks for it', () => {
    const xlsx = sectionOf(text, 'trace.xlsx and requirements.xlsx');
    has(xlsx, ['asks for CSV', '--csv', 'trace.csv', 'requirements.csv', 'Without that request there is no CSV']);
    for (const name of ['trace', 'requirements']) {
      subtest(name, () => assertIncludes(xlsx, `\`${XLSX_WRITE} "<docs_dir>/<id>/${name}.md" "<docs_dir>/<id>/${name}.xlsx" --csv\``));
    }
  });

  test('a missing tool is named, with no csv fallback', () => {
    const missing = sectionOf(text, 'When a tool is missing');
    has(missing, ['design.docx was not made', '`pandoc`', 'Node', '22.18', 'no fallback for the tables', 'not made']);
    assert.doesNotMatch(missing, /\.csv|--csv/);
    assert.doesNotMatch(text, /falls back to CSV|CSV in place of/);
  });

  test('it lists the files made by looking for them', () => {
    const report = sectionOf(text, 'Report');
    has(report, ['files made', 'not made', 'ls', 'design.docx', 'trace.xlsx', 'requirements.xlsx', '.csv']);
  });

  test('only file paths go through the shell', () => {
    assert.match(text, /never pass[^.\n]*document text through the shell[^.\n]*only file paths/i);
  });

  test('it reports the trace check result without stopping', () => {
    assertIncludes(text, TRACE_RUN);
    assert.match(text, /does not stop|without stopping|never stops/i);
  });

  test('no here document and no text through the shell', () => {
    assertNoShellText(text);
  });
});

describe('the review workflow', () => {
  let text: string;

  beforeEach(() => {
    text = workflow('review');
  });

  test('it is the review workflow and records its state', () => {
    assert.ok(text.startsWith('# review\n'));
    assertIncludes(text, `\`${STATE_PREFIX} review --title '<id>'\``);
    for (const checks of ['pass', 'fail', 'none']) {
      subtest(checks, () => assertIncludes(text, `set --pack arch --stage review --checks ${checks}`));
    }
  });

  test('it needs an approved register, a design and a matrix', () => {
    const gate = sectionOf(text, 'Before the handoff');
    has(gate, [`\`${APPROVED_MARK}\``, '`design.md`', '`trace.md`', '`/nexus:arch intake <id>`',
      '`/nexus:arch design <id>`', 'writes nothing']);
  });

  test('it runs both checks and hands their results over', () => {
    const checks = sectionOf(text, 'Evidence for the reviewer');
    assertIncludes(checks, `\`${TRACE_RUN}\``, `\`${PROSE_RUN} <file>\``);
    has(checks, ['exit code', 'not_run', 'design.md', 'trace.md', 'requirements.md', "RFP's language", 'trace_check',
      'prose_check']);
  });

  test('the reviewer is an agent that did not write the design', () => {
    const who = sectionOf(text, 'Who reviews');
    has(who, ['references/agent-contract.md', '`nexus:arch-reviewer`', '`arch-reviewer`', 'references/agents/reviewer.md',
      'new session', 'Never this session', 'blocked', 'wrote the design', 'agents.reviewer']);
  });

  test('the fingerprint is taken before and after the agent', () => {
    assertIncludes(text, 'fingerprint');
    assert.match(text, /before you hand it over[^.\n]*after it returns|before and after/i);
  });

  test('a copy of an unreadable rfp file lives in a temporary folder that is removed', () => {
    assertIncludes(text, 'mktemp -d', 'rfp_copies');
    assert.match(text, /`rm -r`/);
  });

  test('the verdict block and what each verdict does', () => {
    const verdict = sectionOf(text, 'Verdict');
    has(verdict, ['verdict: pass | fail | blocked', 'independence: agent | subagent | new session | none (blocked)',
      'fingerprint:', 'findings:', '[blocking]', '[non-blocking]', '[pre-existing]', '`fail`', '`blocked`', '`pass`',
      '`design`', '`intake`', 'approval', '`export`', 'issuer']);
  });

  test('the parent checks each blocking finding before the verdict', () => {
    assert.match(text, /checking that each blocking finding[^.\n]*(read|rerun)/i);
  });

  test('review writes nothing in the project', () => {
    const never = sectionOf(text, 'Never');
    has(never, ['register', 'design.md', 'trace.md', 'this session']);
  });

  test('no here document and no text through the shell', () => {
    assertNoShellText(text);
  });
});

describe('the workflows together', () => {
  test('intake writes and design checks the same marker', () => {
    for (const name of ['intake', 'design']) subtest(name, () => assertIncludes(workflow(name), `\`${APPROVED_MARK}\``));
  });

  test('the marker regex in design matches what intake writes', () => {
    const marker = /^approved: (\d{4}-\d{2}-\d{2}), by user$/;
    assert.match(APPROVED_MARK.replace('<YYYY-MM-DD>', '2026-12-14'), marker);
    assertIncludes(workflow('design'), '\\d{4}-\\d{2}-\\d{2}');
  });

  test('every route in the skill has a workflow file', () => {
    const rows = routeRows(read(SKILL));
    assert.deepEqual(rows.map(([word]) => word), ROUTES);
    for (const [word, path] of rows) {
      subtest(word, () => assert.ok(statSync(join(SKILL_DIR, path), { throwIfNoEntry: false })?.isFile(), `${path} does not exist`));
    }
  });

  test('every route with a workflow file here is a route', () => {
    for (const file of readdirSync(WORKFLOWS).filter((name) => name.endsWith('.md'))) {
      subtest(file, () => assert.ok(ROUTES.includes(file.slice(0, -3))));
    }
  });

  test('no workflow builds a command from document text', () => {
    for (const name of ROUTES) {
      subtest(name, () => {
        const text = workflow(name);
        assertNoShellText(text);
        assert.ok(!text.includes('<<'));
      });
    }
  });
});
