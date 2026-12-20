// Tests for the conversation-language rule: SPEC-20261220-reply-language, AC-1 (REQ-1, REQ-2, REQ-3). Every pack's
// SKILL.md opens with the rule, every workflow carries it in one line near its top, and the output style puts it first.
// Plain text checks. Run: node --test tests/language-rule.test.mts

import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { read, repoPath } from './helpers/packs.mts';

const SKILLS = repoPath('skills');
const PACKS = ['nexus', 'nexus-dev', 'nexus-arch', 'nexus-qa', 'nexus-idea', 'nexus-ui', 'nexus-task'];

// The one wording every SKILL.md carries (REQ-1) and the one line every workflow carries (REQ-2).
const SKILL_RULE = 'Read `language.conversation` in `.nexus/project.yaml` first and write every reply, report and question to the user in that language '
  + '(otherwise the language the user writes in), using the polite form where the language has one, even while this skill, its workflows and the tool output are in English. '
  + 'Code, commands, paths, identifiers and quoted text stay as written. '
  + 'Documents, commits and comments follow `language.docs`, `language.commits` and `language.comments`.';
const WORKFLOW_RULE = 'Reply to the user in `language.conversation` (SKILL.md, Language).';

/** The text before the first `## ` heading, after the front matter (SKILL.md) or the start of the file. */
function opening(text: string): string {
  const body = text.startsWith('---\n') ? text.slice(text.indexOf('\n---\n', 4) + 5) : text;
  const cut = body.search(/^## /m);
  return cut === -1 ? body : body.slice(0, cut);
}

const workflowFiles = (): string[] => PACKS.flatMap((pack) => {
  const folder = join(SKILLS, pack, 'workflows');
  return readdirSync(folder).filter((name) => name.endsWith('.md')).sort().map((name) => join(folder, name));
});

describe('the language rule in every SKILL.md (REQ-1)', () => {
  for (const pack of PACKS) {
    test(`${pack}: the body opens with the rule, after the H1 and its intro, before any section`, () => {
      const head = opening(read(join(SKILLS, pack, 'SKILL.md')));
      assert.match(head, /^\s*# \S+\n/, 'the body starts with the H1');
      assert.ok(head.includes(`**Language.** ${SKILL_RULE}`), `${pack}/SKILL.md lacks the language rule before its first section`);
    });
  }

  test('the rule is one paragraph on one line, the same sentence in all seven', () => {
    const rules = PACKS.map((pack) => opening(read(join(SKILLS, pack, 'SKILL.md'))).split('\n').filter((line) => line.startsWith('**Language.**')));
    for (const found of rules) assert.deepEqual(found, [`**Language.** ${SKILL_RULE}`]);
  });
});

describe('the language rule in every workflow (REQ-2)', () => {
  const files = workflowFiles();

  test('there are workflow files to check (28 today)', () => {
    assert.ok(files.length >= 28, `found ${files.length}`);
  });

  for (const file of files) {
    test(`${file.slice(SKILLS.length + 1)}: one rule line before the first section`, () => {
      const head = opening(read(file));
      const found = head.split('\n').filter((line) => line === WORKFLOW_RULE);
      assert.equal(found.length, 1, 'the workflow lacks the one-line language rule before its first section');
      assert.ok(head.split('\n').filter((line) => line.trim() !== '').indexOf(WORKFLOW_RULE) <= 6, 'the rule is near the top');
    });
  }
});

describe('the output style puts the language rule first (REQ-3)', () => {
  const style = read(repoPath('skills', 'nexus', 'references', 'output-style.md'));
  const headings = [...style.matchAll(/^## (.+)$/gm)].map((match) => match[1]);

  test('Language is the first section, before Voice', () => {
    assert.equal(headings[0], 'Language');
    assert.equal(headings[1], 'Voice');
  });

  test('it names language.conversation and the reply written right after reading English text', () => {
    const rule = style.slice(style.indexOf('## Language'), style.indexOf('## Voice'));
    assert.match(rule, /`language\.conversation`/);
    assert.match(rule, /\.nexus\/project\.yaml/);
    assert.match(rule, /right after (reading|you read) English/i);
    assert.match(rule, /skill|workflow|command output|tool output/i);
    assert.match(rule, /Code, commands, paths, identifiers and quoted text stay as written/);
  });

  test('the plugin ships the style file itself, not a copy', () => {
    const manifest = JSON.parse(read(repoPath('.claude-plugin', 'plugin.json'))) as { outputStyles?: string };
    assert.equal(manifest.outputStyles, './skills/nexus/references/output-style.md');
  });
});
