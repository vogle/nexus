// One step of a session's transcript as one line of text (SPEC-20261221-task-watch REQ-3).
//
// A transcript is a JSONL file: one JSON object per line. Only the lines of the assistant carry steps: a text part is a step (its
// first line) and a tool use is a step (`<Tool> <short input>`). Every other kind of line, a line that is not JSON and a part of a
// kind this file does not know is skipped, so a change of the transcript format loses lines and never breaks the stream.
//
// What a transcript holds comes from issues and tools, so the text is not trusted: it is cut to MAX_STEP characters and every
// control character is removed (an escape sequence whole), so a step cannot move the cursor or draw over the lines around it.

/** The most characters of one step on a line, the cut mark included. */
const MAX_STEP = 200;

const MAX_TOOL_NAME = 40;
/** An escape sequence: CSI (`ESC [` or the one character U+009B), OSC (ended by BEL or `ESC \`), or a two-character one. */
const ESCAPE = /(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|\u001b[@-Z\\-_]/g;
/**
 * Everything that draws nothing or changes how the text around it is drawn: the controls (C0 and C1), the format characters
 * (`Cf`: soft hyphen, the Arabic letter mark, zero-width and bidirectional controls, the invisible operators, the byte order mark,
 * the tag characters), the line and paragraph separators and the variation selectors.
 */
const INVISIBLE = /[\p{Cc}\p{Cf}\u2028\u2029\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu;
/** More than three combining marks in a row: the rest of the run (a stack that grows up and down the lines around it). */
const MARK_STACK = /(\p{M}{3})\p{M}+/gu;
const LINE_END = /\r\n|\r|\n|\u2028|\u2029/;
/** Keys of a tool input, in the order they say most about what the tool does. */
const INPUT_KEYS = ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'skill', 'description', 'prompt'];

/** `text` without escape sequences and control characters, whitespace runs as one space, at most `max` characters. */
export function plain(text: string, max = MAX_STEP): string {
  const flat = text.replace(ESCAPE, '').replace(/\t/g, ' ').replace(INVISIBLE, '').replace(MARK_STACK, '$1').replace(/ {2,}/g, ' ').trim();
  const characters = Array.from(flat);
  return characters.length > max ? `${characters.slice(0, max - 1).join('')}…` : flat;
}

/** The first line of `text` that holds something, as a step. */
function firstLine(text: string): string {
  for (const line of text.split(LINE_END)) {
    const step = plain(line);
    if (step !== '') return step;
  }
  return '';
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The short text of a tool input: the value of the first of INPUT_KEYS that holds a string. Nothing for an input without one. */
function inputOf(input: unknown): string {
  if (!isObject(input)) return '';
  for (const key of INPUT_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && firstLine(value) !== '') return firstLine(value);
  }
  return '';
}

function toolStep(part: Record<string, unknown>): string {
  const name = typeof part.name === 'string' ? plain(part.name, MAX_TOOL_NAME) : '';
  if (name === '') return '';
  return plain(`${name} ${inputOf(part.input)}`);
}

/** The steps of one transcript line, in order; none for a line that holds no step. */
export function stepsOf(line: string): string[] {
  let entry: unknown;
  try {
    entry = JSON.parse(line);
  } catch {
    return [];
  }
  if (!isObject(entry) || entry.type !== 'assistant' || entry.isSidechain === true || !isObject(entry.message)) return [];
  const content = entry.message.content;
  const parts: unknown[] = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
  const steps: string[] = [];
  for (const part of parts) {
    if (!isObject(part)) continue;
    const step = part.type === 'text' && typeof part.text === 'string' ? firstLine(part.text) : part.type === 'tool_use' ? toolStep(part) : '';
    if (step !== '') steps.push(step);
  }
  return steps;
}
