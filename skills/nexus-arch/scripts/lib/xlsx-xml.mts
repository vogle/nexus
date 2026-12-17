// XML: a small tokenizer (elements, attributes, text), enough for the parts of a workbook. See ../xlsx.mts.

import { FormatError, strip } from './xlsx-common.mts';
export type Attribute = readonly [name: string, value: string];

/**
 * The units of work the readers have done (tokens, attributes, checks), for the tests that judge linear time by
 * counting instead of by the clock. Nothing reads it in the script.
 */
export const workCounter = { steps: 0 };

interface XmlHandler {
  /** `name` is the local name, `qualified` the name as written (with its prefix); `attributes` keep their qualified names. */
  start?(name: string, attributes: readonly Attribute[], qualified: string): void;
  end?(name: string): void;
  text?(text: string): void;
}

const XML_BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/;

function isXmlChar(code: number): boolean {
  return code === 9 || code === 10 || code === 13 || (code >= 0x20 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd) || (code >= 0x10000 && code <= 0x10ffff);
}

// A Map, not an object: `&constructor;` must be an undefined entity, not the source of Object's constructor.
const ENTITIES: ReadonlyMap<string, string> = new Map([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', "'"]]);

function decodeEntities(raw: string): string {
  return raw.replace(/&([^;&<\s]*)(;?)/g, (_whole, body: string, semicolon: string) => {
    if (semicolon === '') throw new FormatError('an & in the XML is not a reference');
    const named = ENTITIES.get(body);
    if (named !== undefined) return named;
    const number = /^#x([0-9a-fA-F]+)$/.exec(body) ?? /^#([0-9]+)$/.exec(body);
    if (number === null) throw new FormatError(`the XML uses an entity it does not define: &${body};`);
    const code = parseInt(number[1]!, body.startsWith('#x') ? 16 : 10);
    if (!Number.isFinite(code) || !isXmlChar(code)) throw new FormatError(`the XML holds a character reference to a character XML does not allow: &${body};`);
    return String.fromCodePoint(code);
  });
}

function decodeText(raw: string): string {
  const text = raw.includes('\r') ? raw.replace(/\r\n?/g, '\n') : raw;
  if (XML_BAD_CHARS.test(text)) throw new FormatError('the XML holds a character it does not allow');
  return text.includes('&') ? decodeEntities(text) : text;
}

function decodeAttribute(raw: string): string {
  const value = raw.replace(/\r\n|[\r\n\t]/g, ' ');
  if (XML_BAD_CHARS.test(value)) throw new FormatError('the XML holds a character it does not allow');
  return value.includes('&') ? decodeEntities(value) : value;
}

const localName = (qualified: string): string => qualified.slice(qualified.indexOf(':') + 1);

function isXmlSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13;
}

/** Walk the XML text, calling the handler for each element and text. A document that is not well formed throws. */
export function parseXml(xml: string, handler: XmlHandler): void {
  const length = xml.length;
  const open: string[] = [];
  let at = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  let sawRoot = false;
  function fail(what: string): never {
    throw new FormatError(`the XML is not well formed: ${what}`);
  }
  const text = (raw: string): void => {
    if (open.length === 0) {
      if (strip(raw) !== '') fail('text outside the root element');
      return;
    }
    workCounter.steps++;
    if (handler.text) handler.text(decodeText(raw));
  };
  while (at < length) {
    const lt = xml.indexOf('<', at);
    if (lt === -1) {
      text(xml.slice(at));
      break;
    }
    if (lt > at) text(xml.slice(at, lt));
    at = lt;
    const next = xml.charCodeAt(at + 1);
    if (next === 33) {
      if (xml.startsWith('<!--', at)) {
        const close = xml.indexOf('-->', at + 4);
        if (close === -1) fail('a comment is not closed');
        const comment = xml.slice(at + 4, close);
        if (comment.includes('--') || comment.endsWith('-')) fail('a comment holds --');
        at = close + 3;
      } else if (xml.startsWith('<![CDATA[', at)) {
        const close = xml.indexOf(']]>', at + 9);
        if (close === -1) fail('a CDATA section is not closed');
        if (open.length === 0) fail('CDATA outside the root element');
        const data = xml.slice(at + 9, close).replace(/\r\n?/g, '\n');
        if (XML_BAD_CHARS.test(data)) fail('a character XML does not allow');
        if (handler.text) handler.text(data);
        at = close + 3;
      } else if (xml.startsWith('<!DOCTYPE', at)) {
        let depth = 0;
        let close = -1;
        for (let k = at + 9; k < length; k++) {
          const c = xml[k];
          if (c === '[') depth++;
          else if (c === ']') depth--;
          else if (c === '>' && depth <= 0) {
            close = k;
            break;
          }
        }
        if (close === -1) fail('the DOCTYPE is not closed');
        if (xml.slice(at, close).includes('<!ENTITY')) fail('entity declarations are not read');
        at = close + 1;
      } else {
        fail('markup that is not a comment, CDATA or DOCTYPE');
      }
      continue;
    }
    if (next === 63) {
      const close = xml.indexOf('?>', at + 2);
      if (close === -1) fail('a processing instruction is not closed');
      at = close + 2;
      continue;
    }
    if (next === 47) {
      const close = xml.indexOf('>', at + 2);
      if (close === -1) fail('an end tag is not closed');
      const name = strip(xml.slice(at + 2, close));
      const expected = open.pop();
      if (expected !== name) fail(`</${name}> closes ${expected === undefined ? 'nothing' : `<${expected}>`}`);
      workCounter.steps++;
      if (handler.end) handler.end(localName(name));
      at = close + 1;
      continue;
    }
    // A start tag: the name, then attributes up to `>` or `/>`.
    if (open.length === 0 && sawRoot) fail('content after the root element');
    let cursor = at + 1;
    while (cursor < length && !isXmlSpace(xml.charCodeAt(cursor)) && xml[cursor] !== '/' && xml[cursor] !== '>') cursor++;
    const name = xml.slice(at + 1, cursor);
    if (name === '') fail('a < that starts no element');
    const attributes: Attribute[] = [];
    let selfClosing = false;
    let seen: Set<string> | null = null;
    for (;;) {
      const spaceStart = cursor;
      while (cursor < length && isXmlSpace(xml.charCodeAt(cursor))) cursor++;
      if (cursor >= length) fail(`<${name}> is not closed`);
      const c = xml[cursor];
      if (c === '>') {
        cursor++;
        break;
      }
      if (c === '/') {
        if (xml[cursor + 1] !== '>') fail(`<${name}> ends in a / that is not />`);
        selfClosing = true;
        cursor += 2;
        break;
      }
      if (cursor === spaceStart) fail(`attributes of <${name}> are not separated by space`);
      const nameStart = cursor;
      while (cursor < length && !isXmlSpace(xml.charCodeAt(cursor)) && xml[cursor] !== '=' && xml[cursor] !== '>' && xml[cursor] !== '/') cursor++;
      const attributeName = xml.slice(nameStart, cursor);
      while (cursor < length && isXmlSpace(xml.charCodeAt(cursor))) cursor++;
      if (attributeName === '' || xml[cursor] !== '=') fail(`an attribute of <${name}> has no value`);
      cursor++;
      while (cursor < length && isXmlSpace(xml.charCodeAt(cursor))) cursor++;
      const quote = xml[cursor];
      if (quote !== '"' && quote !== "'") fail(`the value of ${attributeName} is not quoted`);
      const close = xml.indexOf(quote!, cursor + 1);
      if (close === -1) fail(`the value of ${attributeName} is not closed`);
      const raw = xml.slice(cursor + 1, close);
      if (raw.includes('<')) fail(`the value of ${attributeName} holds a <`);
      workCounter.steps += seen !== null ? 1 : attributes.length + 1;
      if (seen !== null ? seen.has(attributeName) : attributes.some(([existing]) => existing === attributeName)) fail(`${attributeName} is given twice in <${name}>`);
      attributes.push([attributeName, decodeAttribute(raw)]);
      // a long list is checked through a set, so that the checks stay linear
      if (seen !== null) seen.add(attributeName);
      else if (attributes.length >= 8) seen = new Set(attributes.map(([key]) => key));
      cursor = close + 1;
    }
    sawRoot = true;
    workCounter.steps++;
    if (handler.start) handler.start(localName(name), attributes, name);
    if (selfClosing) {
      if (handler.end) handler.end(localName(name));
    } else {
      open.push(name);
    }
    at = cursor;
  }
  if (open.length > 0) fail(`<${open[open.length - 1]}> is not closed`);
  if (!sawRoot) fail('no element found');
}

/** An XML part as text: UTF-8 (with or without a BOM), UTF-16, or any encoding its declaration names that the platform knows (windows-1252, ISO-8859-1, EUC-KR, ...). */
export function decodeXml(bytes: Buffer): string {
  const decode = (label: string, data: Uint8Array): string => {
    try {
      return new TextDecoder(label, { fatal: true }).decode(data);
    } catch {
      throw new FormatError(`the XML is not valid ${label}`);
    }
  };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode('utf-16le', bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode('utf-16be', bytes);
  const declared = /^\s*<\?xml[^>]*?encoding\s*=\s*["']([^"']+)["']/.exec(bytes.subarray(0, 200).toString('latin1'));
  const label = declared ? declared[1]!.toLowerCase() : 'utf-8';
  if (label === 'utf-8' || label === 'utf8' || label === 'us-ascii' || label === 'ascii') return decode('utf-8', bytes);
  if (label === 'iso-8859-1' || label === 'latin1' || label === 'latin-1') return bytes.toString('latin1');
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(label, { fatal: true });
  } catch {
    throw new FormatError(`the XML declares the encoding ${label}, which is not read`);
  }
  try {
    return decoder.decode(bytes);
  } catch {
    throw new FormatError(`the XML is not valid ${label}`);
  }
}
