// Tests for the ui pack's sketch gallery (skills/nexus-ui/scripts/sketch-gallery.mts): the gallery.html it writes, and
// the local server behind --serve: its address, the paths it refuses, the reload event and the idle stop.
// Run: node --test tests/sketch-gallery.test.mts

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after as afterAll, before as beforeAll, describe, test } from 'node:test';

import { DEFAULT_WIDTHS, listEntries, renderGallery, resolveTarget, serveGallery } from '../skills/nexus-ui/scripts/sketch-gallery.mts';
import { importedModules, spawnScript, subtest } from './helpers/checks.mts';
import { ON_WINDOWS, windowsSkip } from './helpers/platform.mts';
import { read, repoPath } from './helpers/packs.mts';

const SCRIPT = repoPath('skills', 'nexus-ui', 'scripts', 'sketch-gallery.mts');
const SAMPLE = repoPath('tests', 'fixtures', 'ui', 'sample');
const SECRET = 'TOP-SECRET-OUTSIDE-THE-FOLDER';

let work = '';
beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'sketch-gallery-'));
});
afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

let counter = 0;
/** A design folder with the three sample sketches, two versions of sketch b, a brief and, next to it, a secret. */
function designFolder(): { root: string; folder: string } {
  counter += 1;
  const root = join(work, String(counter));
  const folder = join(root, 'harbor-books');
  mkdirSync(join(folder, 'history'), { recursive: true });
  for (const name of ['a', 'b', 'c']) writeFileSync(join(folder, `sketch-${name}.html`), read(join(SAMPLE, `sketch-${name}.html`)));
  writeFileSync(join(folder, 'history', 'sketch-b.v1.html'), read(join(SAMPLE, 'sketch-a.html')));
  writeFileSync(join(folder, 'history', 'sketch-b.v2.html'), read(join(SAMPLE, 'sketch-c.html')));
  writeFileSync(join(folder, 'brief.md'), read(join(SAMPLE, 'brief.md')));
  writeFileSync(join(root, 'secret.txt'), SECRET);
  writeFileSync(join(root, 'secret.html'), `<p>${SECRET}</p>`);
  return { root, folder };
}

type Answer = { status: number; headers: Record<string, string | string[] | undefined>; body: string };

/** A request with the target written exactly as given (fetch would tidy `..` away) and an optional Host header. */
function ask(port: number, target: string, options: { method?: string; host?: string } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: target, method: options.method ?? 'GET', headers: { host: options.host ?? `127.0.0.1:${port}` }, agent: false }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

/** Like ask, but a target the client itself will not send counts as refused. */
const askLoose = (port: number, target: string): Promise<Answer> => ask(port, target).catch(() => ({ status: 400, headers: {}, body: '' }));

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The reload events of the stream, collected until `stop` is called. */
function listen(port: number): Promise<{ events: string[]; stop: () => void }> {
  return new Promise((resolve, reject) => {
    const events: string[] = [];
    const req = request({ host: '127.0.0.1', port, path: '/__events', headers: { host: `127.0.0.1:${port}` } }, (res) => {
      assert.equal(res.statusCode, 200);
      assert.match(String(res.headers['content-type']), /^text\/event-stream/);
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => { for (const m of chunk.matchAll(/^event: (\w+)$/gm)) events.push(m[1]!); });
      resolve({ events, stop: () => req.destroy() });
    });
    req.on('error', (error) => { if ((error as NodeJS.ErrnoException).code !== 'ECONNRESET') reject(error); });
    req.end();
  });
}

async function until(check: () => boolean, ms = 3000): Promise<boolean> {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (check()) return true;
    await sleep(20);
  }
  return check();
}

describe('the gallery lists every sketch and every version at the widths given (REQ-6)', () => {
  test('the default widths are 1280 and 375', () => {
    assert.deepEqual(DEFAULT_WIDTHS, [1280, 375]);
  });

  test('every sketch and every version in the folder is listed, the sketches first and the versions in number order', () => {
    const { folder } = designFolder();
    writeFileSync(join(folder, 'history', 'sketch-b.v10.html'), '<p>v10</p>');
    assert.deepEqual(listEntries(folder).map((e) => e.rel), [
      'sketch-a.html', 'sketch-b.html', 'history/sketch-b.v1.html', 'history/sketch-b.v2.html', 'history/sketch-b.v10.html', 'sketch-c.html',
    ]);
  });

  test('names that are not a sketch or a version are left out, and a name with markup in it is never written into the page', () => {
    const { folder } = designFolder();
    // Windows cannot have a file name with < > " : | ? or *, so the names with markup are made on the other systems only
    // (what the page does with such a name is the same code on both).
    const makeable = (name: string): boolean => !ON_WINDOWS || !/[<>:"|?*]/.test(name);
    for (const name of ['gallery.html', 'notes.html', 'sketch-a.html.bak', 'sketch-.html', 'Sketch-a.html', '.sketch-z.html', 'sketch-q"><b>.html', 'sketch-a b.html'].filter(makeable)) {
      writeFileSync(join(folder, name), '<p>x</p>');
    }
    if (makeable('x<y>.html')) writeFileSync(join(folder, 'history', 'x<y>.html'), '<p>x</p>');
    mkdirSync(join(folder, 'sketch-dir.html'));
    const rels = listEntries(folder).map((e) => e.rel);
    assert.deepEqual(rels, ['sketch-a.html', 'sketch-b.html', 'history/sketch-b.v1.html', 'history/sketch-b.v2.html', 'sketch-c.html']);
  });

  test('the page has one frame per file and width, each with its name and width, and every frame is sandboxed', () => {
    const { folder } = designFolder();
    const entries = listEntries(folder);
    const html = renderGallery(entries, [1280, 375], false);
    assert.equal((html.match(/<iframe /g) ?? []).length, entries.length * 2);
    for (const entry of entries) {
      for (const width of [1280, 375]) {
        subtest(`${entry.rel} ${width}`, () => {
          assert.ok(html.includes(`src="${entry.rel}"`));
          assert.match(html, new RegExp(`<figcaption>[^<]*${entry.rel.replace(/[.]/g, '\\.')}[^<]*${width} px`));
          assert.match(html, new RegExp(`<iframe [^>]*width="${width}"[^>]*src="${entry.rel.replace(/[./]/g, '\\$&')}"|<iframe [^>]*src="${entry.rel.replace(/[./]/g, '\\$&')}"[^>]*width="${width}"`));
        });
      }
    }
    assert.equal((html.match(/sandbox=""/g) ?? []).length, entries.length * 2, 'a frame with no sandbox flag runs nothing of its own');
    assert.ok(!/<script/i.test(html), 'a gallery that is not served has no script');
  });

  test('gallery.html is written beside the sketches, the widths are the ones asked for, and nothing else is written or changed', () => {
    const { folder } = designFolder();
    const before = new Map(['sketch-a.html', 'sketch-b.html', 'sketch-c.html', 'brief.md'].map((name) => [name, readFileSync(join(folder, name), 'utf8')]));
    const result = spawnScript(SCRIPT, [folder, '--widths', '1024,414']);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(readdirSync(folder).sort(), ['brief.md', 'gallery.html', 'history', 'sketch-a.html', 'sketch-b.html', 'sketch-c.html']);
    const html = readFileSync(join(folder, 'gallery.html'), 'utf8');
    assert.equal((html.match(/<iframe /g) ?? []).length, 10);
    assert.ok(html.includes('width="1024"') && html.includes('width="414"') && !html.includes('width="1280"'));
    for (const [name, text] of before) assert.equal(readFileSync(join(folder, name), 'utf8'), text, `${name} is not touched`);
    assert.match(result.stdout, /gallery\.html/);
    assert.ok(!/<script/i.test(html));
  });

  test('without --widths the page uses 1280 and 375', () => {
    const { folder } = designFolder();
    assert.equal(spawnScript(SCRIPT, [folder]).code, 0);
    const html = readFileSync(join(folder, 'gallery.html'), 'utf8');
    assert.ok(html.includes('width="1280"') && html.includes('width="375"'));
  });

  test('a folder with no sketch, a missing folder, bad widths and unknown options are refused with exit 2', () => {
    const { root, folder } = designFolder();
    const empty = join(root, 'empty');
    mkdirSync(empty);
    for (const args of [[empty], [join(root, 'nope')], [folder, '--widths', 'wide'], [folder, '--widths', '50'], [folder, '--widths', '1280,'], [folder, '--widths'],
      [folder, '--idle-minutes', '0'], [folder, '--idle-minutes', 'soon'], [folder, '--port', '80'], [], [folder, join(root, 'harbor-books')], [join(folder, 'brief.md')]]) {
      subtest(args, () => {
        const result = spawnScript(SCRIPT, args);
        assert.equal(result.code, 2, result.stdout);
        assert.equal(result.stdout, '');
        assert.notEqual(result.stderr, '');
      });
    }
    assert.equal(readdirSync(empty).length, 0, 'nothing is written when there is nothing to show');
  });
});

describe('the server binds to 127.0.0.1 only and serves the files of the folder (REQ-6, REQ-7)', () => {
  test('the source names no address but 127.0.0.1, listens on port 0 and imports only Node modules', () => {
    const source = read(SCRIPT);
    assert.match(source, /listen\(\s*0\s*,\s*'127\.0\.0\.1'/);
    assert.ok(!/0\.0\.0\.0|'::'|"::"/.test(source.replace(/^\s*\/\/.*$/gm, '')), 'no other address is bound');
    assert.equal((source.match(/\.listen\(/g) ?? []).length, 1, 'one listen call, the one on 127.0.0.1');
    for (const module of importedModules(source)) assert.ok(module.startsWith('node:') || module.startsWith('./'), module);
    for (const module of ['node:http', 'node:fs', 'node:path']) assert.ok(importedModules(source).has(module), module);
    assert.ok(!/node:(?:https|http2|net|tls|dgram|dns|child_process|worker_threads|cluster)\b|\bfetch\(|XMLHttpRequest|WebSocket/.test(source), 'it calls out to nothing and starts no process');
  });

  test('the server listens on 127.0.0.1 on a free port and the address it prints is that one', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280, 375], idleMs: 60000, pollMs: 40 });
    try {
      assert.equal(server.address, '127.0.0.1');
      assert.ok(server.port > 0);
      assert.equal(server.url, `http://127.0.0.1:${server.port}/gallery.html`);
      const page = await ask(server.port, '/gallery.html');
      assert.equal(page.status, 200);
    } finally {
      await server.close();
    }
  });

  test('a sketch is served byte for byte, as HTML, and no script is added to it', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    try {
      for (const rel of ['sketch-a.html', 'sketch-b.html', 'history/sketch-b.v1.html']) {
        const answer = await ask(server.port, `/${rel}`);
        assert.equal(answer.status, 200, rel);
        assert.equal(answer.body, readFileSync(join(folder, rel), 'utf8'), rel);
        assert.match(String(answer.headers['content-type']), /^text\/html/);
        assert.equal(answer.headers['x-content-type-options'], 'nosniff');
        assert.ok(!/<script/i.test(answer.body));
      }
      assert.equal(readFileSync(join(folder, 'sketch-a.html'), 'utf8'), read(join(SAMPLE, 'sketch-a.html')), 'the file on disk is not rewritten either');
    } finally {
      await server.close();
    }
  });

  test('the reload script lives in gallery.html only, on disk and as served', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    try {
      const onDisk = readFileSync(join(folder, 'gallery.html'), 'utf8');
      const served = await ask(server.port, '/gallery.html');
      assert.equal(served.body, onDisk);
      assert.match(onDisk, /new EventSource\('\/__events'\)/);
      assert.match(String(served.headers['content-security-policy']), /default-src 'none'/);
      const sketches = ['sketch-a.html', 'sketch-b.html', 'sketch-c.html', 'history/sketch-b.v1.html', 'history/sketch-b.v2.html'];
      for (const rel of sketches) assert.ok(!/<script|EventSource/i.test(readFileSync(join(folder, rel), 'utf8')), rel);
    } finally {
      await server.close();
    }
  });

  test('the root path shows the gallery, and anything that is not a sketch, a version or the gallery is not found', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    try {
      assert.equal((await ask(server.port, '/')).status, 200);
      assert.equal((await ask(server.port, '/?x=1')).body, (await ask(server.port, '/gallery.html')).body);
      assert.equal((await ask(server.port, '/sketch-a.html?v=2#top')).status, 200, 'a query and a fragment are not part of the path');
      for (const target of ['/brief.md', '/history', '/history/', '/nope.html', '/history/nope.html', '/.hidden.html']) {
        assert.equal((await ask(server.port, target)).status, 404, target);
      }
      for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await ask(server.port, '/sketch-a.html', { method })).status, 405, method);
      assert.equal((await ask(server.port, '/sketch-a.html', { method: 'HEAD' })).status, 200);
    } finally {
      await server.close();
    }
  });
});

describe('the server refuses every path that leaves the folder (REQ-7)', () => {
  const traversals = [
    '/../secret.txt', '/../secret.html', '/..', '/../', '/./../secret.html', '/sketch-a.html/../../secret.html', '/history/../../secret.html',
    '/%2e%2e/secret.html', '/%2E%2E/secret.html', '/%2e%2e%2fsecret.html', '/..%2fsecret.html', '/%2e./secret.html', '/.%2e/secret.html',
    '/%2e%2e%5csecret.html', '/..%5csecret.html', '/..\\secret.html', '/%5c..%5csecret.html',
    '/history/%2e%2e/%2e%2e/secret.html', '/%252e%252e/secret.html', '/..;/secret.html', '/..%00/secret.html',
  ];
  const absolutes = ['//etc/passwd', '/%2fetc%2fpasswd', '/etc/passwd', '//secret.html', '/%2f%2fsecret.html', 'http://127.0.0.1/secret.html', '*', 'secret.html'];
  const nuls = ['/sketch-a.html%00', '/sketch-a.html%00.txt', '/%00', '/sketch-a.html\u0000.txt', '/sketch%00-a.html'];

  test('dot segments, encoded dot segments and backslashes are refused and the secret is never sent', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    try {
      for (const target of traversals) {
        const answer = await askLoose(server.port, target);
        assert.ok(answer.status >= 400 && answer.status < 500, `${target} gave ${answer.status}`);
        assert.ok(!answer.body.includes(SECRET), target);
      }
    } finally {
      await server.close();
    }
  });

  test('an absolute path, a path in absolute form and a path with no leading slash are refused', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    try {
      for (const target of absolutes) {
        const answer = await askLoose(server.port, target);
        assert.ok(answer.status >= 400 && answer.status < 500, `${target} gave ${answer.status}`);
        assert.ok(!answer.body.includes(SECRET) && !answer.body.includes('root:'), target);
      }
    } finally {
      await server.close();
    }
  });

  test('a NUL byte in the path, plain or encoded, is refused', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    try {
      for (const target of nuls) {
        const answer = await askLoose(server.port, target);
        assert.ok(answer.status >= 400 && answer.status < 500, `${JSON.stringify(target)} gave ${answer.status}`);
      }
    } finally {
      await server.close();
    }
  });

  test('a symlink that points out of the folder is refused, one that stays inside is served', async () => {
    const { root, folder } = designFolder();
    try {
      symlinkSync(join(root, 'secret.html'), join(folder, 'sketch-evil.html'));
      symlinkSync(root, join(folder, 'history', 'outside'));
      symlinkSync(join(folder, 'sketch-a.html'), join(folder, 'sketch-alias.html'));
      symlinkSync(join(root, 'secret.html'), join(folder, 'history', 'sketch-b.v3.html'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM') return;
      throw error;
    }
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    try {
      for (const target of ['/sketch-evil.html', '/history/outside/secret.html', '/history/sketch-b.v3.html']) {
        const answer = await ask(server.port, target);
        assert.ok([403, 404].includes(answer.status), `${target} gave ${answer.status}`);
        assert.ok(!answer.body.includes(SECRET), target);
      }
      assert.equal((await ask(server.port, '/sketch-alias.html')).status, 200, 'a link to a file inside the folder is fine');
      const names = listEntries(folder).map((e) => e.rel);
      assert.ok(!names.includes('sketch-evil.html') && !names.includes('history/sketch-b.v3.html'), 'a link out of the folder is not listed either');
    } finally {
      await server.close();
    }
  });

  test('a request for another host name is refused, so a page on another site cannot read the sketches through this port', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    try {
      for (const host of ['evil.example', `evil.example:${server.port}`, '127.0.0.1.evil.example', `localhost.evil.example:${server.port}`, '[::1]', '0.0.0.0']) {
        const answer = await ask(server.port, '/sketch-a.html', { host });
        assert.equal(answer.status, 403, host);
        assert.ok(!answer.body.includes('Harbor'), host);
      }
      for (const host of [`127.0.0.1:${server.port}`, `localhost:${server.port}`]) assert.equal((await ask(server.port, '/sketch-a.html', { host })).status, 200, host);
    } finally {
      await server.close();
    }
  });

  test('the path rules in one place: what resolves, and why the rest does not', () => {
    const { root, folder } = designFolder();
    for (const [target, file] of [['/sketch-a.html', join(folder, 'sketch-a.html')], ['/history/sketch-b.v1.html', join(folder, 'history', 'sketch-b.v1.html')],
      ['/sketch-b.html?x=1#y', join(folder, 'sketch-b.html')]] as const) {
      const hit = resolveTarget(folder, target);
      assert.ok(hit.ok, target);
      assert.equal(hit.file, file);
    }
    for (const target of [...traversals, ...absolutes, ...nuls]) {
      subtest(target, () => {
        const result = resolveTarget(folder, target);
        assert.equal(result.ok, false);
        assert.ok(result.ok === false && result.status >= 400);
      });
    }
    assert.equal(readFileSync(join(root, 'secret.txt'), 'utf8'), SECRET);
  });
});

describe('the server tells the page to reload when a file in the folder changes, and stops by itself (REQ-6)', () => {
  test('a changed sketch sends a reload event, a new sketch adds its frames and sends one too', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280, 375], idleMs: 60000, pollMs: 30 });
    const stream = await listen(server.port);
    try {
      await sleep(120);
      assert.deepEqual(stream.events, [], 'nothing changed yet');
      writeFileSync(join(folder, 'sketch-a.html'), `${read(join(SAMPLE, 'sketch-a.html'))}<!-- edit -->\n`);
      assert.ok(await until(() => stream.events.includes('reload')), 'an edit reloads');
      const first = stream.events.length;
      writeFileSync(join(folder, 'history', 'sketch-a.v1.html'), read(join(SAMPLE, 'sketch-a.html')));
      writeFileSync(join(folder, 'sketch-d.html'), read(join(SAMPLE, 'sketch-b.html')));
      assert.ok(await until(() => stream.events.length > first), 'a new file reloads');
      assert.ok(await until(() => /sketch-d\.html/.test(readFileSync(join(folder, 'gallery.html'), 'utf8'))), 'the gallery lists the new sketch');
      const html = (await ask(server.port, '/gallery.html')).body;
      assert.ok(html.includes('history/sketch-a.v1.html') && html.includes('sketch-d.html'));
      assert.equal((html.match(/<iframe /g) ?? []).length, 7 * 2);
      unlinkAll(folder);
      assert.ok(await until(() => !/sketch-d\.html/.test(readFileSync(join(folder, 'gallery.html'), 'utf8'))), 'a removed file leaves the gallery');
    } finally {
      stream.stop();
      await server.close();
    }
  });

  test('writing gallery.html itself sends no event, so the page does not reload in a loop', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 30 });
    const stream = await listen(server.port);
    try {
      await sleep(100);
      writeFileSync(join(folder, 'gallery.html'), read(join(folder, 'gallery.html')));
      await sleep(300);
      assert.deepEqual(stream.events, []);
    } finally {
      stream.stop();
      await server.close();
    }
  });

  test('the server stops after the idle limit and refuses connections afterwards', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 250, pollMs: 40 });
    assert.equal((await ask(server.port, '/sketch-a.html')).status, 200);
    const started = Date.now();
    assert.equal(await server.stopped, 'idle');
    assert.ok(Date.now() - started >= 150, 'it waits for the limit');
    await assert.rejects(ask(server.port, '/sketch-a.html'), /ECONNREFUSED/);
  });

  test('a request starts the idle time again, and an open event stream does not count as a visit', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 300, pollMs: 40 });
    const stream = await listen(server.port);
    try {
      let alive = true;
      void server.stopped.then(() => { alive = false; });
      for (let n = 0; n < 6; n += 1) {
        await sleep(120);
        assert.ok(alive, `still serving after ${n + 1} visits`);
        await ask(server.port, '/sketch-a.html');
      }
      assert.equal(await server.stopped, 'idle', 'with only the stream open it stops');
    } finally {
      stream.stop();
      await server.close();
    }
  });

  test('when the server stops, by idle or by close(), gallery.html is written again without the reload script', async () => {
    for (const how of ['idle', 'closed'] as const) {
      const { folder } = designFolder();
      const server = await serveGallery(folder, { widths: [1280], idleMs: how === 'idle' ? 200 : 60000, pollMs: 40 });
      assert.match(readFileSync(join(folder, 'gallery.html'), 'utf8'), /EventSource/, 'while it serves the page reloads');
      if (how === 'closed') await server.close();
      assert.equal(await server.stopped, how);
      const html = readFileSync(join(folder, 'gallery.html'), 'utf8');
      assert.ok(!/<script|EventSource/.test(html), how);
      assert.equal((html.match(/<iframe /g) ?? []).length, 5, 'the frames are all still there');
    }
  });

  test('at most 32 event streams are open at once: the next one gets 503, and a closed one frees a place', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    const streams: Array<{ stop: () => void }> = [];
    try {
      for (let n = 0; n < 32; n += 1) streams.push(await listen(server.port));
      assert.equal((await ask(server.port, '/__events')).status, 503);
      assert.equal((await ask(server.port, '/sketch-a.html')).status, 200, 'pages are still served');
      streams.pop()!.stop();
      await sleep(100);
      const again = await listen(server.port);
      streams.push(again);
    } finally {
      for (const stream of streams) stream.stop();
      await server.close();
    }
  });

  test('close() stops the server at once, also with a stream open', async () => {
    const { folder } = designFolder();
    const server = await serveGallery(folder, { widths: [1280], idleMs: 60000, pollMs: 40 });
    const stream = await listen(server.port);
    await server.close();
    assert.equal(await server.stopped, 'closed');
    stream.stop();
    await assert.rejects(ask(server.port, '/'), /ECONNREFUSED/);
  });
});

/** Removes the sketch-d and the history file the test added. */
function unlinkAll(folder: string): void {
  rmSync(join(folder, 'sketch-d.html'));
  rmSync(join(folder, 'history', 'sketch-a.v1.html'));
}

describe('the command line with --serve (REQ-6)', () => {
  type Child = { lines: string[]; exit: Promise<{ code: number | null; signal: NodeJS.Signals | null }>; kill: (signal: NodeJS.Signals) => void };
  function start(args: string[]): Child {
    const child = spawn(process.execPath, [SCRIPT, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const lines: string[] = [];
    let carry = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      carry += chunk;
      const parts = carry.split('\n');
      carry = parts.pop() ?? '';
      lines.push(...parts);
    });
    let errors = '';
    child.stderr.on('data', (chunk: Buffer) => { errors += chunk.toString(); });
    const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
      child.on('close', (code, signal) => {
        if (errors !== '') lines.push(`stderr: ${errors}`);
        resolve({ code, signal });
      });
    });
    return { lines, exit, kill: (signal) => child.kill(signal) };
  }
  const portOf = (lines: string[]): number => Number(/http:\/\/127\.0\.0\.1:(\d+)\/gallery\.html/.exec(lines.join('\n'))![1]);

  test('it prints the address, serves the gallery, and stops by itself after the idle limit with exit 0', { timeout: 20000 }, async () => {
    const { folder } = designFolder();
    const child = start([folder, '--serve', '--idle-minutes', '0.03']);
    assert.ok(await until(() => /http:\/\/127\.0\.0\.1:\d+\/gallery\.html/.test(child.lines.join('\n')), 8000), child.lines.join('\n'));
    const port = portOf(child.lines);
    assert.equal((await ask(port, '/gallery.html')).status, 200);
    assert.match(readFileSync(join(folder, 'gallery.html'), 'utf8'), /EventSource/);
    const result = await child.exit;
    assert.equal(result.code, 0, child.lines.join('\n'));
    assert.match(child.lines.join('\n'), /idle/);
    await assert.rejects(ask(port, '/gallery.html'), /ECONNREFUSED/);
  });

  test('Ctrl-C stops it with exit 0 and frees the port', { timeout: 20000, skip: windowsSkip('posix-feature', 'the test sends SIGINT with child.kill, which on Windows ends the process without running its handler (a Ctrl-C typed in the console still runs it)') }, async () => {
    const { folder } = designFolder();
    const child = start([folder, '--serve']);
    assert.ok(await until(() => /http:\/\/127\.0\.0\.1:\d+\/gallery\.html/.test(child.lines.join('\n')), 8000), child.lines.join('\n'));
    const port = portOf(child.lines);
    child.kill('SIGINT');
    const result = await child.exit;
    assert.equal(result.code, 0, `${result.signal} ${child.lines.join('\n')}`);
    await assert.rejects(ask(port, '/'), /ECONNREFUSED/);
  });

  test('the gallery file a stopped --serve leaves has no reload script, and a plain run writes none either', { timeout: 20000 }, async () => {
    const { folder } = designFolder();
    const child = start([folder, '--serve', '--idle-minutes', '0.02']);
    await child.exit;
    assert.ok(!/<script|EventSource/.test(readFileSync(join(folder, 'gallery.html'), 'utf8')), 'a stopped server leaves a gallery with no script');
    assert.equal(spawnScript(SCRIPT, [folder]).code, 0);
    assert.ok(!/<script|EventSource/.test(readFileSync(join(folder, 'gallery.html'), 'utf8')));
  });
});
