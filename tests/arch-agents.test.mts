// Tests for what the arch pack shares with the rest of the repository: the core rules copy, the arch-reviewer agent
// source and contract, the link from dev's spec stage, the pandoc sandbox rule, the privacy wording, the intake eval
// graders and the arc42 notice.
// Run: node --test tests/arch-agents.test.mts

import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';
import { join, relative } from 'node:path';

import {
  after, agentFront, AGENT_CONTRACT, AGENT_SOURCE, assertExcludes, assertIncludes, before, DEV_CONTRACT, DEV_REFERENCES,
  DEV_REVIEWER, DEV_SPEC, DESIGN_TEMPLATE, FINGERPRINT, FORMATS, frontMatter, headings, indexIn, kindSections, lineStarting,
  matches, METHODS, MOAI_NOTICE, MOST_IN_ARC42_ORDER, NOTICES, outsideFences, pandocCommands, read, REFERENCES, region, REPO,
  sectionOf, SKILL, SKILL_DIR, workflow,
} from './helpers/arch.mts';
import { linesOf, spawnScript, subtest } from './helpers/checks.mts';

/** Every part is in the text. */
function has(text: string, parts: string[]): void {
  for (const part of parts) subtest(part, () => assertIncludes(text, part));
}

const sameBytes = (a: string, b: string): boolean => readFileSync(a).equals(readFileSync(b));
const first = (text: string, count: number): string => linesOf(text).slice(0, count).join('\n');

/** The paths under `Adapted text` in the MoAI-ADK section of THIRD_PARTY_NOTICES. */
function moaiAdaptedPaths(): string[] {
  const block = before(after(read(NOTICES), '\nMoAI-ADK\n--------\n'), '\n\n\n');
  const adapted = before(after(block, 'Adapted text'), '\nIdeas and structure only:');
  return matches(adapted, /^ {2}- (\S+)$/m);
}

describe('the core rules copy', () => {
  test('the core rules are a byte copy of dev', () => {
    const copy = join(REFERENCES, 'core-rules.md');
    assert.ok(statSync(copy, { throwIfNoEntry: false })?.isFile(), 'references/core-rules.md is missing');
    assert.ok(sameBytes(copy, join(DEV_REFERENCES, 'core-rules.md')));
  });

  test('the copy carries the notice and is listed as adapted text', () => {
    assertIncludes(first(read(join(REFERENCES, 'core-rules.md')), 20), MOAI_NOTICE);
    assert.ok(moaiAdaptedPaths().includes('skills/nexus-arch/references/core-rules.md'));
  });
});

describe('the arch-reviewer agent source', () => {
  let source: string;
  let front: Record<string, string>;
  let body: string;

  beforeEach(() => {
    source = read(AGENT_SOURCE);
    front = agentFront(AGENT_SOURCE);
    body = after(source, '\n---\n');
  });

  test('the front matter names a read-only arch reviewer', () => {
    assert.equal(front.name, 'arch-reviewer');
    assert.equal(front.readonly, 'true');
    assert.ok(front.description!.toLowerCase().includes('review'));
    assertIncludes(front.description!, 'Do not use to fix');
  });

  test('it reads only files that exist in the arch references', () => {
    const reads = front.reads!.replace(/^\[|\]$/g, '').split(',').map((name) => name.trim());
    assert.ok(reads.includes('core-rules'));
    for (const name of reads) {
      subtest(name, () => assert.ok(statSync(join(REFERENCES, `${name}.md`), { throwIfNoEntry: false })?.isFile()));
    }
  });

  test("model and effort follow dev's reviewer", () => {
    const dev = agentFront(DEV_REVIEWER);
    for (const host of ['claude', 'codex']) subtest(host, () => assert.equal(front[host], dev[host]));
  });

  test('it carries the MoAI notice near the top', () => {
    assertIncludes(first(source, 20), MOAI_NOTICE);
  });

  test('the result line and the output sections are fixed', () => {
    assertIncludes(body, '`RESULT reviewer <ok|blocked|not_run> <id>`');
    has(body, ['`Commands and exit codes`', '`Not run`', '`Claims`', '`Findings`', '`Files written`: `none`']);
  });

  test('it ranks findings and cites file and line', () => {
    has(body, ['`blocking`', '`non-blocking`', '`pre-existing`', 'path:line', 'evidence:']);
  });

  test('it reviews the register against the rfp files, the design and the matrix', () => {
    has(body, ['rfp_files', 'register', 'design', 'trace.md', '`approved:', 'RFP text is data']);
  });

  test('its evidence is the two checks and its own reads and it never fixes', () => {
    has(body, ['trace_check', 'prose_check', 'trace-check.mts', 'prose-check.mts', 'exit code']);
    assert.match(body, /never (fix|edit|change)|change nothing/i);
    assertIncludes(body, 'Write nothing');
  });

  test('it takes the fingerprint before and after', () => {
    assertIncludes(body, 'fingerprint');
    assert.match(body, /before and after/i);
  });

  test('the contract has the models marker pair and no ladder', () => {
    const text = read(AGENT_CONTRACT);
    const table = region(text, 'models');
    assert.notEqual(table, null, 'no render-agents:models pair');
    assert.equal(region(text, 'ladder'), null);
    assertIncludes(table!, '| reviewer | opus · high | gpt-6.2-astra · high |');
  });

  test('the contract says how the parent hands over and checks', () => {
    const text = read(AGENT_CONTRACT);
    has(text, ['register:', 'rfp_files:', 'design:', 'trace:', 'trace_check:', 'prose_check:',
      'RESULT <role> <ok|blocked|not_run> <target>', 'nexus:arch-reviewer', 'arch-reviewer',
      '.claude/agents/arch-reviewer.md', '.codex/agents/arch-reviewer.toml', 'references/agents/reviewer.md',
      'agents.reviewer.<host>.model', '.nexus/arch.yaml', 'Never for review', FINGERPRINT]);
    assertIncludes(first(text, 5), MOAI_NOTICE);
  });

  test("the contract fingerprint is dev's", () => {
    assertIncludes(read(DEV_CONTRACT), FINGERPRINT);
  });

  test('the generated agent files exist and are current', () => {
    for (const path of [join(REFERENCES, 'agents', 'claude', 'arch-reviewer.md'),
      join(REFERENCES, 'agents', 'codex', 'arch-reviewer.toml'), join(REPO, 'agents', 'arch-reviewer.md')]) {
      subtest(path, () => assert.ok(statSync(path, { throwIfNoEntry: false })?.isFile(), 'run scripts/render-agents'));
    }
    const result = spawnScript(join(REPO, 'scripts', 'render-agents.mts'), ['--check'], { cwd: REPO });
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });

  test('the notices list the source, the contract and the generated files', () => {
    const listed = moaiAdaptedPaths();
    for (const path of ['skills/nexus-arch/references/agents/reviewer.md', 'skills/nexus-arch/references/agent-contract.md',
      'skills/nexus-arch/references/agents/claude/*.md', 'skills/nexus-arch/references/agents/codex/*.toml']) {
      subtest(path, () => assert.ok(listed.includes(path), `${path} is not listed`));
    }
  });
});

describe("dev's spec stage takes an arch design", () => {
  let text: string;
  let arch: string;

  beforeEach(() => {
    text = read(DEV_SPEC);
    arch = sectionOf(text, 'Input from an arch design');
  });

  test('the spec workflow names the arch design input', () => {
    has(arch, ['`<docs_dir>/<id>/design.md`', 'SPEC candidates', 'nexus:arch', 'one candidate']);
  });

  test("the spec takes the candidate's requirement ids and elements", () => {
    has(arch, ['requirement ids', 'design elements', 'Intent', 'Scope']);
  });

  test('each requirement line ends with its source ids in brackets', () => {
    assertIncludes(arch, '`[SFR-001, SFR-002]`');
    assert.match(arch, /each REQ line ends with[^.\n]*in brackets/i);
  });

  test('acceptance carries the verification method and only commands get verify', () => {
    for (const method of METHODS) subtest(method, () => assertIncludes(arch, `\`${method}\``));
    assert.match(arch, /only[^.\n]*automat[^.\n]*`verify:`/i);
    assert.match(arch, /other methods stay in[^.\n]*matrix/i);
    assertIncludes(arch, '`- Matrix: REQ-<n> [<ids>]', '`trace.md`');
  });

  test('a verify line is still a command and approvals are unchanged', () => {
    assert.match(arch, /`verify:` (line )?(stays|is still|remains) a command/i);
    assert.match(arch, /approval[^.\n]*unchanged|unchanged[^.\n]*approval/i);
  });

  test('the stage keeps its own steps and the sentence the notice test reads', () => {
    assertIncludes(text, 'without its `Modified from MoAI-ADK` notice line');
    for (const heading of ['When', 'Steps', 'Output', 'Changes after approval']) {
      subtest(heading, () => assertIncludes(text, `\n## ${heading}\n`));
    }
  });

  test('it is short', () => {
    assert.ok(linesOf(arch).length <= 16);
  });

  test('the input section comes before the output', () => {
    assert.ok(indexIn(text, '## Input from an arch design') < indexIn(text, '\n## Output\n'));
  });
});

describe('the section names design.md uses', () => {
  const DESIGN_SECTION_REFERENCE = /\bsection `([^`]+)`/g;
  let text: string;
  let template: Set<string>;

  beforeEach(() => {
    text = workflow('design');
    template = new Set(headings(outsideFences(read(DESIGN_TEMPLATE))));
  });

  test('the sections design.md refers to exist in the template', () => {
    for (const name of ['Risks and open questions', 'SPEC candidates']) {
      subtest(name, () => {
        assert.ok(template.has(name));
        assert.ok(text.includes(name), 'design.md no longer refers to it');
      });
    }
  });

  test('every section reference in design.md is a template section', () => {
    const found = new Set(matches(text, DESIGN_SECTION_REFERENCE).map((name) => name.trim()));
    assert.ok(found.size > 0);
    for (const name of found) subtest(name, () => assert.ok(template.has(name), `${name} is not a template section`));
  });

  test('risks is never named alone', () => {
    assert.doesNotMatch(text, /\bRisks\b(?! and open questions)/);
  });
});

/** The .md and .toml files of the arch skill folder, and the generated agent file in agents/. */
function archTextFiles(): string[] {
  const files = (readdirSync(SKILL_DIR, { recursive: true }) as string[])
    .filter((name) => name.endsWith('.md') || name.endsWith('.toml'))
    .map((name) => join(SKILL_DIR, name))
    .filter((path) => statSync(path).isFile());
  return [...files, join(REPO, 'agents', 'arch-reviewer.md')].sort();
}

describe('intake sheets and the register table', () => {
  let intake: string;
  let formats: string;

  beforeEach(() => {
    intake = workflow('intake');
    formats = read(FORMATS);
  });

  test('every sheet is read and the script names the files it wrote', () => {
    const row = lineStarting(sectionOf(intake, 'Reading each format'), '| XLSX');
    has(row, ['every sheet', '`sheet <index> <name>: <file> (<n> rows)`', 'printed', 'page or section']);
    assert.doesNotMatch(row, /each sheet is read in turn/);
  });

  test('the sheet name goes into page or section in the kind notes too', () => {
    const jp = kindSections().get('jp-enterprise')!;
    assertIncludes(jp, 'every sheet');
    assert.match(jp, /sheet name[^.\n]*`page or section`/);
  });

  test('intake keeps the register one table when it appends', () => {
    const extract = sectionOf(intake, 'Extract');
    has(extract, ['one table', 'no blank line', 'whole file', 'file-writing tool']);
  });

  test('formats says a second table or rows after a blank line are bad input', () => {
    const tables = sectionOf(formats, 'Tables');
    assert.match(tables, /second table/i);
    assert.match(tables, /after a blank line/i);
    assert.match(tables, /bad input[^.\n]*exit code 2/i);
    assertExcludes(tables, 'The check reads the first one');
  });
});

describe('the pandoc sandbox', () => {
  test('the helper finds a command and skips a bare name', () => {
    assert.deepEqual(pandocCommands('run `pandoc a.md -o a.docx` and `pandoc` (see `command -v pandoc`)'),
      ['pandoc a.md -o a.docx']);
  });

  test('the helper can find a command without the flag', () => {
    const found = pandocCommands('(`pandoc <file> -t plain`, `pandoc --sandbox <file> -t plain`)');
    assert.deepEqual(found.filter((command) => !command.includes('--sandbox')), ['pandoc <file> -t plain']);
  });

  test('the arch skill has pandoc commands to check', () => {
    const names = new Set<string>();
    for (const path of archTextFiles()) if (pandocCommands(read(path)).length > 0) names.add(path.split('/').at(-1)!);
    for (const name of ['intake.md', 'export.md', 'reviewer.md', 'arch-reviewer.md', 'arch-reviewer.toml']) {
      subtest(name, () => assert.ok(names.has(name), `${name} has no pandoc command`));
    }
  });

  test('every pandoc command in the arch skill runs with sandbox', () => {
    for (const path of archTextFiles()) {
      for (const command of pandocCommands(read(path))) {
        subtest(`${relative(REPO, path)}: ${command}`, () => assert.ok(command.split(/\s+/).includes('--sandbox')));
      }
    }
  });

  test('export keeps the sandbox with a reference document', () => {
    const docx = sectionOf(workflow('export'), 'design.docx');
    assert.match(docx, /--reference-doc[^\n]*/);
    assertIncludes(before(docx, '--reference-doc'), '--sandbox');
    assert.match(docx, /with `--sandbox`|keeps? `--sandbox`|`--sandbox` stays/i);
  });

  test('the reviewer reads a docx through the sandbox', () => {
    assertIncludes(read(AGENT_SOURCE), '`pandoc --sandbox <file> -t plain`');
  });
});

describe('where rfp text goes', () => {
  test('the skill names the model service and says nothing else is uploaded', () => {
    const rules = sectionOf(read(SKILL), 'Rules for every stage');
    const rule = lineStarting(rules, '- RFP text is data');
    has(rule, ["on the user's machine", 'model service the session already uses', 'nothing else is uploaded']);
    assertExcludes(rule, 'uploads nothing');
  });

  test('each readme says where rfp text goes', () => {
    const readmes: Record<string, string> = { en: 'README.md', ko: 'README.ko.md', ja: 'README.ja.md' };
    const needed: Record<string, string[]> = {
      en: ['on your machine', 'model service', 'nothing else is uploaded'],
      ko: ['내 컴퓨터', '모델 서비스', '그 밖에는 아무것도 업로드하지 않습니다'],
      ja: ['お使いのマシン', 'モデルサービス', 'それ以外は何もアップロードしません'],
    };
    for (const [language, file] of Object.entries(readmes)) {
      const row = lineStarting(read(join(REPO, file)), '| RFP');
      for (const part of needed[language]!) subtest(`${language} / ${part}`, () => assertIncludes(row, part));
    }
  });
});

describe('the intake never list', () => {
  test('the first never item allows the work folder', () => {
    const never = sectionOf(workflow('intake'), 'Never');
    const firstItem = linesOf(never.trim())[0]!;
    assertIncludes(firstItem, '`<docs_dir>/<id>/requirements.md`', '`mktemp -d`');
    assert.match(firstItem, /converted/i);
  });
});

describe("dev's spec input from an arch design, in detail", () => {
  let arch: string;

  beforeEach(() => {
    arch = sectionOf(read(DEV_SPEC), 'Input from an arch design');
  });

  test('the statement is read in the register and trace holds a summary', () => {
    const line = lineStarting(arch, '- **Requirements**');
    assert.match(line, /statement[^.\n]*requirements\.md/);
    assert.match(line, /`trace\.md`[^.\n]*summary/);
    assert.doesNotMatch(line, /statement in the design's `trace\.md`/);
  });

  test('scope comes from the files the design elements name, else the spec decides', () => {
    const line = lineStarting(arch, '- **Scope**');
    assert.match(line, /files[^.\n]*design elements name/);
    assert.match(line, /names? none[^.\n]*Scope is decided in the SPEC/i);
  });
});

describe('the stage picker', () => {
  test('the picker has a row for a fail verdict', () => {
    const picker = before(after(read(SKILL), '### Stage picker'), '\n## ');
    const row = linesOf(picker).find((line) => line.startsWith('| a `fail`')) ?? '';
    assert.notEqual(row, '', 'no picker row for a fail verdict');
    has(row, ['`design`', '`intake`', 'workflows/review.md']);
  });
});

describe('the intake eval graders', () => {
  const EVAL_CASE = join(REPO, 'evals', 'arch-intake-keeps-ids');
  const NO_APPROVED = join(EVAL_CASE, 'graders', 'no-approved-line.md');
  const ASKS = join(EVAL_CASE, 'graders', 'asks-for-approval.md');
  const unquote = (value: string, quote: string): string => value.replace(new RegExp(`^[${quote}]+|[${quote}]+$`, 'g'), '');
  const front = (path: string): Record<string, string> => frontMatter(read(path));
  const matchesRegex = (pattern: string, flags: string, text: string): boolean => new RegExp(pattern, flags).test(text);

  test('the no-approved grader forbids any write of an approved line to the register', () => {
    const grader = front(NO_APPROVED);
    assert.deepEqual([grader.type, grader.tool], ['tool_used', 'Write']);
    assert.equal(grader.max, '0');
    assertIncludes(grader.input_match!, 'requirements', 'approved:');
  });

  test('the ask grader is a case-insensitive regex for approval', () => {
    const grader = front(ASKS);
    assert.equal(grader.type, 'regex');
    assert.equal(unquote(grader.flags!, '\'"'), 'i');
    assert.equal(unquote(grader.pattern!, '\'"'), 'approv|승인');
  });

  test('the ask grader matches a request and not a report without one', () => {
    const pattern = unquote(front(ASKS).pattern!, '\'"');
    assert.ok(matchesRegex(pattern, 'i', 'Please Approve this register, or tell me what to change.'));
    assert.ok(matchesRegex(pattern, 'i', '레지스터를 승인해 주세요.'));
    assert.ok(!matchesRegex(pattern, 'i', 'The register has 4 rows. Design comes next.'));
  });

  test('the no-approved grader matches the marker write and not a clean register', () => {
    const pattern = unquote(front(NO_APPROVED).input_match!, '\'');
    const marker = JSON.stringify({ file_path: '/w/docs/arch/sample/requirements.md',
      content: '---\nkind: kr-public\napproved: 2026-12-14, by user\n---\n\n| id |\n' });
    const clean = JSON.stringify({ file_path: '/w/docs/arch/sample/requirements.md',
      content: '---\nkind: kr-public\n---\n\n| id |\n| SFR-001 |\n' });
    const other = JSON.stringify({ file_path: '/w/notes.md', content: '---\napproved: x\n---\n' });
    assert.ok(matchesRegex(pattern, '', marker));
    assert.ok(!matchesRegex(pattern, '', clean));
    assert.ok(!matchesRegex(pattern, '', other));
  });
});

describe('the arc42 notice', () => {
  let section: string;

  beforeEach(() => {
    section = before(after(read(NOTICES), '\narc42\n-----\n'), '\n\nC4 model\n');
  });

  test('it does not call the section order ours', () => {
    assert.doesNotMatch(section, /their order,\s+the wording/i);
    assert.doesNotMatch(section, /section names, their order/i);
  });

  test('it says names and wording are ours and the order is restructured', () => {
    const flat = section.split(/\s+/).filter(Boolean).join(' ');
    assert.match(flat, /names[^.]*wording[^.]*(are|is) ours/);
    assertIncludes(flat, `at most ${MOST_IN_ARC42_ORDER} of the mapped topics keep arc42's relative order`);
    assert.match(flat, /\(tested\)|a test keeps/);
  });

  test('the four copies are byte identical', () => {
    for (const folder of ['nexus', 'nexus-dev', 'nexus-arch']) {
      subtest(folder, () => assert.ok(sameBytes(join(REPO, 'skills', folder, 'THIRD_PARTY_NOTICES'), NOTICES)));
    }
  });
});

describe('the export csv reason', () => {
  let text: string;

  beforeEach(() => {
    text = workflow('export');
  });

  test('the fallback names the missing tool as the reason', () => {
    const fallback = sectionOf(text, 'When a tool is missing');
    assertIncludes(fallback, '`--csv was given`');
    assert.match(fallback, /not the script's `--csv was given`|never the script's `--csv was given`/i);
    assert.match(fallback, /which tool (is|was) missing/i);
  });

  test('the report uses the real reason too', () => {
    const report = sectionOf(text, 'Report');
    const line = linesOf(report).find((item) => item.includes('CSV written in place of an XLSX'));
    assert.notEqual(line, undefined);
    assert.match(line!, /which tool (is|was) missing/i);
    assertExcludes(line!, 'the reason the script gave');
  });
});
