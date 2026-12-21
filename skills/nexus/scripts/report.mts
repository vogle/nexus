#!/usr/bin/env node
// Nexus report: the deterministic parts of `/nexus report` (workflows/report.md), which files a bug report or a
// feature request on vogle/nexus after the user has seen it.
//
//   report.mts redact <file> --project <absolute folder> [--home <absolute folder>] [--user <name>]
//                      [--names <file>]
//   report.mts fingerprint [<file>|-] [--marker]
//   report.mts duplicates <gh json file> --fingerprint <hex>
//   report.mts link <body file> --title-file <file> --kind <bug|feature>
//
// redact       Prints the text of <file> with what must not reach a public issue replaced: the project folder
//              (`<project>`), the home folder (`~`; default: this user's) each in its plain, URL-encoded, JSON-escaped
//              (doubled backslashes) and `/private` or non-`/private` (`/var`, `/tmp`) spelling, the user name of the
//              home folder and the login name (`--user`; default: the login name of this process) where each stands
//              on its own as a word (`<user>`; not a name of fewer than 3 characters or a common word such as `user`
//              or `runner`; a name that is also an English word, such as `mark` or `code`, only in a path or an
//              address: after `/`, `\`, `~`, `@`, `%2F` or `%5C`, or right before `@`), e-mail addresses, the tokens
//              and keys of the dev skill's key-scan, a JWT, an npm token and a GitLab token (`<redacted>`, a private
//              key block whole), the value of an `Authorization` header, a lone `Bearer <value>`, the password of a
//              URL's user info and the value of an assignment such as `password=...` or `"api_key": "..."`
//              (`<redacted>`, the name and the quotes stay; the names are password, passwd, passphrase, secret, token,
//              api_key, access_key, and `pass` or `pwd` as a name part in that letter case, such as `DB_PASS=` or
//              `PWD=`; in an escaped JSON string such as `{\"password\":\"x\"}` the whole value goes) and the names in
//              the private-names file (`<name>`; `--names`, else `.git/info/private-names` of the project when it
//              exists, found with `git rev-parse --git-path`, so a linked worktree works). Nothing else is changed.
//              A one-line count of what was replaced goes to stderr and never shows a value.
// fingerprint  Prints a 16-character hex value for a bug, from the minor line of the Nexus version, the pack, the stage,
//              the script name and the first error line with its quoted text, paths and numbers taken out. The facts
//              are lines `key: value` in the file (or on standard input): version, pack, stage, script, error. Only
//              `error` is needed; the others default to `unknown`. `--marker` prints the hidden marker line instead.
// duplicates   Reads the JSON that `gh issue list` or `gh search issues` wrote (`--json number,url,body`, an array) and
//              prints `#<number> <url>` for each issue whose body holds the exact marker of <hex> and whose URL is
//              `https://github.com/vogle/nexus/issues/<number>`. It never prints a title or a body: the text of a public
//              issue is untrusted, and the caller reads only these lines. JSON it cannot read exits 2.
// link         Prints the https://github.com/vogle/nexus/issues/new link that opens the issue form of <kind> with the
//              draft filled in: the title, and each `### <label>` section of the body in the field with that label
//              (GitHub fills a form field from the query value named by its `id`). When the link would be longer than
//              8000 characters, prints the link with the template and the title only, says so on stderr, and exits 1;
//              the caller then gives the user the body to paste.
//
// The script reads the files it is given, writes nothing, makes no network call and starts no process but `git`
// (to find the private-names file). Exit code: 0 done, 1 `link` too long, 2 bad input (the reason goes to stderr and
// nothing to stdout): no mode, an unknown mode or option, a missing file, a relative folder, no error line, a hex that
// is not 16 lower-case hexadecimal characters, JSON that is not an array. Needs only Node.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export type Result = { code: number; stdout: string; stderr: string };
export type Field = readonly [label: string, id: string];
export type Form = { template: string; fields: readonly Field[] };
export type Kind = 'bug' | 'feature';

const USAGE = [
  'usage: report.mts redact <file> --project <absolute folder> [--home <absolute folder>] [--user <name>] [--names <file>]',
  '       report.mts fingerprint [<file>|-] [--marker]',
  '       report.mts duplicates <gh json file> --fingerprint <hex>',
  '       report.mts link <body file> --title-file <file> --kind <bug|feature>',
].join('\n');

/**
 * The pattern of skills/nexus-dev/scripts/key-scan, written the same (an ERE that JavaScript reads the same way).
 * tests/report.test.mts compares this string with that file, so the two cannot drift apart.
 */
export const KEY_PATTERN = '(^|[^A-Za-z0-9_-])(sk-ant-[A-Za-z0-9_-]{20,}|sk-(proj|svcacct|admin)-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35})|-----BEGIN ([A-Z]+ )*PRIVATE KEY( BLOCK)?-----';

/**
 * The two issue forms of .github/ISSUE_TEMPLATE/ as the drafts use them: the sections in order, each with the `id` of
 * the form field that holds it. The order is the order of a draft body and of the form; tests/report-workflow.test.mts
 * compares this table with the two form files and with references/issue-format.md.
 */
export const FORMS: Record<Kind, Form> = {
  bug: {
    template: 'bug_report.yml',
    fields: [
      ['What happened', 'happened'],
      ['What you expected', 'expected'],
      ['Nexus version', 'version'],
      ['Pack', 'pack'],
      ['Stage', 'stage'],
      ['Failing command and exit code', 'command'],
      ['Error output', 'error'],
      ['Environment', 'environment'],
      ['Additional context', 'context'],
    ],
  },
  feature: {
    template: 'feature_request.yml',
    fields: [
      ['Problem', 'problem'],
      ['Wished behavior', 'wished'],
      ['Pack', 'pack'],
    ],
  },
};

export const ISSUES_NEW = 'https://github.com/vogle/nexus/issues/new';
export const LINK_LIMIT = 8000;
const REDACTED = '<redacted>';
const MARKER_PREFIX = 'nexus-report:fp:';
const NO_RESPONSE = '_No response_';

class UsageError extends Error {}

// ---------------------------------------------------------------------------------------------------------------
// redact

export type Counts = { project: number; home: number; user: number; email: number; key: number; secret: number; name: number };

const PEM_BLOCK = new RegExp(
  '-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----(?:[\\s\\S]*?-----END (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----|(?:(?:\\r?\\n|(?:\\\\r)?\\\\n)[A-Za-z0-9+/=]{32,})*)',
  'g',
);
// The domain is optional so that a run of local-part characters is taken whole even with no `@` after it, and the
// next try starts after the run: a required `@` would scan a long run with no `@` to its end from every position,
// which takes quadratic time. Only a match that holds an `@` is an address (`redact` keeps the others).
export const EMAIL = /[A-Za-z0-9._%+-]+(?:@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})?/g;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The same folder with and without the `/private` that macOS puts in front of `/var` and `/tmp`. */
function privateVariants(base: string): string[] {
  const withPrivate = /^\/private(\/(?:var|tmp)(?:\/.*)?)$/.exec(base);
  if (withPrivate) return [base, withPrivate[1]!];
  if (/^\/(?:var|tmp)(?:\/|$)/.test(base)) return [base, `/private${base}`];
  return [base];
}

/** A path with each part encoded as a URL does (a space is `%20`) and the slashes kept. */
function encodedKeepingSlashes(path: string): string {
  return path.split('/').map((part) => encodeURIComponent(part)).join('/');
}

/** The same encoding with the hexadecimal digits of each `%XX` in lower case. */
function lowerHex(text: string): string {
  return text.replace(/%[0-9A-F]{2}/g, (escape) => escape.toLowerCase());
}

/**
 * A folder as the spellings a text may hold: with / and with \, with the backslashes doubled as JSON writes them, as
 * a URL encodes it (the whole path, or only the marks inside its parts; the hexadecimal digits in either case), with
 * and without `/private` before `/var` and `/tmp`, and its real path when the folder exists.
 */
function folderSpellings(folder: string): string[] {
  const stripped = folder.length > 1 ? folder.replace(/[\\/]+$/, '') : folder;
  if (stripped === '' || stripped === '/' || /^[A-Za-z]:$/.test(stripped)) return [];
  const bases = new Set<string>();
  const roots = new Set([stripped]);
  try {
    roots.add(realpathSync(stripped));
  } catch {
    // a folder that is not on this machine (a log from another one) is replaced as written
  }
  for (const root of roots) for (const variant of privateVariants(root)) bases.add(variant);
  const spellings = new Set<string>();
  for (const base of bases) {
    const forward = base.replaceAll('\\', '/');
    const backward = base.replaceAll('/', '\\');
    for (const plain of [base, forward, backward]) spellings.add(plain);
    spellings.add(backward.replaceAll('\\', '\\\\'));
    for (const encoded of [encodeURIComponent(forward), encodeURIComponent(backward), encodedKeepingSlashes(forward)]) {
      spellings.add(encoded);
      spellings.add(lowerHex(encoded));
    }
  }
  return [...spellings].sort((a, b) => b.length - a.length);
}

/** Replaces each spelling of a folder where it stands as a whole path (not as the start of another folder's name). */
function replaceFolder(text: string, folder: string, replacement: string, count: () => void): string {
  let result = text;
  for (const spelling of folderSpellings(folder)) {
    // an encoded path starts with %2F, which a run of encoded text may put right behind another %XX
    const lead = spelling.startsWith('%') ? '(?:(?<![\\w.~-])|(?<=%[0-9A-Fa-f]{2}))' : '(?<![\\w.~-])';
    const pattern = new RegExp(`${lead}${escapeRegExp(spelling)}(?![\\w-]|\\.\\w)`, 'g');
    result = result.replace(pattern, () => {
      count();
      return replacement;
    });
  }
  return result;
}

/** User names that stand for no one: a home folder named like this gives no user name to hide. */
const COMMON_USER_NAMES = new Set(['user', 'users', 'admin', 'administrator', 'root', 'runner', 'ubuntu', 'home', 'guest', 'shared',
  'public', 'default', 'test', 'tester', 'docker', 'vagrant', 'node', 'ec2-user', 'github', 'build', 'builder', 'ci', 'jenkins', 'azureuser']);

/**
 * User names that are also common English words (lower case): such a name is hidden only where it stands in a path or
 * an address, so the same word in the error text ("exit code 1", "max 3") stays readable.
 */
export const ENGLISH_WORD_NAMES: ReadonlySet<string> = new Set(['art', 'bill', 'buck', 'chase', 'chip', 'chuck', 'cliff', 'dawn',
  'dean', 'don', 'drew', 'earl', 'faith', 'frank', 'gene', 'glen', 'grace', 'grant', 'guy', 'hope', 'hunter', 'iris', 'ivy', 'jack',
  'jade', 'jay', 'joy', 'june', 'lance', 'lily', 'mark', 'mason', 'max', 'may', 'miles', 'nick', 'norm', 'pat', 'penny', 'ray', 'rich',
  'rob', 'robin', 'rocky', 'rose', 'ruby', 'rusty', 'sandy', 'skip', 'sky', 'sterling', 'stone', 'summer', 'sunny', 'wade', 'will',
  'code', 'coder', 'dev', 'data', 'main', 'master', 'work', 'local', 'server', 'alpha', 'beta', 'delta', 'echo', 'zero', 'null', 'void',
  'temp', 'pro', 'mini', 'air', 'app', 'web', 'cloud', 'star', 'sun', 'moon', 'fox', 'wolf', 'bear', 'lion', 'tiger', 'hawk', 'ghost',
  'shadow', 'storm', 'min', 'mac', 'key', 'light', 'dark', 'blue', 'red', 'green', 'black', 'white', 'gold', 'silver', 'java', 'python',
  'rust', 'swift']);

/** A name that can stand for a person: 3 characters or more and not a common word. */
function isPersonName(name: string): boolean {
  return name.length >= 3 && !COMMON_USER_NAMES.has(name.toLowerCase());
}

/** The last part of the home folder when it can stand for a person. */
function userNameOf(home: string): string | null {
  const name = home.split(/[\\/]+/).filter((part) => part !== '').at(-1) ?? '';
  return isPersonName(name) ? name : null;
}

/** The user names to hide: the home folder's last part and the login name, each when it can stand for a person; each name once (ignoring case), the longest first. */
function userNamesOf(home: string, login: string | undefined): string[] {
  const candidates = [userNameOf(home), login !== undefined && isPersonName(login) ? login : null]
    .filter((name): name is string => name !== null);
  const seen = new Set<string>();
  const unique = candidates.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.sort((a, b) => b.length - a.length);
}

/** The placeholders this script writes, which the user-name step must not read as a user name. */
const PLACEHOLDER = /<(?:project|user|name|redacted)>/;

/**
 * Where a user name stands: as a whole word, or, for a name in ENGLISH_WORD_NAMES, only in a path or an address (right
 * after `/`, `\`, `~`, `@`, `%2F` or `%5C`, or as a whole word right before `@`). Never followed by a letter, digit or `_`.
 */
function userNamePattern(name: string): string {
  const word = escapeRegExp(name);
  const end = '(?![\\p{L}\\p{N}_])';
  if (!ENGLISH_WORD_NAMES.has(name.toLowerCase())) return `(?<![\\p{L}\\p{N}_])${word}${end}`;
  return `(?:(?<=[/\\\\~@]|%2F|%5C)${word}|(?<![\\p{L}\\p{N}_])${word}(?=@))${end}`;
}

function replaceUserName(text: string, name: string, count: () => void): string {
  // the `i` flag also takes the hexadecimal digits of %2f and %5c in lower case
  const pattern = new RegExp(`${PLACEHOLDER.source}|${userNamePattern(name)}`, 'giu');
  return text.replace(pattern, (match) => {
    if (match.startsWith('<') && PLACEHOLDER.test(match)) return match;
    count();
    return '<user>';
  });
}

const JWT = /(?<![\w-])eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g;
const NPM_TOKEN = /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{36,}/g;
const GITLAB_TOKEN = /(?<![\w-])glpat-[A-Za-z0-9_-]{20,}/g;
const AUTH_HEADER = /(\bAuthorization\\?["']?\s*[:=]\s*\\?["']?(?:Bearer|Basic|token)[ \t]+)[^\s"'`\\,;<>]+/gi;
const LONE_BEARER = /(\bBearer[ \t]+)(?=[A-Za-z0-9._~+\/=-]*\d)[A-Za-z0-9._~+\/=-]{8,}/gi;
// From `://` on the pattern is optional, so that a run of scheme characters is taken whole even with no `://` after it,
// and the next try starts after the run: a required `://` would scan a run such as `a.b.a.b` to its end from every
// word start in it, which takes quadratic time. Only a match that holds the rest has a password to hide.
export const URL_PASSWORD = /\b([A-Za-z][A-Za-z0-9+.-]*)(?:(:\/\/[^\s\/:@"'`<>]+):[^\s\/@"'`<>]+@)?/g;
// The match starts at the keyword, not at the start of the name: only the value is replaced, so a prefix of any length
// (`my_db_password=`) is kept as it is, and with no open `[\w.-]*` before the keyword the match time stays linear on a long
// run of names without a separator (review N1).
/** The rest of the name after the keyword, an optional closing quote, and the `:` or `=` with the spaces around it. */
const ASSIGNMENT_TAIL = /[\w.-]{0,64}\\?["']?[ \t]*[:=][ \t]*/.source;
/**
 * One piece of the content of an escaped string (`\"...\"`, a JSON string written inside another JSON string): an escape of
 * the inner JSON (two backslashes, then two backslashes, a backslash-quote or one other character), a backslash and one other
 * character, or one character that is no backslash, quote or newline. Each piece has a fixed width and the three start
 * differently, so a text splits into them one way only and the match time stays linear.
 */
const ESCAPED_CONTENT = /(?:\\\\(?:\\\\|\\"|[^\\"\n])|\\[^\\"\n]|[^\\"\n])/.source;
/** An escaped string that is closed by a backslash-quote. */
const ESCAPED_CLOSED = new RegExp(`^\\\\"${ESCAPED_CONTENT}*\\\\"$`);
/**
 * The value of an assignment: an escaped string (`\"...\"`, which runs to the end of the line or the text when it is never
 * closed), a double-quoted or single-quoted string, or a run up to a space, quote, comma, `;` or `&`.
 */
const ESCAPED_VALUE = `\\\\"${ESCAPED_CONTENT}*(?:\\\\"|(?=\\n|$))`;
const PLAIN_VALUE = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[^\s"'`,;&]+/.source;
const ASSIGNMENT_VALUE = `(${ESCAPED_VALUE}|${PLAIN_VALUE})`;
const ASSIGNMENT = new RegExp(
  `((?:password|passwd|secret|token|api[_-]?key|access[_-]?key|passphrase)${ASSIGNMENT_TAIL})${ASSIGNMENT_VALUE}`, 'gi');
// The short names `pass` and `pwd` (`DB_PASS=`, `dbPass=`, `MYSQL_PWD:`) are matched with their letter case, so the
// letters around them tell a name part from a longer word (`bypass`, `passed`, `Compass`, `PASSED`): lower case not after
// a letter, capitalized anywhere (after a lower-case letter it is camelCase, after an upper-case one an acronym such as
// `DBPass`), upper case not after a letter; and none of them before a letter of its own case. Like ASSIGNMENT, the match
// starts at the keyword (review N1).
const SHORT_PASSWORD = new RegExp(
  `((?:(?<![A-Za-z])(?:pass|pwd)(?![a-z])|(?:Pass|Pwd)(?![a-z])|(?<![A-Za-z])(?:PASS|PWD)(?![A-Z]))${ASSIGNMENT_TAIL})${ASSIGNMENT_VALUE}`,
  'g');

/**
 * A value that is a count or an error word, not a secret (review N2): up to 7 digits after a token count name
 * (`max_tokens=4096`, `tokens: 3`, `token_limit: 100`), or a short lowercase word after a name that is only `token` or `tokens`
 * (`Invalid token: expired`). Never after a password, secret, API key, access key or passphrase name, whose value can be digits only.
 */
function isPlainWord(prefix: string, lead: string, value: string): boolean {
  // The whole name: the part before the keyword (`access_` of `access_token`) and the part from it on.
  const name = prefix + lead.replace(/\\?["']?[ \t]*[:=][ \t]*$/, '');
  // A credential name keeps its value hidden whatever the value looks like: a password or PIN can be digits only.
  if (/password|passwd|secret|api[_-]?key|access[_-]?key|passphrase/i.test(name)) return false;
  if (/^(?:max_)?tokens?(?:_(?:limit|count|used))?$/i.test(name) && /^\d{1,7}$/.test(value)) return true;
  return /^tokens?$/i.test(name) && /^[a-z]{1,10}$/.test(value);
}

/**
 * The replacement function for ASSIGNMENT and SHORT_PASSWORD: hides the value and counts it as `secret`, unless it is
 * already hidden (so a name both patterns match is counted once) or a plain word (isPlainWord).
 */
function hideAssignedValue(counts: Counts): (match: string, lead: string, value: string, offset: number, whole: string) => string {
  return (match, lead, value, offset, whole) => {
    const escaped = value.startsWith('\\"');
    const quote = value.startsWith('"') || value.startsWith("'") ? value[0]! : '';
    // An escaped string keeps its opening \" always and its closing \" only when it has one (ESCAPED_CLOSED: a value
    // never closed can still end in the \" of an escaped inner quote).
    const open = escaped ? '\\"' : quote;
    const close = escaped ? (ESCAPED_CLOSED.test(value) ? '\\"' : '') : quote;
    if (value === REDACTED || value === `${open}${REDACTED}${close}`) return match;
    // At most 64 name characters before the keyword, read from the text, so the check sees the whole name; a longer
    // prefix is cut and then never equals an exempt name, so its value is hidden.
    const prefix = /[\w.-]{0,65}$/.exec(whole.slice(Math.max(0, offset - 65), offset))?.[0] ?? '';
    if (isPlainWord(prefix, lead, value)) return match;
    counts.secret += 1;
    return `${lead}${open}${REDACTED}${close}`;
  };
}

/** Replaces the secrets that have a shape of their own or stand in a known place; counts the shapes as `key`, the places as `secret`. */
function redactSecrets(text: string, counts: Counts): string {
  /** Replaces each match of `pattern`, keeping the part the replacement function returns from the first group. */
  const mask = (input: string, pattern: RegExp, kind: 'key' | 'secret', keep: (lead: string) => string): string =>
    input.replace(pattern, (_match, lead: string | undefined) => {
      counts[kind] += 1;
      return keep(lead ?? '');
    });
  let result = mask(text, AUTH_HEADER, 'secret', (lead) => `${lead}${REDACTED}`);
  result = mask(result, JWT, 'key', () => REDACTED);
  result = mask(result, NPM_TOKEN, 'key', () => REDACTED);
  result = mask(result, GITLAB_TOKEN, 'key', () => REDACTED);
  result = mask(result, LONE_BEARER, 'secret', (lead) => `${lead}${REDACTED}`);
  result = result.replace(URL_PASSWORD, (match: string, scheme: string, rest: string | undefined) => {
    if (rest === undefined) return match;
    counts.secret += 1;
    return `${scheme}${rest}:${REDACTED}@`;
  });
  const hide = hideAssignedValue(counts);
  return result.replace(ASSIGNMENT, hide).replace(SHORT_PASSWORD, hide);
}

export function redact(text: string, options: { project: string; home: string; user?: string; names: readonly string[] }): { text: string; counts: Counts } {
  const counts: Counts = { project: 0, home: 0, user: 0, email: 0, key: 0, secret: 0, name: 0 };
  let result = text.replace(PEM_BLOCK, () => {
    counts.key += 1;
    return REDACTED;
  });
  result = result.replace(new RegExp(KEY_PATTERN, 'g'), (_match, lead: string | undefined, key: string | undefined) => {
    counts.key += 1;
    return key !== undefined ? `${lead ?? ''}${REDACTED}` : REDACTED;
  });
  result = redactSecrets(result, counts);
  result = result.replace(EMAIL, (match: string) => {
    if (!match.includes('@')) return match;
    counts.email += 1;
    return REDACTED;
  });
  result = replaceFolder(result, options.project, '<project>', () => { counts.project += 1; });
  result = replaceFolder(result, options.home, '~', () => { counts.home += 1; });
  for (const user of userNamesOf(options.home, options.user)) {
    result = replaceUserName(result, user, () => { counts.user += 1; });
  }
  const names = [...new Set(options.names.filter((name) => name !== ''))].sort((a, b) => b.length - a.length);
  for (const name of names) {
    result = result.replace(new RegExp(escapeRegExp(name), 'giu'), () => {
      counts.name += 1;
      return '<name>';
    });
  }
  return { text: result, counts };
}

function countsLine(counts: Counts): string {
  const parts = ([['project', counts.project], ['home', counts.home], ['user name', counts.user], ['e-mail', counts.email],
    ['key', counts.key], ['secret', counts.secret], ['name', counts.name]] as const)
    .filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n}`);
  return `report: redacted ${parts.length > 0 ? parts.join(', ') : 'nothing'}\n`;
}

/** The names of a private-names file: one per line, blank lines and `#` lines skipped. */
function namesOf(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#'));
}

/** The private-names file of the project's repository, or null when there is none. */
function defaultNamesFile(project: string): string | null {
  const asked = spawnSync('git', ['-C', project, 'rev-parse', '--git-path', 'info/private-names'], { encoding: 'utf8' });
  const candidate = asked.status === 0 && asked.stdout.trim() !== ''
    ? resolve(project, asked.stdout.trim())
    : join(project, '.git', 'info', 'private-names');
  return isFile(candidate) ? candidate : null;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function readFileText(path: string, what: string): string {
  if (!isFile(path)) throw new UsageError(`${what} ${path} is not a readable file`);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path)).replace(/\r\n?/g, '\n');
  } catch {
    throw new UsageError(`${what} ${path} is not valid UTF-8 text`);
  }
}

function isAbsoluteFolder(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\');
}

// ---------------------------------------------------------------------------------------------------------------
// fingerprint

export type Facts = { version: string; pack: string; stage: string; script: string; error: string };

/** The minor line of a version: 1.8.3 and v1.8.0 are both 1.8. */
export function minorLine(version: string): string {
  const match = /^v?(\d+)\.(\d+)/.exec(version.trim());
  return match ? `${match[1]}.${match[2]}` : 'unknown';
}

/** The file name of a script, given as a name, a path or a command line. */
export function scriptName(script: string): string {
  const first = script.trim().split(/\s+/).filter((word) => word !== 'node')[0] ?? '';
  const name = first.split(/[\\/]/).at(-1) ?? '';
  return name === '' ? 'unknown' : name.toLowerCase();
}

const QUOTED = /(?<![\w])(['"`])(?:(?!\1).)*\1(?!\w)/g;
const TOKEN = /[^\s()'"`,;]+/g;
const NUMBER = /\b0x[0-9a-f]+\b|\b\d+(?:[.,:]\d+)*\b/gi;

/** A token that names a file: it holds a slash and starts at a root, has two slashes or ends in an extension. */
function looksLikePath(token: string): boolean {
  if (!/[\\/]/.test(token)) return false;
  if (/^(?:[A-Za-z]:[\\/]|[\\/]|~|\.{1,2}[\\/]|<[a-z-]+>[\\/])/.test(token)) return true;
  if ((token.match(/[\\/]/g) ?? []).length >= 2) return true;
  return /\.\w{1,6}(?::\d+)*$/.test(token);
}

/** An error line with its quoted text, paths and numbers replaced, in lower case with single spaces. */
export function normalizeError(line: string): string {
  return line.trim().replace(/\s+/g, ' ')
    .replace(QUOTED, '<q>')
    .replace(TOKEN, (token) => (looksLikePath(token) ? '<path>' : token))
    .replace(NUMBER, '<n>')
    .toLowerCase();
}

export function fingerprint(facts: Facts): string {
  const parts = [minorLine(facts.version), facts.pack.trim().toLowerCase() || 'unknown', facts.stage.trim().toLowerCase() || 'unknown',
    scriptName(facts.script), normalizeError(facts.error)];
  return createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16);
}

export function marker(value: string): string {
  return `<!-- ${MARKER_PREFIX}${value} -->`;
}

function parseFacts(text: string): Facts {
  const seen = new Map<string, string>();
  for (const line of text.split('\n')) {
    const match = /^(version|pack|stage|script|error):[ \t]*(.*)$/.exec(line);
    if (match && !seen.has(match[1]!)) seen.set(match[1]!, match[2]!.trim());
  }
  const error = seen.get('error') ?? '';
  if (error === '') throw new UsageError('the facts hold no error line (`error: <the first error line>`), so there is nothing to fingerprint');
  const get = (key: string): string => (seen.get(key) ?? '') || 'unknown';
  return { version: get('version'), pack: get('pack'), stage: get('stage'), script: get('script'), error };
}

// ---------------------------------------------------------------------------------------------------------------
// link

/** The sections of a draft body: `### <label>` headings (not inside a code fence) and the text under each. */
export function sectionsOf(body: string): Map<string, string> {
  const sections = new Map<string, string>();
  let label: string | null = null;
  let lines: string[] = [];
  let fenced = false;
  const close = (): void => {
    if (label === null) return;
    if (sections.has(label)) throw new UsageError(`the section "${label}" is in the body twice`);
    sections.set(label, lines.join('\n').replace(/^\n+|\n+$/g, ''));
  };
  for (const line of body.split('\n')) {
    if (!fenced && label === null && line.trim() !== '' && !line.startsWith('### ')) {
      throw new UsageError('the body has text before the first "### <label>" section, which the form has no field for');
    }
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^### (.+?)\s*$/.exec(line);
    if (heading) {
      close();
      label = heading[1]!;
      lines = [];
    } else if (label !== null) {
      lines.push(line);
    }
  }
  close();
  return sections;
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

export function issueLink(kind: Kind, title: string, body: string): { url: string; short: string; tooLong: boolean } {
  const form = FORMS[kind];
  const byLabel = new Map(form.fields.map(([label, id]) => [label, id] as const));
  const query: string[] = [`template=${encode(form.template)}`, `title=${encode(title)}`];
  const short = `${ISSUES_NEW}?${query.join('&')}`;
  for (const [label, value] of sectionsOf(body)) {
    const id = byLabel.get(label);
    if (id === undefined) throw new UsageError(`the section "${label}" is not in the ${kind} form (sections: ${form.fields.map(([name]) => name).join(', ')})`);
    if (value !== '' && value !== NO_RESPONSE) query.push(`${id}=${encode(value)}`);
  }
  const url = `${ISSUES_NEW}?${query.join('&')}`;
  return { url, short, tooLong: url.length > LINK_LIMIT };
}

// ---------------------------------------------------------------------------------------------------------------
// the command line

type Parsed = { positional: string[]; values: Record<string, string>; flags: Set<string> };

function parseArgs(args: string[], valued: readonly string[], flagged: readonly string[]): Parsed {
  const parsed: Parsed = { positional: [], values: {}, flags: new Set() };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === '-' || !arg.startsWith('--')) {
      parsed.positional.push(arg);
    } else if (valued.includes(arg.slice(2))) {
      const value = args[i + 1];
      if (value === undefined) throw new UsageError(`${arg} needs a value`);
      if (arg.slice(2) in parsed.values) throw new UsageError(`${arg} is given twice`);
      parsed.values[arg.slice(2)] = value;
      i += 1;
    } else if (flagged.includes(arg.slice(2))) {
      parsed.flags.add(arg.slice(2));
    } else {
      throw new UsageError(`unknown option ${arg}`);
    }
  }
  return parsed;
}

/** The login name of this process: the system's name when it can be read ('' from it means none), else the first non-empty of USER, LOGNAME, USERNAME, else ''. */
export function loginName(read: () => string = () => userInfo().username, env: NodeJS.ProcessEnv = process.env): string {
  try {
    return read();
  } catch {
    return [env.USER, env.LOGNAME, env.USERNAME].find((name) => name !== undefined && name !== '') ?? '';
  }
}

function redactMode(args: string[]): Result {
  const parsed = parseArgs(args, ['project', 'home', 'user', 'names'], []);
  if (parsed.positional.length !== 1) throw new UsageError('redact takes one file');
  const project = parsed.values.project;
  if (project === undefined) throw new UsageError('redact needs --project <absolute folder>');
  if (!isAbsoluteFolder(project)) throw new UsageError(`--project must be an absolute folder, not ${project}`);
  const home = parsed.values.home ?? homedir();
  if (!isAbsoluteFolder(home)) throw new UsageError(`--home must be an absolute folder, not ${home}`);
  const text = readFileText(parsed.positional[0]!, 'the draft');
  const namesFile = parsed.values.names ?? defaultNamesFile(project);
  const names = namesFile === null ? [] : namesOf(readFileText(namesFile, 'the names file'));
  const redacted = redact(text, { project, home, user: parsed.values.user ?? loginName(), names });
  return { code: 0, stdout: redacted.text, stderr: countsLine(redacted.counts) };
}

function fingerprintMode(args: string[], stdin: () => string): Result {
  const parsed = parseArgs(args, [], ['marker']);
  if (parsed.positional.length > 1) throw new UsageError('fingerprint takes one file, or - for standard input');
  const source = parsed.positional[0];
  const text = source === undefined || source === '-' ? stdin().replace(/\r\n?/g, '\n') : readFileText(source, 'the facts file');
  const value = fingerprint(parseFacts(text));
  return { code: 0, stdout: `${parsed.flags.has('marker') ? marker(value) : value}\n`, stderr: '' };
}

/** The marker line that an issue body must hold, and the form of an issue URL, for `duplicates`. */
const FINGERPRINT_HEX = /^[0-9a-f]{16}$/;
const ISSUE_URL = /^https:\/\/github\.com\/vogle\/nexus\/issues\/([1-9]\d*)$/;

/** `#<number> <url>` of each issue of an `gh` JSON array whose body holds the marker of `hex`; never a title or a body. */
export function duplicateLines(entries: readonly unknown[], hex: string): string[] {
  const wanted = marker(hex);
  const lines: string[] = [];
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const { number, url, body } = entry as Record<string, unknown>;
    if (typeof number !== 'number' || !Number.isSafeInteger(number) || typeof url !== 'string' || typeof body !== 'string') continue;
    if (ISSUE_URL.exec(url)?.[1] !== String(number)) continue;
    if (body.includes(wanted)) lines.push(`#${number} ${url}`);
  }
  return lines;
}

function duplicatesMode(args: string[]): Result {
  const parsed = parseArgs(args, ['fingerprint'], []);
  if (parsed.positional.length !== 1) throw new UsageError('duplicates takes one file, the JSON that `gh issue list` or `gh search issues` wrote');
  const hex = parsed.values.fingerprint;
  if (hex === undefined) throw new UsageError('duplicates needs --fingerprint <hex>');
  if (!FINGERPRINT_HEX.test(hex)) throw new UsageError('--fingerprint must be 16 lower-case hexadecimal characters, as `fingerprint` prints them');
  const path = parsed.positional[0]!;
  if (!isFile(path)) throw new UsageError(`the issue list ${path} is not a readable file`);
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path)));
  } catch {
    // the reason never quotes the file: its text is not the user's and not trusted
    throw new UsageError(`the issue list ${path} is not valid JSON`);
  }
  if (!Array.isArray(data)) throw new UsageError(`the issue list ${path} is not a JSON array of issues`);
  const lines = duplicateLines(data, hex);
  return { code: 0, stdout: lines.map((line) => `${line}\n`).join(''), stderr: '' };
}

function linkMode(args: string[]): Result {
  const parsed = parseArgs(args, ['title-file', 'kind'], []);
  if (parsed.positional.length !== 1) throw new UsageError('link takes one body file');
  const kind = parsed.values.kind;
  if (kind !== 'bug' && kind !== 'feature') throw new UsageError('link needs --kind bug or --kind feature');
  const titleFile = parsed.values['title-file'];
  if (titleFile === undefined) throw new UsageError('link needs --title-file <file>');
  const body = readFileText(parsed.positional[0]!, 'the body');
  const title = readFileText(titleFile, 'the title file').split('\n').map((line) => line.trim()).filter((line) => line !== '').join(' ');
  const link = issueLink(kind, title, body);
  if (!link.tooLong) return { code: 0, stdout: `${link.url}\n`, stderr: '' };
  return {
    code: 1,
    stdout: `${link.short}\n`,
    stderr: `report: link too long (${link.url.length} characters, limit ${LINK_LIMIT}): open the short link and paste the body into the form\n`,
  };
}

/** Runs one command line (without `node` and the script path); never throws for bad input. */
export function run(args: string[], stdin: () => string = () => readFileSync(0, 'utf8')): Result {
  try {
    const [mode, ...rest] = args;
    if (mode === 'redact') return redactMode(rest);
    if (mode === 'fingerprint') return fingerprintMode(rest, stdin);
    if (mode === 'duplicates') return duplicatesMode(rest);
    if (mode === 'link') return linkMode(rest);
    throw new UsageError(mode === undefined ? 'no mode given' : `unknown mode ${mode}`);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    return { code: 2, stdout: '', stderr: `report: ${err.message}\n${USAGE}\n` };
  }
}

// True when this file is the entry point. An argv[1] that is not a real file (a program started as `node runner`)
// means it is not.
function isMain(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

if (isMain()) {
  const result = run(process.argv.slice(2));
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.code;
}
