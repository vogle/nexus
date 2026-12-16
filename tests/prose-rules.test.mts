// Tests for the real writing rules, patterns.json and fixtures of each language (SPEC-20261214-writing-rules,
// AC-1 to AC-3, AC-6 and AC-7), checked in-process with the real patterns.
// Run: node --test tests/prose-rules.test.mts

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { check, loadPatterns, render, type Finding, type Lang } from '../skills/nexus/scripts/prose-check.mts';
import { langPatterns, read, REPO } from './helpers/core.mts';

const RULES_DIR = join(REPO, 'skills/nexus/references/writing');
const FIXTURES = join(REPO, 'tests/fixtures/prose');
const SPEC = join(REPO, 'docs/specs/SPEC-20261214-writing-rules.md');
const KO_NOTICES = [
  '<!-- Modified from MoAI-Cowork (Apache-2.0); see THIRD_PARTY_NOTICES. -->',
  '<!-- Modified from im-not-ai (MIT); see THIRD_PARTY_NOTICES. -->',
];
const EN_NOTICES = ['<!-- Modified from humanizer (MIT); see THIRD_PARTY_NOTICES. -->'];
const CLASSES = ['hard', 'count', 'judgment'];

// The text under each `## <name>` heading of a rules file.
function ruleSections(path: string): Record<string, string> {
  const found: Record<string, string[]> = {};
  let name: string | null = null;
  for (const line of read(path).split('\n')) {
    if (line.startsWith('## ')) {
      name = line.slice(3).trim();
      found[name] = [];
    } else if (name !== null) {
      (found[name] as string[]).push(line);
    }
  }
  return Object.fromEntries(Object.entries(found).map(([key, lines]) => [key, lines.join('\n')]));
}

interface Real {
  code: number;
  stdout: string;
  findings: Finding[];
  ids: string[];
  hardIds: string[];
}

// A check of real text with the real patterns of one language, in-process.
function realCheck(lang: Lang, text: string, path = '-'): Real {
  const patterns = loadPatterns(lang);
  const { findings, failed } = check([{ path, text }], patterns, lang);
  const stdout = render(lang, false, findings, failed);
  return {
    code: failed ? 1 : 0,
    stdout,
    findings,
    ids: findings.map((f) => f.id),
    hardIds: findings.filter((f) => f.class === 'hard').map((f) => f.id),
  };
}

function languageRules(lang: Lang, emojiLine: string): void {
  const rules = join(RULES_DIR, `${lang}.md`);

  test('every pattern id is in the rules file under its class', () => {
    const patterns = langPatterns(lang);
    assert.ok(patterns.length > 0, `patterns.json has no ${lang} pattern`);
    const sections = ruleSections(rules);
    for (const entry of patterns) {
      assert.ok((sections[entry.class] ?? '').includes(`\`${entry.id}\``), entry.id);
    }
  });

  test('every class has a pattern and a section, and there is an Exceptions section', () => {
    const sections = ruleSections(rules);
    for (const cls of CLASSES) {
      assert.ok(cls in sections, cls);
      assert.ok(langPatterns(lang).some((entry) => entry.class === cls), cls);
    }
    assert.ok('Exceptions' in sections);
    assert.notEqual((sections.Exceptions as string).trim(), '');
  });

  test('the AI fixture exits 1 and lists every hard and every exceeded count id', () => {
    // The expected ids come from patterns.json, so a new pattern needs a line in the fixture.
    const path = join(FIXTURES, `${lang}-ai.md`);
    const result = realCheck(lang, read(path), path);
    assert.equal(result.code, 1);
    for (const entry of langPatterns(lang)) {
      if (entry.class === 'hard') assert.ok(result.ids.includes(entry.id), entry.id);
      else if (entry.class === 'count') {
        assert.ok(result.ids.filter((id) => id === entry.id).length > (entry.threshold as number), entry.id);
      }
    }
  });

  test('the natural fixture exits 0', () => {
    const path = join(FIXTURES, `${lang}-natural.md`);
    const result = realCheck(lang, read(path), path);
    assert.equal(result.code, 0, result.stdout);
  });

  test('each hard example exits 1 with its id', () => {
    for (const entry of langPatterns(lang).filter((p) => p.class === 'hard')) {
      const result = realCheck(lang, `${entry.example}\n`);
      assert.equal(result.code, 1, `${entry.id}: ${result.stdout}`);
      assert.ok(result.ids.includes(entry.id), entry.id);
    }
  });

  test('each count pattern passes at its threshold and fails one past it', () => {
    for (const entry of langPatterns(lang).filter((p) => p.class === 'count')) {
      const threshold = entry.threshold as number;
      const at = realCheck(lang, `${entry.example}\n`.repeat(threshold));
      assert.equal(at.code, 0, `${entry.id}: ${at.stdout}`);
      const past = realCheck(lang, `${entry.example}\n`.repeat(threshold + 1));
      assert.equal(past.code, 1, entry.id);
      assert.ok(past.ids.includes(entry.id), entry.id);
    }
  });

  test('judgment patterns never change the exit code', () => {
    for (const entry of langPatterns(lang).filter((p) => p.class === 'judgment')) {
      const result = realCheck(lang, `${entry.example}\n`.repeat(12));
      assert.equal(result.code, 0, `${entry.id}: ${result.stdout}`);
      assert.ok(result.ids.includes(entry.id), entry.id);
    }
  });

  test('emoji are not flagged', () => {
    // Nexus uses icons on purpose, so no pattern may match an emoji.
    const result = realCheck(lang, emojiLine);
    assert.deepEqual([result.code, result.stdout], [0, '']);
  });
}

function assertCredited(file: string, notices: string[]): void {
  const head = read(join(RULES_DIR, file)).split('\n').slice(0, 20);
  for (const notice of notices) assert.ok(head.includes(notice), notice);
}

describe('Korean rules', () => {
  languageRules('ko', '✅ 테스트가 통과했다. 🚀 배포를 마쳤다. ⚠️ 경고가 하나 남았다.\n');

  test('the rules file credits both sources near the top', () => {
    assertCredited('ko.md', KO_NOTICES);
  });

  test('the rules file names the polite register', () => {
    assert.ok(read(join(RULES_DIR, 'ko.md')).includes('해요체'));
  });

  test('the SPEC passes the Korean check (AC-7)', () => {
    const result = realCheck('ko', read(SPEC), SPEC);
    assert.equal(result.code, 0, result.stdout);
  });

  test('known false positives exit 0', () => {
    const cases: Record<string, string> = {
      contrast: '그건 문제가 아니라는 점이 중요하다.\n',
      'two through': '이를 통해 원인을 찾았고, 로그를 통해 범위를 좁혔다.\n',
      'plain geosida': '내일이면 배포가 끝날 것이다.\n',
      pronoun: '그는 어제 리뷰를 남겼고 그녀는 오늘 승인했다.\n',
    };
    for (const [name, text] of Object.entries(cases)) assert.equal(realCheck('ko', text).code, 0, name);
  });

  test('normal Korean beside each hard pattern exits 0', () => {
    const cases: Record<string, string> = {
      'plain passive': '값이 승인된다. 파일이 만들어진다. 문이 열린다.\n결과가 보인다. 책이 쓰인다. 기록이 잊힌다.\n',
      'chat words in normal use': '좋은 질문을 모아 두었다.\n궁금한 점이 있으면 이슈로 남겨 주세요. 이 설정이 도움이 되었다.\n',
      locative: '파일이 서버에 있어서 지우지 못했다. 집에 있어서는 안 된다고 했다.\n',
    };
    for (const [name, text] of Object.entries(cases)) assert.equal(realCheck('ko', text).code, 0, name);
  });

  test('ordinary sentences the first hard patterns flagged exit 0', () => {
    const cases: Record<string, string> = {
      'isseo after a process noun': '리뷰 과정에 있어서 아직 병합하지 않았다.\n',
      'isseo-neun an': '두 값이 같은 경우에 있어서는 안 된다.\n',
      'isseo because of a place': '서버가 장애 지점에 있어서 재시작했다.\n',
      'isseo after a point-like noun': '표시한 지점에 있어서 값이 같다고 보았다.\n',
      'isseo-do mot': '이 문서가 폴더에 있어서도 못 찾는다.\n',
      'isseo after a side noun': '차량 측면에 있어서 문이 열리지 않았다.\n',
      'closing in the middle of a sentence': '캐시가 도움이 되었으면 지연이 줄었어야 한다.\n',
      'closing hope with more': '이 설정이 도움이 되었으면 좋겠지만 아직 모른다.\n',
      'closing hope as a reason': '문서가 도움이 되었기를 바라는 마음으로 예시를 늘렸다.\n',
      'passive with a space': '작업이 완료되어 진행 상황을 공유했다. 이미지를 보여 주지 않았다.\n',
      'an ordinary use of 되어 and 보여': '서버가 재시작되어 지금은 정상이다. 그래프가 점점 올라가는 것으로 보여 걱정했다.\n',
      'single-quoted pattern': "표현 '이 점에 있어서'는 번역투다.\n",
      'praise words as a clause': '질문이 좋은 질문입니다만 범위를 벗어난다.\n',
      'isseo after each point of a graph': '각 점에 있어서 값을 기록했다. 저 점에 있어서 선이 꺾인다.\n',
    };
    for (const [name, text] of Object.entries(cases)) {
      const result = realCheck('ko', text);
      assert.deepEqual([result.code, result.hardIds], [0, []], `${name}: ${result.stdout}`);
    }
  });

  test('the abstract calque and the closing are still found', () => {
    // Both directions for the narrowed patterns: the calque after a determiner, the closing at a sentence end.
    const cases: Record<string, string[]> = {
      'ko-eseo-isseo-abstract': [
        '이 점에 있어서 차이가 크다.\n',
        '그 분야에 있어서 우리는 뒤처져 있다.\n',
        '이 측면에 있어서 두 방식은 같다.\n',
        '다른 관점에 있어서 결과가 다르다.\n',
      ],
      'ko-chatbot-closing': [
        '이 답변이 도움이 되셨길 바랍니다.\n',
        '이 글이 도움이 되었기를 바랍니다.\n',
        '도움이 되었으면 좋겠습니다.\n',
        '이 설명이 도움이 되셨으면 합니다!\n',
      ],
    };
    for (const [id, texts] of Object.entries(cases)) {
      for (const text of texts) {
        const result = realCheck('ko', text);
        assert.equal(result.code, 1, `${id} ${text}: ${result.stdout}`);
        assert.ok(result.ids.includes(id), `${id} ${text}`);
      }
    }
  });

  test('the judgment hint still reports every isseo', () => {
    const result = realCheck('ko', '리뷰 과정에 있어서 아직 병합하지 않았다. 이 점에 있어서 차이가 크다.\n');
    assert.equal(result.ids.filter((id) => id === 'ko-eseo-isseo').length, 2);
  });
});

describe('English rules', () => {
  languageRules('en', '✅ The tests passed. 🚀 The release is out. ⚠️ One warning is left.\n');

  test('the rules file credits humanizer near the top', () => {
    assertCredited('en.md', EN_NOTICES);
  });

  test('known false positives exit 0', () => {
    // AC-3: `delve` in backticks, a code block, a sentence that quotes a pattern, plain `let me know`.
    const cases: Record<string, string> = {
      backticks: 'Run `delve` to attach the debugger to the process.\n',
      'code block': 'Use this call:\n\n```\ndelve into the data; I hope this helps\n```\n',
      'quoted pattern': 'The phrase "delve into" is overused, and "Great question!" is chat residue.\n',
      'let me know': 'Let me know if the build fails on your machine.\n',
      'path and url': 'See docs/delve/pivotal.md and https://example.com/tapestry for the notes.\n',
    };
    for (const [name, text] of Object.entries(cases)) assert.equal(realCheck('en', text).code, 0, name);
  });

  test('normal English beside each hard pattern exits 0', () => {
    const cases: Record<string, string> = {
      'question and praise': 'That is a great question for the design review. Good question, thanks.\n',
      hope: 'I hope to ship this on Friday. We hope the new cache helps with latency.\n',
      certainly: 'The cache will certainly grow. Certainly, the lock is held.\n',
      'ai and cutoff': 'As an AI researcher I read the paper. The cutoff for the freeze is Monday.\n',
      'underscore as a character': 'Replace the underscores with dashes and keep one underscore as a prefix.\n',
      'hope inside a sentence': 'We hope this helps the cache warm up faster.\n',
      'hope that clause': 'I hope that helps us ship on Friday, but the load test decides.\n',
      'my last training session': 'As of my last training session, the team had no on-call rota.\n',
      'knowledge cutoff of a person': 'He said his knowledge was fine and the training was short.\n',
    };
    for (const [name, text] of Object.entries(cases)) assert.equal(realCheck('en', text).code, 0, name);
  });

  test('the hard chat residue is found at a sentence start', () => {
    for (const text of [
      'Great question! The cache survives a restart.\n',
      'The cache survives a restart. Certainly! It is on disk.\n',
      'As of my last training update, the API was stable.\n',
      'As of my last training, the API was stable.\n',
      'I hope this helps.\n',
      'Hope that helps!\n',
      'I hope this helps you.\n',
      'The cache survives a restart. I hope this helps. Bye.\n',
      'I hope this helps\nand more text.\n',
    ]) {
      const result = realCheck('en', text);
      assert.equal(result.code, 1, `${text}: ${result.stdout}`);
    }
  });

  test('a contrast that is not empty is still counted only past the threshold', () => {
    // `not only X but also Y` is ordinary English and is not matched; the staged `not just X, but Y` is.
    assert.equal(realCheck('en', 'The queue is not only faster but also simpler. It is not only safe but cheap.\n').code, 0);
    const result = realCheck('en', 'It is not just a cache, but a contract.\nIt is not merely a fix, it is a rewrite.\n');
    assert.equal(result.code, 1, result.stdout);
    assert.deepEqual(result.ids, ['en-not-just', 'en-not-just']);
  });
});

describe('Japanese rules', () => {
  languageRules('ja', '✅ テストが通りました。🚀 リリースしました。⚠️ 警告が1件残っています。\n');
  const PRESETS = [
    '@textlint-ja/textlint-rule-preset-ai-writing',
    'textlint-rule-preset-ja-technical-writing',
    'textlint-rule-preset-ja-spacing',
  ];

  test('the rules file names the three textlint presets and says Nexus does not install them (AC-6)', () => {
    const text = read(join(RULES_DIR, 'ja.md'));
    for (const name of PRESETS) assert.ok(text.includes(`\`${name}\``), name);
    for (const needle of ['MIT', 'npx textlint', 'Nexus does not install them']) assert.ok(text.includes(needle), needle);
  });

  test('the rules file gives the register and spacing defaults', () => {
    const text = read(join(RULES_DIR, 'ja.md'));
    for (const phrase of ['です・ます', 'JTF', 'full-width']) assert.ok(text.includes(phrase), phrase);
  });

  test('known false positives exit 0', () => {
    const cases: Record<string, string> = {
      'quoted pattern': '「この回答がお役に立てれば」や「パラダイムシフト」という言い回しは避けます。\n',
      backticks: '`この回答がお役に立てれば` という文字列をテストに使います。\n',
      'code block': '例です。\n\n```\nこの回答がお役に立てれば幸いです。\n```\n',
      'one hype word': 'この変更はパラダイムシフトを起こしません。\n',
      'two koto-ga-dekiru': '値を変更することができます。履歴を確認することができます。\n',
      'plain business closing': 'ご確認のほど、よろしくお願いします。お役に立てれば幸いです。\n',
    };
    for (const [name, text] of Object.entries(cases)) assert.equal(realCheck('ja', text).code, 0, name);
  });

  test('normal Japanese beside the hard pattern exits 0', () => {
    const cases: Record<string, string> = {
      'answer word': 'この回答は正しいです。この返信にある手順で直ります。\n',
      'closing without the answer': '少しでもお役に立てれば幸いです。参考になれば嬉しいです。\n',
      'answer word with a reason': 'この回答が参考になればと思い、手順を追記しました。\n',
      'answer word and a wish for the reply': 'この返信がお役に立てればと考えて、ログを添付します。\n',
      'answer word with a condition': 'この回答が参考になれば、次のレビューで同じ質問は減ります。\n',
    };
    for (const [name, text] of Object.entries(cases)) assert.equal(realCheck('ja', text).code, 0, name);
  });

  test('the chat closing is found and fails', () => {
    for (const text of [
      'この回答がお役に立てれば幸いです。\n',
      'この回答が少しでも参考になれば幸いです。\n',
      'この返信が参考になれば嬉しいです。\n',
      'この回答がお役に立てましたら幸いでございます。\n',
    ]) {
      const result = realCheck('ja', text);
      assert.equal(result.code, 1, `${text}: ${result.stdout}`);
      // The same words can also match the judgment `ja-closing-plain`; only the hard id decides.
      assert.ok(result.ids.includes('ja-chatbot-closing'), text);
    }
  });

  test('phrases without a source are never flagged', () => {
    // The task keeps 「いかがでしたか」, 「することが重要です」 and an overuse of 「において」 out of the list.
    for (const phrase of ['いかがでしたか。', '設定を確認することが重要です。', '本番環境においては、ログにおいて確認します。']) {
      const result = realCheck('ja', `${phrase.repeat(12)}\n`);
      assert.deepEqual([result.code, result.stdout], [0, ''], phrase);
    }
  });
});
