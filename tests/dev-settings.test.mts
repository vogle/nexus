// The dev pack's settings template agrees with its schema.
// Run: node --test tests/dev-settings.test.mts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, test } from 'node:test';
import { join } from 'node:path';

import { linesOf, REPO, subtest } from './helpers/checks.mts';

const REFS = join(REPO, 'skills', 'nexus-dev', 'references');

type Schema = Record<string, any>;

function read(name: string): string {
  return readFileSync(join(REFS, name), 'utf8');
}

function schemaOf(): Schema {
  return JSON.parse(read('dev-schema.json')) as Schema;
}

/** The {key: value} pairs under `<name>:` in the template: the indented `key: value` lines up to the next top-level line. */
function templateBlock(templateText: string, name: string): Record<string, string> {
  const values: Record<string, string> = {};
  let inside = false;
  for (const line of linesOf(templateText)) {
    if (line.startsWith(`${name}:`)) {
      inside = true;
      continue;
    }
    if (inside && line !== '' && !line.startsWith(' ')) break;
    const match = /^ {2}(\w+):\s*(\S+)/.exec(line);
    if (inside && match) values[match[1]!] = match[2]!;
  }
  return values;
}

describe('the git settings', () => {
  let gitSchema: Schema;
  let template: Record<string, string>;

  beforeEach(() => {
    gitSchema = schemaOf().properties.git.properties;
    template = templateBlock(read('dev-template.yaml'), 'git');
  });

  test('every template git value is allowed by the schema', () => {
    for (const [key, value] of Object.entries(template)) {
      subtest(key, () => {
        assert.ok(key in gitSchema, `${key} is not in the schema`);
        const allowed = gitSchema[key].enum as string[] | undefined;
        if (allowed) assert.ok(allowed.includes(value), `${value} is not one of ${allowed.join(', ')}`);
      });
    }
  });

  test('commit and push can run without asking', () => {
    assert.deepEqual(gitSchema.commit.enum, ['ask', 'auto']);
    assert.deepEqual(gitSchema.push.enum, ['ask', 'never', 'auto']);
  });

  test('the template asks by default', () => {
    assert.equal(template.commit, 'ask');
    assert.equal(template.push, 'ask');
  });
});

// SPEC-20261218-plan-auto-approval AC-1.
describe('the approvals settings', () => {
  test('plan is ask or auto', () => {
    const approvals = schemaOf().properties.approvals;
    assert.ok(approvals, 'approvals is not in the schema');
    assert.deepEqual(approvals.properties.plan.enum, ['ask', 'auto']);
  });

  test('approvals takes no other keys', () => {
    const approvals = schemaOf().properties.approvals;
    assert.ok(approvals, 'approvals is not in the schema');
    assert.equal(approvals.additionalProperties, false);
  });

  test('the template asks by default', () => {
    assert.equal(templateBlock(read('dev-template.yaml'), 'approvals').plan, 'ask');
  });

  test('every template approvals key is in the schema', () => {
    const approvals = schemaOf().properties.approvals;
    assert.ok(approvals, 'approvals is not in the schema');
    const allowed = approvals.properties as Schema;
    const template = templateBlock(read('dev-template.yaml'), 'approvals');
    assert.ok(Object.keys(template).length > 0);
    for (const [key, value] of Object.entries(template)) {
      subtest(key, () => {
        assert.ok(key in allowed, `${key} is not in the schema`);
        const values = allowed[key].enum as string[] | undefined;
        if (values) assert.ok(values.includes(value), `${value} is not one of ${values.join(', ')}`);
      });
    }
  });
});

// SPEC-20261213-other-host-review AC-1.
describe('the review settings', () => {
  test('other_host is a boolean that defaults to false', () => {
    const schema = schemaOf();
    const otherHost = schema.properties.review.properties.other_host;
    assert.equal(otherHost.type, 'boolean');
    assert.equal(otherHost.default, false);
    assert.equal(schema.properties.review.additionalProperties, false);
  });

  test('the template ships it off', () => {
    assert.equal(templateBlock(read('dev-template.yaml'), 'review').other_host, 'false');
  });

  test('every template review key is in the schema', () => {
    const allowed = schemaOf().properties.review.properties as Schema;
    const template = templateBlock(read('dev-template.yaml'), 'review');
    assert.ok(Object.keys(template).length > 0);
    for (const [key, value] of Object.entries(template)) {
      subtest(key, () => {
        assert.ok(key in allowed, `${key} is not in the schema`);
        assert.ok(['true', 'false'].includes(value));
      });
    }
  });

  test('the schema keeps its inline style', () => {
    assert.ok(read('dev-schema.json').includes('"enum": ["ask", "auto"]'));
  });
});
