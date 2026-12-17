// Tests for the arch pack: its packs.json entry, its entry skill, the core catalog row, the reference documents
// (formats.md, rfp-kinds.md, design-template.md) and the settings schema.
// The workflows are in arch-workflows.test.mts; the agent, the dev link and the notices are in arch-agents.test.mts.
// Run: node --test tests/arch.test.mts

import assert from 'node:assert/strict';
import { copyFileSync, statSync, writeFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';
import { join } from 'node:path';

import { run } from '../skills/nexus-arch/scripts/trace-check.mts';
import {
  after, ARC42_COUNTERPART, ARC42_TOPICS, assertExcludes, assertIncludes, before, CATALOG, designElements, DESIGN_TEMPLATE,
  escapeRegex, fencedBlocks, findAll, FORMATS, frontMatter, GENERATED_ID, hasTraceOrAdded, headings, kindField,
  kindIdPattern, kindMarkers, kindSections, KIND_FIELDS, longestInOrder, matches, MATRIX_COLUMNS, METHODS,
  MOST_IN_ARC42_ORDER, outsideFences, PACKS, parseSettings, read, REGISTER_COLUMNS, registerRows, REPO, rfpSections,
  RFP_FIXTURES, ROUTES, routeRows, SAMPLE_KINDS, SCHEMA, schemaErrors, scriptRegex, sectionOf, SKILL,
  stateCommands, TEMPLATE, TEMPLATE_SECTIONS, tableAfter, LEGACY_TOOL, TOOLS, TRACE_CHECK, TRACE_FIXTURE, UNCONFIRMED_MARK,
  APPROVED_MARK, workflow,
} from './helpers/arch.mts';
import { Sandbox, spawnScript, subtest, linesOf } from './helpers/checks.mts';

const SPEC_CANDIDATE = /^- S\d+ \S.*: \S.* \(D-\d+(?:, D-\d+)*\)$/;
const SOURCE_HEADINGS = ['Introduction and Goals', 'Context and Scope', 'Building Block View', 'Runtime View',
  'Deployment View', 'Crosscutting Concepts', 'Architecture Decisions', 'Risks and Technical Debt',
  'Context and Problem Statement', 'Decision Drivers', 'Considered Options', 'Decision Outcome'];

describe('the arch pack entry', () => {
  let pack: Record<string, unknown>;
  let text: string;

  beforeEach(() => {
    pack = (JSON.parse(read(PACKS)) as { packs: Record<string, Record<string, unknown>> }).packs.arch!;
    text = read(SKILL);
  });

  test('packs.json describes the arch pack', () => {
    assert.equal(pack.domain, 'engineering');
    assert.equal(pack.settings, '.nexus/arch.yaml');
    assert.deepEqual(pack.requires, ['core']);
    assert.deepEqual(pack.skills, { flow: { name: 'nexus:arch', path: 'skills/nexus-arch' } });
    assert.deepEqual(pack.targets, ['claude-code', 'codex']);
    assert.ok(pack.description);
  });

  test('the skill is named nexus:arch', () => {
    const front = frontMatter(text);
    assert.equal(front.name, 'nexus:arch');
    assert.ok(front['argument-hint']!.includes('setup|intake|design|review|export'));
    assert.ok(front.description!.includes('/nexus:arch'));
    assert.ok(front.description!.includes('$nexus:arch'));
  });

  test('the first word routes to one workflow each', () => {
    const rows = routeRows(text);
    assert.deepEqual(rows.map(([word]) => word), ROUTES);
    for (const [word, path] of rows) subtest(word, () => assert.equal(path, `workflows/${word}.md`));
  });

  test('no word shows a stage picker', () => {
    assertIncludes(text, '| (nothing) | Show the stage picker below |', '### Stage picker');
    const picker = before(after(text, '### Stage picker'), '\n## ');
    for (const word of ROUTES) subtest(word, () => assertIncludes(picker, `\`${word}\``));
  });

  test('allowed tools cover state, prose check, trace check and xlsx', () => {
    const allowed = frontMatter(text)['allowed-tools']!;
    for (const script of ['../nexus/scripts/state.mjs', '../nexus/scripts/prose-check.mts', 'scripts/trace-check.mts',
      'scripts/xlsx.mts']) {
      subtest(script, () => assertIncludes(allowed, `Bash(node "\${CLAUDE_SKILL_DIR}/${script}" *)`));
    }
  });

  test('every script a workflow runs with node is in allowed-tools', () => {
    const allowed = frontMatter(text)['allowed-tools']!;
    const called = new Set<string>();
    for (const name of ['setup', 'intake', 'design', 'review', 'export']) {
      for (const found of workflow(name).matchAll(/node "\$\{CLAUDE_SKILL_DIR\}\/([^" ]+\.m(?:ts|js))"/g)) called.add(found[1]!);
    }
    assert.ok(called.has('scripts/xlsx.mts'), [...called].join(', '));
    for (const script of called) {
      subtest(script, () => assertIncludes(allowed, `Bash(node "\${CLAUDE_SKILL_DIR}/${script}" *)`));
    }
  });

  test('the settings table lists every setting a stage uses', () => {
    const table = before(after(text, '## Project settings'), '\n## ');
    for (const setting of ['language.conversation', 'language.docs', 'protected', 'docs_dir', 'reference_docx', 'tools.*',
      'agents.reviewer.<host>']) {
      subtest(setting, () => assert.match(table, new RegExp(`^\\| \`${escapeRegex(setting)}\`[^|]* \\|`, 'm')));
    }
    assert.match(table, /^\| `reference_docx`[^|]* \| export \|$/m);
  });

  test('the settings files and the core skill are named', () => {
    for (const part of ['.nexus/project.yaml', '.nexus/arch.yaml', 'references/arch-schema.json', 'docs_dir',
      'language.docs', 'references/output-style.md', 'references/writing/', 'references/core-rules.md',
      '${CLAUDE_SKILL_DIR}/../nexus/']) {
      subtest(part, () => assertIncludes(text, part));
    }
  });

  test('session state commands record the arch pack', () => {
    assertIncludes(text, 'node "${CLAUDE_SKILL_DIR}/../nexus/scripts/state.mjs" <command>',
      '--session "${CLAUDE_SESSION_ID}" --data "${CLAUDE_PLUGIN_DATA}"');
    const commands = stateCommands(text);
    assert.ok(commands.length > 0);
    assert.deepEqual(new Set(commands.map(([, name]) => name)), new Set(['arch']));
    assert.deepEqual(new Set(commands.map(([kind]) => kind)), new Set(['set', 'clear']));
  });

  test('the agents table names the reviewer', () => {
    const table = before(after(text, '## Agents'), '\n## ');
    assert.match(table, /\| `reviewer` \| review \| nothing \|/);
    assertIncludes(table, 'nexus:arch-reviewer', 'arch-reviewer');
  });

  test('the handoff table lists what each stage leaves', () => {
    const table = after(text, '## Handoff between stages');
    for (const part of ['`.nexus/arch.yaml`', 'requirements.md', 'design.md', 'trace.md', 'design.docx', 'trace.xlsx',
      'requirements.xlsx']) {
      subtest(part, () => assertIncludes(table, part));
    }
  });

  test('the skill keeps to arch', () => {
    for (const part of ['Size tiers', 'dev.yaml', 'key-scan', '`builder`', 'git.commit']) {
      subtest(part, () => assertExcludes(text, part));
    }
  });

  test('the core catalog has a row for the pack', () => {
    assertIncludes(read(CATALOG), '| `arch` | `nexus:arch` | `.nexus/arch.yaml` |');
  });

  test('check-names lists every pack', () => {
    const result = spawnScript(join(REPO, 'scripts', 'check-names.mts'), [], { cwd: REPO });
    assert.equal(result.code, 0, result.stderr);
    assertIncludes(result.stdout, '6 skills, 6 packs with an entry skill, 0 errors');
  });
});

describe('formats.md', () => {
  let text: string;

  beforeEach(() => {
    text = read(FORMATS);
  });

  test('the register header is the one trace check reads', () => {
    assert.deepEqual(tableAfter(text, 'The register: requirements.md')[0], REGISTER_COLUMNS);
  });

  test('the matrix header is the one trace check reads', () => {
    assert.deepEqual(tableAfter(text, 'The matrix: trace.md')[0], MATRIX_COLUMNS);
  });

  test('the header lines are also the ones in the script', () => {
    const script = read(TRACE_CHECK);
    for (const [name, columns] of [['REGISTER_COLUMNS', REGISTER_COLUMNS], ['MATRIX_COLUMNS', MATRIX_COLUMNS]] as const) {
      subtest(name, () => {
        const declared = new RegExp(`const ${name}(?::[^=]*)? = \\[(.*?)\\];`, 's').exec(script);
        assert.notEqual(declared, null, `no ${name} in trace-check.mts`);
        assert.deepEqual(matches(declared![1]!, /'([^']+)'/g), columns);
      });
    }
  });

  test('the register front matter is described', () => {
    const body = before(after(text, '## The register: requirements.md'), '\n## ');
    for (const part of ['front matter', '`kind:`', `\`${APPROVED_MARK}\``, 'kr-public', 'na-public', 'jp-enterprise',
      'private', '`intake`', '`design` refuses', 'ignored']) {
      subtest(part, () => assertIncludes(body, part));
    }
  });

  test('every column has a rule', () => {
    for (const [heading, columns] of [['The register: requirements.md', REGISTER_COLUMNS],
      ['The matrix: trace.md', MATRIX_COLUMNS]] as const) {
      const body = before(after(text, `## ${heading}`), '\n## ');
      for (const column of columns) subtest(`${heading} / ${column}`, () => assertIncludes(body, `\`${column}\``));
    }
  });

  test('the yes, no and reason rules are stated', () => {
    const register = before(after(text, '## The register: requirements.md'), '\n## ');
    for (const part of ['`yes` or `no`', 'R-<n>', 'generated', 'empty', 'unique', 'evaluation-only', 'bidder instruction']) {
      subtest(part, () => assertIncludes(register, part));
    }
  });

  test('the verification methods are exactly the four', () => {
    const body = before(after(text, '## Verification methods'), '\n## ');
    assert.deepEqual(matches(body, /^- `([A-Za-z]+)`/m), METHODS);
  });

  test('the design element form is described', () => {
    const body = before(after(text, '## Design elements: design.md'), '\n## ');
    for (const part of ['### D-<n> <name>', 'Traces:', 'added:']) subtest(part, () => assertIncludes(body, part));
  });

  test('the not covered form is described in the matrix', () => {
    assertIncludes(before(after(text, '## The matrix: trace.md'), '\n## '), 'not covered: <reason>');
  });

  test('the folder layout is given', () => {
    const body = before(after(text, '## Folder layout'), '\n## ');
    for (const part of ['<docs_dir>/<id>/', 'requirements.md', 'design.md', 'trace.md']) {
      subtest(part, () => assertIncludes(body, part));
    }
  });
});

describe('rfp-kinds.md', () => {
  let kinds: Map<string, string>;
  const kind = (name: string): string => kinds.get(name)!;

  beforeEach(() => {
    kinds = kindSections();
  });

  test('the four kinds are listed in order', () => {
    assert.deepEqual([...kinds.keys()], ['kr-public', 'na-public', 'jp-enterprise', 'private']);
  });

  test('each kind has the six fields in order', () => {
    for (const [name, section] of kinds) {
      subtest(name, () => assert.deepEqual(matches(section, /^- \*\*([^*]+)\*\*:/m), KIND_FIELDS));
    }
  });

  test('each id pattern is a regex and matches its own example', () => {
    for (const [name, section] of kinds) {
      subtest(name, () => {
        const pattern = kindIdPattern(section);
        const examples = matches(kindField(section, 'Id pattern')!, /Example ids?: (.+)/);
        assert.ok(examples.length > 0, 'the Id pattern bullet gives example ids');
        for (const example of matches(examples[0]!, /`([^`]+)`/)) {
          const found = pattern.exec(example);
          assert.notEqual(found, null, example);
          assert.equal(found![0], example);
        }
      });
    }
  });

  test('each kind has markers with an example each', () => {
    for (const [name, section] of kinds) {
      subtest(name, () => {
        assert.ok(kindMarkers(section).length > 0);
        for (const line of matches(kindField(section, 'Not-design markers')!, /^\s+- `[^`]+`(.*)$/m)) {
          assert.ok(line.trim().replace(/^[ :]+|[ :]+$/g, '').length > 3, 'each marker has an example after it');
        }
      });
    }
  });

  test('kr-public lists the NIA classes and codes', () => {
    const section = kind('kr-public');
    for (const code of ['ECR', 'SFR', 'PER', 'INR', 'DAR', 'TER', 'SER', 'QUR', 'COR', 'PMR', 'PSR']) {
      subtest(code, () => assertIncludes(section, code));
    }
    for (const part of ['제안서 작성 요령', '제안서 평가', '요구사항 분류', '고유번호', 'NIA']) {
      subtest(part, () => assertIncludes(section, part));
    }
  });

  test('na-public names the sections and the rule for a restating criterion', () => {
    const section = kind('na-public');
    for (const part of ['FAR 15.204', 'Section C', 'Section L', 'Section M', 'PSPC', 'Part 7', 'Part 4', 'SOO', 'PWS']) {
      subtest(part, () => assertIncludes(section, part));
    }
  });

  test('jp-enterprise names the priority words and IPA categories', () => {
    const section = kind('jp-enterprise');
    const categories = ['可用性', '性能・拡張性', '運用・保守性', '移行性', 'セキュリティ', 'システム環境・エコロジー'];
    for (const part of ['F-001', 'N-001', '必須', '希望', '将来', 'IPA', ...categories]) {
      subtest(part, () => assertIncludes(section, part));
    }
  });

  test('facts research did not confirm are marked', () => {
    const kr = kindField(kind('kr-public'), 'Priority words')!;
    assertIncludes(kr, UNCONFIRMED_MARK);
    for (const word of ['`선택`', '`상`', '`중`', '`하`']) subtest(word, () => assertIncludes(kr, word));
    const na = kind('na-public');
    const notes = kindField(na, 'Notes')!;
    const partsNote = notes.split('. ').find((sentence) => sentence.includes('Parts 2 and 3'));
    assert.notEqual(partsNote, undefined);
    assert.ok(before(after(notes, 'Parts 2 and 3'), 'A mandatory').includes(UNCONFIRMED_MARK), partsNote);
    const ids = kindField(na, 'Id pattern')!;
    assertIncludes(ids, UNCONFIRMED_MARK, 'M1');
  });

  test('private keeps issuer ids, else generates', () => {
    assertIncludes(kind('private'), 'R-<n>', 'generated');
  });
});

describe('the sample RFPs', () => {
  let kinds: Map<string, string>;
  let formats: string;

  beforeEach(() => {
    kinds = kindSections();
    formats = read(FORMATS);
  });

  type Sample = { folder: string; rfp: string; header: string[]; rows: Array<Record<string, string>>; pattern: RegExp;
    markers: string[] };

  function sample(kind: string): Sample {
    const folder = join(RFP_FIXTURES, kind);
    const { header, rows } = registerRows(join(folder, 'register.md'));
    const section = kinds.get(kind)!;
    return { folder, rfp: read(join(folder, 'rfp.md')), header, rows, pattern: kindIdPattern(section),
      markers: kindMarkers(section).map((marker) => marker.toLowerCase()) };
  }

  function underMarker(of: Sample, heads: string[]): boolean {
    return heads.some((heading) => of.markers.some((marker) => heading.toLowerCase().includes(marker)));
  }

  /** True when the section the row names sits under a not-design marker, in its own heading or above. */
  function rowIsUnderMarker(of: Sample, row: Record<string, string>): boolean {
    const found = rfpSections(of.rfp).find((section) => section.headings.at(-1)!.includes(row['page or section']!));
    assert.notEqual(found, undefined, `no section for ${row.id}`);
    return underMarker(of, found!.headings);
  }

  test('every kind in rfp-kinds has a sample folder', () => {
    assert.deepEqual([...SAMPLE_KINDS].sort(), [...kinds.keys()].sort());
    for (const name of kinds.keys()) subtest(name, () => assert.ok(statSync(join(RFP_FIXTURES, name)).isDirectory()));
  });

  test('a brief with no ids gets generated ids only', () => {
    const of = sample('private');
    assert.deepEqual(findAll(of.rfp, of.pattern), []);
    assert.deepEqual(new Set(of.rows.map((row) => row.generated)), new Set(['yes']));
    assert.deepEqual(of.rows.map((row) => row.id), of.rows.map((_, index) => `R-${index + 1}`));
  });

  test('the sample files exist for each sample kind', () => {
    for (const name of SAMPLE_KINDS) {
      for (const file of ['rfp.md', 'register.md']) {
        subtest(`${name} / ${file}`, () => assert.ok(statSync(join(RFP_FIXTURES, name, file)).isFile()));
      }
    }
  });

  test('every id the pattern finds in the rfp is a register row', () => {
    for (const name of SAMPLE_KINDS) {
      subtest(name, () => {
        const of = sample(name);
        const found = findAll(of.rfp, of.pattern);
        if (name !== 'private') assert.ok(found.length > 0, 'the sample holds ids of the kind');
        const ownRows = of.rows.filter((row) => row.generated === 'no').map((row) => row.id);
        assert.deepEqual(new Set(found), new Set(ownRows));
      });
    }
  });

  test('a generated row is marked and has an r id', () => {
    for (const name of SAMPLE_KINDS) {
      subtest(name, () => {
        for (const row of sample(name).rows) {
          assert.ok(['yes', 'no'].includes(row.generated!), row.id);
          assert.equal(row.generated === 'yes', GENERATED_ID.test(row.id!), row.id);
        }
      });
    }
  });

  test('every row has a source file and a page or section that the rfp shows', () => {
    for (const name of SAMPLE_KINDS) {
      subtest(name, () => {
        const of = sample(name);
        const heads = rfpSections(of.rfp).flatMap((section) => section.headings);
        for (const row of of.rows) {
          assert.ok(statSync(join(of.folder, row['source file']!)).isFile(), row.id);
          assert.ok(row['page or section'], row.id);
          assert.ok(heads.some((heading) => heading.includes(row['page or section']!)), row.id);
          assert.ok(row.statement, row.id);
        }
      });
    }
  });

  test('items under a not-design marker are no with a reason', () => {
    for (const name of SAMPLE_KINDS) {
      subtest(name, () => {
        const of = sample(name);
        // An id belongs to the section where it first appears; a later mention is a cross-reference.
        const markedIds = new Set<string>();
        const seen = new Set<string>();
        for (const section of rfpSections(of.rfp)) {
          const newIds = new Set(findAll(section.body, of.pattern).filter((id) => !seen.has(id)));
          for (const id of newIds) seen.add(id);
          if (underMarker(of, section.headings)) for (const id of newIds) markedIds.add(id);
        }
        const rowsById = new Map(of.rows.map((row) => [row.id!, row]));
        for (const id of markedIds) {
          assert.ok(rowsById.has(id), `no register row for ${id}`);
          assert.equal(rowsById.get(id)!['design requirement'], 'no', id);
        }
        for (const row of of.rows) {
          if (rowIsUnderMarker(of, row)) assert.equal(row['design requirement'], 'no', row.id);
          if (row['design requirement'] === 'no') assert.ok(row.reason, row.id);
          else assert.equal(row.reason, '', row.id);
        }
      });
    }
  });

  test('every not-design section of the rfp has a row', () => {
    for (const name of SAMPLE_KINDS) {
      subtest(name, () => {
        const of = sample(name);
        const marked = rfpSections(of.rfp).filter((section) => underMarker(of, section.headings) && section.body.trim() !== '');
        assert.ok(marked.length > 0, 'the sample has an evaluation-only or instruction section');
        for (const section of marked) {
          const heading = section.headings.at(-1)!;
          assert.ok(of.rows.some((row) => heading.includes(row['page or section']!)), heading);
        }
      });
    }
  });

  test('there is at least one yes and one no', () => {
    for (const name of SAMPLE_KINDS) {
      subtest(name, () => {
        assert.deepEqual(new Set(sample(name).rows.map((row) => row['design requirement'])), new Set(['yes', 'no']));
      });
    }
  });

  test('the register header is the one in formats.md', () => {
    const expected = tableAfter(formats, 'The register: requirements.md')[0];
    for (const name of SAMPLE_KINDS) subtest(name, () => assert.deepEqual(sample(name).header, expected));
  });

  // The register goes through trace-check's own parser. The check needs a design and a matrix too, so the test writes
  // a minimal pair: one element that traces every design requirement, one matrix row for each. Exit 0 then means the
  // register parses and has no duplicate id and no `no` row without a reason.
  test('trace check reads the register', () => {
    for (const name of SAMPLE_KINDS) {
      subtest(name, () => {
        const box = new Sandbox('nexus-arch-');
        try {
          const rows = sample(name).rows;
          copyFileSync(join(RFP_FIXTURES, name, 'register.md'), box.path('requirements.md'));
          const ids = rows.filter((row) => row['design requirement'] === 'yes').map((row) => row.id!);
          writeFileSync(box.path('design.md'), `### D-1 Whole sample\n\nTraces: ${ids.join(', ')}\n`, 'utf8');
          const matrix = [`| ${MATRIX_COLUMNS.join(' | ')} |`, `|${' --- |'.repeat(MATRIX_COLUMNS.length)}`,
            ...ids.map((id) => `| ${id} | rfp.md | summary | | D-1 | Test | accepted | sample |`)];
          writeFileSync(box.path('trace.md'), `${matrix.join('\n')}\n`, 'utf8');
          const result = run([box.root]);
          assert.equal(result.code, 0, result.stdout + result.stderr);
        } finally {
          box.cleanup();
        }
      });
    }
  });
});

describe('design-template.md', () => {
  let text: string;
  let plain: string;
  const section = (name: string): string => before(after(plain, `\n## ${name}\n`), '\n## ');

  beforeEach(() => {
    text = read(DESIGN_TEMPLATE);
    plain = outsideFences(text);
  });

  test('the sections are present in order', () => {
    assert.deepEqual(headings(plain), TEMPLATE_SECTIONS);
  });

  test('the template says the document follows language.docs', () => {
    assertIncludes(plain, '`language.docs`', 'English');
  });

  test("the section order is not arc42's", () => {
    assert.deepEqual(Object.keys(ARC42_COUNTERPART).sort(), [...TEMPLATE_SECTIONS].sort(), 'every section is mapped');
    const mapped = TEMPLATE_SECTIONS.map((name) => ARC42_COUNTERPART[name]!).filter((index) => index !== null);
    assert.ok(mapped.every((index) => index >= 0 && index < ARC42_TOPICS.length));
    const inOrder = longestInOrder(headings(plain).map((name) => ARC42_COUNTERPART[name]!).filter((index) => index !== null));
    assert.ok(inOrder <= MOST_IN_ARC42_ORDER,
      `${inOrder} sections keep arc42's relative order; the pack's own flow needs fewer`);
  });

  test('the order check can fail', () => {
    const twelve = [...Array(12).keys()];
    assert.equal(longestInOrder(twelve), 12);
    assert.equal(longestInOrder([...twelve].reverse()), 1);
    assert.equal(longestInOrder([]), 0);
    // arc42's own order of its twelve topics is what the check exists to catch
    assert.ok(longestInOrder([...ARC42_TOPICS.keys()]) > MOST_IN_ARC42_ORDER);
  });

  test('the headings are in our own words', () => {
    for (const heading of SOURCE_HEADINGS) {
      subtest(heading, () => assertExcludes(text.toLowerCase(), heading.toLowerCase()));
    }
  });

  test('the element example has the form trace check reads', () => {
    const heading = scriptRegex('ELEMENT_HEADING');
    const elements = designElements(fencedBlocks(text, 'markdown').join('\n'));
    assert.ok(elements.length >= 2);
    for (const element of elements) {
      subtest(element.heading, () => {
        assert.match(element.heading, heading);
        assert.ok(hasTraceOrAdded(element.body), 'a Traces: or added: line');
      });
    }
    const bodies = elements.map((element) => element.body.join(' ').toLowerCase());
    assert.ok(bodies.some((body) => body.includes('traces:')));
    assert.ok(bodies.some((body) => body.includes('added:')));
  });

  test('the building blocks section states the rules of the form', () => {
    const body = section('Design elements');
    for (const part of ['### D-<n> <name>', '`Traces:', '`added:', 'not a gap', 'unique']) {
      subtest(part, () => assertIncludes(body, part));
    }
  });

  test('a diagram in the context and the structure sections', () => {
    for (const name of ['System context', 'Structure, runtime and deployment']) {
      subtest(name, () => {
        const body = before(after(text, `\n## ${name}\n`), '\n## ');
        assert.ok(fencedBlocks(body, 'mermaid').length > 0, 'a mermaid block');
      });
    }
  });

  test('the quality section names the four verification methods', () => {
    const body = section('Verification');
    for (const method of METHODS) subtest(method, () => assertIncludes(body, method));
  });

  test('a decision record has four parts', () => {
    const body = before(after(text, '\n## Decisions\n'), '\n## ');
    for (const label of ['Context:', 'Options:', 'Decision:', 'Consequences:']) subtest(label, () => assertIncludes(body, label));
  });

  test('the decision record headings are not taken from MADR', () => {
    // MADR is left out of THIRD_PARTY_NOTICES because its headings are not used.
    for (const heading of ['Considered Options', 'Decision Outcome', 'Decision Drivers', 'Context and Problem Statement']) {
      subtest(heading, () => assertExcludes(text.toLowerCase(), heading.toLowerCase()));
    }
  });

  test('a spec candidate has a title, ids, elements and what the spec holds', () => {
    const body = after(text, '\n## SPEC candidates\n');
    const example = linesOf(body).find((line) => line.startsWith('- S'));
    assert.notEqual(example, undefined);
    assert.match(example!, SPEC_CANDIDATE);
    assertIncludes(body, 'Spec holds:', 'nexus:dev');
  });

  test('the trace fixture design follows the template', () => {
    const fixture = read(join(TRACE_FIXTURE, 'design.md'));
    const fixturePlain = outsideFences(fixture);
    const heading = scriptRegex('ELEMENT_HEADING');
    const elements = designElements(fixturePlain);
    assert.ok(elements.length >= 2);
    for (const element of elements) {
      subtest(element.heading, () => {
        assert.match(element.heading, heading);
        assert.ok(hasTraceOrAdded(element.body));
      });
    }
    const sections = headings(fixturePlain);
    assert.ok(sections.every((name) => TEMPLATE_SECTIONS.includes(name)), sections.join(', '));
    assert.deepEqual(sections, TEMPLATE_SECTIONS.filter((name) => sections.includes(name)), 'same order');
    const candidates = after(fixturePlain, '\n## SPEC candidates\n');
    const entries = linesOf(candidates).filter((line) => line.startsWith('- S'));
    assert.ok(entries.length > 0);
    for (const entry of entries) assert.match(entry, SPEC_CANDIDATE);
    assertIncludes(candidates, 'Spec holds:');
  });

  test('trace check still passes on the fixture folder', () => {
    const result = run([TRACE_FIXTURE]);
    assert.equal(result.code, 0, result.stdout + result.stderr);
  });
});

describe('the settings schema and template', () => {
  type Schema = Record<string, unknown>;
  let schema: Schema;
  let template: Schema;
  const check = (value: unknown): string[] => schemaErrors(value, schema, schema);
  const props = (name: string): Schema => (schema.properties as Record<string, Schema>)[name]!;

  beforeEach(() => {
    schema = JSON.parse(read(SCHEMA)) as Schema;
    template = parseSettings(read(TEMPLATE)) as Schema;
  });

  test('the schema accepts the template', () => {
    assert.deepEqual(check(template), []);
  });

  test('the template ships the defaults', () => {
    assert.equal(template.schema_version, 1);
    assert.equal(template.docs_dir, 'docs/arch');
    assert.equal(template.reference_docx, null);
    assert.deepEqual(template.decisions, {});
  });

  test('tools are exactly the three in the template, and the schema also knows the old uv key', () => {
    assert.deepEqual(Object.keys(props('tools').properties as Schema).sort(), [...TOOLS, LEGACY_TOOL].sort());
    assert.deepEqual(Object.keys(template.tools as Schema).sort(), TOOLS);
    for (const [name, entry] of Object.entries(template.tools as Schema)) {
      subtest(name, () => assert.deepEqual(entry, { path: null, checked: null }));
    }
  });

  test('a tool entry has a path and a checked date', () => {
    const found = { pandoc: { path: '/opt/homebrew/bin/pandoc', checked: '2026-12-14' },
      textutil: { path: null, checked: '2026-12-14' } };
    assert.deepEqual(check({ schema_version: 1, tools: found }), []);
    for (const bad of [{ path: '', checked: null }, { path: null, checked: '14 Dec 2026' },
      { path: null, checked: null, version: '3' }]) {
      subtest(bad, () => assert.ok(check({ schema_version: 1, tools: { pandoc: bad } }).length > 0));
    }
  });

  test('an older file that still lists tools.uv stays valid, and the schema says it is ignored', () => {
    const old = { schema_version: 1, tools: { pandoc: { path: null, checked: null }, [LEGACY_TOOL]: { path: '~/.local/bin/uv', checked: '2026-12-14' } },
      decisions: { 'tools.uv': { source: 'detected', from: 'command -v uv', at: '2026-12-14' } } };
    assert.deepEqual(check(old), []);
    const description = ((props('tools').properties as Schema)[LEGACY_TOOL] as Schema).description as string;
    for (const word of ['No longer used', 'ignored', 'xlsx.mts']) subtest(word, () => assert.ok(description.includes(word), description));
  });

  test('a fourth tool or an unknown key is refused', () => {
    assert.ok(check({ schema_version: 1, tools: { libreoffice: { path: null, checked: null } } }).length > 0);
    assert.ok(check({ schema_version: 1, colour: 'blue' }).length > 0);
    assert.ok(check({ docs_dir: 'docs/arch' }).length > 0);
  });

  test('docs_dir and reference_docx are relative paths', () => {
    assert.deepEqual(check({ schema_version: 1, docs_dir: 'design/arch', reference_docx: 'docs/arch/reference.docx' }), []);
    for (const key of ['docs_dir', 'reference_docx']) {
      for (const bad of ['/abs/path', '../up', '']) {
        subtest(`${key} = ${bad}`, () => assert.ok(check({ schema_version: 1, [key]: bad }).length > 0));
      }
    }
  });

  test('the reviewer has a setting for each host', () => {
    const reviewer = { claude: { install: 'installed', model: 'opus', effort: 'max' }, codex: { install: 'declined' } };
    assert.deepEqual(check({ schema_version: 1, agents: { reviewer } }), []);
    for (const bad of [{ claude: { install: 'yes' } }, { claude: { effort: 'extreme' } }, { gemini: {} },
      { claude: { model: '' } }]) {
      subtest(bad, () => assert.ok(check({ schema_version: 1, agents: { reviewer: bad } }).length > 0));
    }
    assert.ok(check({ schema_version: 1, agents: { builder: {} } }).length > 0);
  });

  test('decisions record source, from and date like dev', () => {
    const ok = { 'tools.pandoc': { source: 'detected', from: 'command -v pandoc', at: '2026-12-14' },
      docs_dir: { source: 'default', at: '2026-12-14' } };
    assert.deepEqual(check({ schema_version: 1, decisions: ok }), []);
    for (const bad of [{ source: 'guess' }, { from: 'x' }, { source: 'user', at: 'today' }, { source: 'user', extra: 1 }]) {
      subtest(bad, () => assert.ok(check({ schema_version: 1, decisions: { docs_dir: bad } }).length > 0));
    }
  });

  test('the template names its schema and how it is written', () => {
    const text = read(TEMPLATE);
    for (const part of ['references/arch-schema.json', '/nexus:arch setup', '$nexus:arch setup', 'diff']) {
      subtest(part, () => assertIncludes(text, part));
    }
  });

  test('every key the skill reads is in the schema', () => {
    for (const key of ['docs_dir', 'tools', 'agents']) {
      subtest(key, () => {
        assert.ok(key in (schema.properties as Schema));
        assertIncludes(read(SKILL), `\`${key}`);
      });
    }
  });
});
