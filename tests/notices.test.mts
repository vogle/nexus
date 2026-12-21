// Tests for THIRD_PARTY_NOTICES: the files it lists, their one-line notices, and the copies in each skill folder.
//
// The notices file has one section per source. In a section, `Notice:` gives the text every file under `Adapted text`
// must carry near its top, and the files under `Ideas and structure only` must exist. A `License:` line names a file
// under licenses/, or starts with `none` for a source that came with no licence text. A file that carries a Notice
// must be listed under that source's `Adapted text`, so a list that loses entries fails too.
// Run: node --test tests/notices.test.mts

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';
import { basename, join, relative } from 'node:path';

import { linesOf, REPO, subtest } from './helpers/checks.mts';

const NOTICES = join(REPO, 'THIRD_PARTY_NOTICES');
const SKILL_FOLDERS = ['skills/nexus', 'skills/nexus-dev', 'skills/nexus-arch', 'skills/nexus-qa', 'skills/nexus-idea', 'skills/nexus-ui', 'skills/nexus-task'];
const SEARCHED = ['skills', 'agents'];
const HEAD_LINES = 20;
const ENTRY = /^ {2}- (\S+)$/;
const LICENSE_PATH = /\((licenses\/[^)\s]+)\)/g;
const DESCRIPTION = /^ {8}\S/;
const GROUPS: Record<string, 'adapted' | 'ideas' | 'copied'> = { 'Adapted text': 'adapted', 'Ideas and structure only': 'ideas', 'Copied unchanged': 'copied' };

type Source = { notice: string | null; license: string[]; licenseText: string; adapted: string[]; ideas: string[]; copied: string[] };

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

/** Returns {source name: its notice, license paths, adapted paths and ideas paths}.
 * Throws on a line inside a file list that is neither an entry nor its description, or on an entry outside a list,
 * so a typo cannot drop entries without notice. */
function sections(text: string): Map<string, Source> {
  const result = new Map<string, Source>();
  const lines = linesOf(text);
  let current: Source | null = null;
  let group: 'adapted' | 'ideas' | 'copied' | null = null;
  lines.forEach((line, index) => {
    const number = index + 1;
    const following = index + 1 < lines.length ? lines[index + 1]! : '';
    if (line !== '' && /^-+$/.test(following) && [...following].length === [...line].length) {
      current = result.get(line) ?? { notice: null, license: [], licenseText: '', adapted: [], ideas: [], copied: [] };
      result.set(line, current);
      group = null;
    } else if (current === null || /^-+$/.test(line)) {
      // text before the first source, or the underline of a source name
    } else if (line.startsWith('Notice:')) {
      current.notice = line.slice(line.indexOf(':') + 1).trim();
    } else if (line.startsWith('License:')) {
      current.license = [...line.matchAll(LICENSE_PATH)].map((match) => match[1]!);
      current.licenseText = line.slice(line.indexOf(':') + 1).trim();
    } else if (line.split(' (')[0]!.replace(/:+$/, '') in GROUPS) {
      group = GROUPS[line.split(' (')[0]!.replace(/:+$/, '')]!;
    } else if (line.trim() === '') {
      group = null;
    } else if (group !== null) {
      const match = ENTRY.exec(line);
      if (match) current[group].push(match[1]!);
      else if (!DESCRIPTION.test(line)) throw new Error(`THIRD_PARTY_NOTICES:${number}: not an entry or its description: ${JSON.stringify(line)}`);
    } else if (line.trimStart().startsWith('- ')) {
      throw new Error(`THIRD_PARTY_NOTICES:${number}: entry outside a file list: ${JSON.stringify(line)}`);
    }
  });
  return result;
}

/** The files a listed path stands for: itself, or the files of a folder that a `*` in the file name matches. */
function matching(pattern: string): string[] {
  if (!pattern.includes('*')) return [join(REPO, pattern)];
  const slash = pattern.lastIndexOf('/');
  const folder = join(REPO, pattern.slice(0, slash + 1));
  const name = new RegExp(`^${pattern.slice(slash + 1).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '[^/]*')}$`);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((entry) => name.test(entry)).sort().map((entry) => join(folder, entry));
}

/** The first lines of a file, or null for a file that is not UTF-8 text. */
function head(path: string): string | null {
  try {
    return linesOf(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path))).slice(0, HEAD_LINES).join('\n');
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

function sameBytes(a: string, b: string): boolean {
  return readFileSync(a).equals(readFileSync(b));
}

describe('THIRD_PARTY_NOTICES', () => {
  let found: Map<string, Source>;
  const source = (name: string): Source => found.get(name)!;

  beforeEach(() => {
    found = sections(read(NOTICES));
  });

  test('every source has a notice and files', () => {
    const expected = ['MoAI-ADK', 'Everything Claude Code (ECC)', 'humanizer', 'MoAI-Cowork', 'im-not-ai',
      'textlint presets', 'arc42', 'C4 model', 'gstack office-hours', 'superpowers brainstorming', 'pm-skills',
      'startup-skill', 'claude-skills-founder', 'deep-research (robertnowell)', 'sleuth',
      'Anthropic knowledge-work-plugins', 'Anthropic deep-research skill', 'Anthropic claude-cookbooks', 'ICD 203', 'calamine test files',
      'Anthropic frontend-design', 'Impeccable', 'Hallmark', 'gstack design skills', 'Google DESIGN.md format'];
    assert.deepEqual(new Set(found.keys()), new Set(expected));
    for (const [name, entry] of found) {
      subtest(name, () => {
        assert.ok(entry.notice, 'no Notice: line');
        assert.ok(entry.adapted.length > 0 || entry.ideas.length > 0 || entry.copied.length > 0, 'no files listed');
      });
    }
  });

  test('every listed path exists', () => {
    for (const [name, entry] of found) {
      for (const pattern of [...entry.adapted, ...entry.ideas, ...entry.copied]) {
        subtest(`${name}: ${pattern}`, () => {
          const files = matching(pattern);
          assert.ok(files.length > 0 && files.every(isFile), 'no such file');
        });
      }
    }
  });

  test('every license path exists', () => {
    for (const [name, entry] of found) {
      subtest(name, () => {
        if (entry.licenseText.startsWith('none')) {
          assert.deepEqual(entry.license, [], 'License: none names a file');
          return;
        }
        assert.ok(entry.license.length > 0, 'no License: line naming a licenses/ path');
        for (const pattern of entry.license) assert.ok(isFile(join(REPO, pattern)), `${pattern} does not exist`);
      });
    }
  });

  test('a license path that does not exist is found', () => {
    const broken = read(NOTICES).replace('(licenses/ecc-LICENSE)', '(licenses/no-such-LICENSE)');
    assert.notEqual(broken, read(NOTICES));
    const paths = [...sections(broken).values()].flatMap((entry) => entry.license);
    assert.ok(paths.includes('licenses/no-such-LICENSE'));
    assert.ok(!existsSync(join(REPO, 'licenses/no-such-LICENSE')));
  });

  test('the writing rule files credit their sources', () => {
    const listed: Record<string, string[]> = {
      humanizer: ['skills/nexus/references/writing/en.md'],
      'MoAI-Cowork': ['skills/nexus/references/writing/ko.md'],
      'im-not-ai': ['skills/nexus/references/writing/ko.md'],
    };
    for (const [name, paths] of Object.entries(listed)) {
      for (const path of paths) subtest(`${name}: ${path}`, () => assert.ok(source(name).adapted.includes(path)));
    }
  });

  test('the japanese rule file credits the textlint presets as ideas only', () => {
    const entry = source('textlint presets');
    assert.deepEqual(entry.ideas, ['skills/nexus/references/writing/ja.md']);
    assert.deepEqual(entry.adapted, []);
    assert.deepEqual(entry.license, ['licenses/textlint-LICENSE']);
    const notices = read(NOTICES);
    for (const preset of ['textlint-rule-preset-ai-writing', 'textlint-rule-preset-ja-technical-writing',
      'textlint-rule-preset-ja-spacing']) {
      subtest(preset, () => {
        assert.ok(notices.includes(preset));
        assert.ok(notices.includes(`https://github.com/textlint-ja/${preset}`));
      });
    }
  });

  test('the textlint license text names each preset copyright', () => {
    const text = read(join(REPO, 'licenses', 'textlint-LICENSE'));
    assert.ok(text.includes('Permission is hereby granted, free of charge'));
    for (const year of ['2025', '2016', '2024']) subtest(year, () => assert.ok(text.includes(`Copyright (c) ${year} azu`)));
  });

  test('the design template credits arc42 and the C4 model as ideas only', () => {
    const path = 'skills/nexus-arch/references/design-template.md';
    const licenses: Record<string, string> = { arc42: 'licenses/arc42-LICENSE', 'C4 model': 'licenses/c4-LICENSE' };
    const sources: Record<string, string> = { arc42: 'https://arc42.org', 'C4 model': 'https://c4model.com' };
    const notices = read(NOTICES);
    for (const [name, licensePath] of Object.entries(licenses)) {
      const entry = source(name);
      subtest(name, () => {
        assert.deepEqual(entry.ideas, [path]);
        assert.deepEqual(entry.adapted, []);
        assert.deepEqual(entry.license, [licensePath]);
        assert.ok(entry.notice!.startsWith('none'), 'ideas only: no file carries a notice line');
        assert.ok(notices.includes(sources[name]!));
        assert.ok(!head(join(REPO, path))!.includes(entry.notice!));
      });
    }
  });

  test('the idea pack sources are credited as ideas only', () => {
    const names = ['gstack office-hours', 'superpowers brainstorming', 'pm-skills', 'startup-skill', 'claude-skills-founder',
      'deep-research (robertnowell)', 'sleuth', 'Anthropic knowledge-work-plugins', 'Anthropic deep-research skill',
      'Anthropic claude-cookbooks', 'ICD 203'];
    for (const name of names) {
      const entry = source(name);
      subtest(name, () => {
        assert.deepEqual(entry.adapted, []);
        assert.ok(entry.ideas.length > 0, 'no file listed');
        assert.ok(entry.ideas.every((path) => path.startsWith('skills/nexus-idea/')));
        assert.ok(entry.notice!.startsWith('none'), 'ideas only: no file carries a notice line');
      });
    }
    assert.deepEqual(source('Anthropic deep-research skill').license, []);
    assert.deepEqual(source('ICD 203').license, []);
  });

  test('madr is not listed because the template does not use its headings', () => {
    assert.ok(!found.has('MADR'));
    assert.ok(!existsSync(join(REPO, 'licenses', 'madr-LICENSE')));
    for (const folder of SKILL_FOLDERS) subtest(folder, () => assert.ok(!existsSync(join(REPO, folder, 'licenses', 'madr-LICENSE'))));
  });

  test('the creative commons license files are the official texts', () => {
    const official: Record<string, [string, string, string]> = {
      'arc42-LICENSE': ['Attribution-ShareAlike 4.0 International', 'Section 1 -- Definitions.',
        'https://creativecommons.org/licenses/by-sa/4.0/legalcode.txt'],
      'c4-LICENSE': ['Attribution 4.0 International', 'Section 1 -- Definitions.',
        'https://creativecommons.org/licenses/by/4.0/legalcode.txt'],
    };
    const notices = read(NOTICES);
    for (const [name, [title, clause, url]] of Object.entries(official)) {
      const text = read(join(REPO, 'licenses', name));
      subtest(name, () => {
        assert.ok(text.startsWith(title), 'starts with the license title');
        assert.ok(text.includes(clause));
        assert.ok(text.includes('Creative Commons may be contacted at creativecommons.org.'));
        assert.ok(notices.includes(url), 'the notice records where the text came from');
      });
    }
  });

  test('every file with adapted text carries the notice', () => {
    for (const [name, entry] of found) {
      for (const pattern of entry.adapted) {
        for (const path of matching(pattern)) {
          subtest(`${name}: ${relative(REPO, path)}`, () => {
            const top = head(path);
            assert.notEqual(top, null, 'not a text file');
            assert.ok(top!.includes(entry.notice!), `no "${entry.notice}" in the first ${HEAD_LINES} lines`);
          });
        }
      }
    }
  });

  test('every file carrying a notice is listed', () => {
    const files: Array<{ path: string; top: string }> = [];
    for (const folder of SEARCHED) {
      const names = (readdirSync(join(REPO, folder), { recursive: true }) as string[]).sort();
      for (const name of names) {
        const path = join(REPO, folder, name);
        if (!isFile(path) || basename(path) === 'THIRD_PARTY_NOTICES' || name.split(/[\\/]/).includes('licenses')) continue;
        const top = head(path);
        if (top !== null) files.push({ path, top });
      }
    }
    for (const [name, entry] of found) {
      const listed = new Set(entry.adapted.flatMap(matching));
      for (const { path, top } of files) {
        if (top.includes(entry.notice!)) {
          subtest(`${name}: ${relative(REPO, path)}`, () => assert.ok(listed.has(path), 'carries the Notice but is not under Adapted text'));
        }
      }
    }
  });

  test('the calamine workbooks are listed as copied unchanged, with the corpus folder as their only place', () => {
    const entry = source('calamine test files');
    assert.deepEqual(entry.copied, ['tests/fixtures/arch/xlsx/corpus/*.xlsx']);
    assert.deepEqual(entry.adapted, []);
    assert.deepEqual(entry.ideas, []);
    assert.deepEqual(entry.license, ['licenses/calamine-LICENSE']);
    assert.ok(entry.notice!.startsWith('none'), 'a workbook carries no notice line');
    assert.ok(matching(entry.copied[0]!).length >= 5);
  });

  test('the header of the file describes every kind of list', () => {
    const header = read(NOTICES).split('\n\n\n')[0]!;
    for (const kind of ['Adapted text', 'Ideas and structure only', 'Copied unchanged']) subtest(kind, () => assert.ok(header.replace(/\s+/g, ' ').includes(`"${kind}`), `the header does not say what "${kind}" means`));
  });

  test('the risk checklist credits both sources', () => {
    const path = 'skills/nexus-dev/references/risk-checklist.md';
    for (const name of ['MoAI-ADK', 'Everything Claude Code (ECC)']) subtest(name, () => assert.ok(source(name).adapted.includes(path)));
  });

  test('a malformed list line is an error', () => {
    const broken = read(NOTICES).replace('\n  - skills/nexus-dev/references/core-rules.md\n',
      '\n   - skills/nexus-dev/references/core-rules.md\n');
    assert.notEqual(broken, read(NOTICES));
    assert.throws(() => sections(broken), /not an entry or its description/);
  });

  test('each skill folder carries the notices and licenses', () => {
    const licenses = readdirSync(join(REPO, 'licenses')).filter((name) => isFile(join(REPO, 'licenses', name))).sort();
    assert.ok(licenses.length > 0);
    for (const folder of SKILL_FOLDERS) {
      subtest(folder, () => {
        const copy = join(REPO, folder, 'THIRD_PARTY_NOTICES');
        assert.ok(isFile(copy), 'no copy of THIRD_PARTY_NOTICES');
        assert.ok(sameBytes(copy, NOTICES));
        for (const name of licenses) {
          const licenseCopy = join(REPO, folder, 'licenses', name);
          assert.ok(isFile(licenseCopy), `no licenses/${name}`);
          assert.ok(sameBytes(licenseCopy, join(REPO, 'licenses', name)));
        }
      });
    }
  });

  test('the spec workflow drops the template notice', () => {
    const spec = read(join(REPO, 'skills/nexus-dev/workflows/spec.md'));
    assert.ok(spec.includes('without its `Modified from MoAI-ADK` notice line'));
  });
});
