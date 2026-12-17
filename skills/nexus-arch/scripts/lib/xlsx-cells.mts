// Cell values: numbers, dates and durations as text, number formats, cell references. See ../xlsx.mts.

import { FormatError, strip } from './xlsx-common.mts';
// Python's int() and float() take digits grouped with single underscores (1_000), so the file is read the same way.
const DIGITS = '[0-9]+(?:_[0-9]+)*';
const INTEGER = new RegExp(`^[+-]?${DIGITS}$`);
const NUMBER = new RegExp(`^[+-]?(?:${DIGITS}(?:\\.(?:${DIGITS})?)?|\\.${DIGITS})(?:[eE][+-]?${DIGITS})?$`);

/** The text with the decimal digits of any script as ASCII digits, which is how Python's int() and float() read them. */
export function asciiDigits(text: string): string {
  if (/^[\x00-\x7f]*$/.test(text)) return text;
  return text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    let start = code;
    while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
    return String((code - start) % 10);
  });
}

/** Python's repr of a float: the shortest digits that read back the same, 1e+16 and 1e-05 for the extremes. */
export function floatText(value: number): string {
  if (Number.isNaN(value)) return 'nan';
  if (!Number.isFinite(value)) return value < 0 ? '-inf' : 'inf';
  if (value === 0) return Object.is(value, -0) ? '-0.0' : '0.0';
  const [mantissa, exponentText] = value.toExponential().split('e') as [string, string];
  const negative = mantissa.startsWith('-');
  const digits = mantissa.replace('-', '').replace('.', '');
  const exponent = parseInt(exponentText, 10);
  const pointAt = exponent + 1;
  let text: string;
  if (pointAt > 16 || pointAt <= -4) {
    text = `${digits[0]}${digits.length > 1 ? `.${digits.slice(1)}` : ''}e${exponent < 0 ? '-' : '+'}${String(Math.abs(exponent)).padStart(2, '0')}`;
  } else if (pointAt <= 0) {
    text = `0.${'0'.repeat(-pointAt)}${digits}`;
  } else if (digits.length <= pointAt) {
    text = `${digits}${'0'.repeat(pointAt - digits.length)}.0`;
  } else {
    text = `${digits.slice(0, pointAt)}.${digits.slice(pointAt)}`;
  }
  return negative ? `-${text}` : text;
}

/** A number as the file stores it: an integer (any size) when it has no `.` or `e`, else a float. */
type Stored = { kind: 'int'; value: bigint } | { kind: 'float'; value: number };

// Python refuses to turn a string of more than this many digits into an int (sys.int_info.default_max_str_digits).
const MAX_INT_DIGITS = 4300;

/** The value of an integer text that has passed INTEGER; a text of too many digits is refused before it is converted. */
function integerOf(text: string): bigint {
  const digits = text.length - (text.startsWith('+') || text.startsWith('-') ? 1 : 0) - (text.includes('_') ? text.split('_').length - 1 : 0);
  if (digits > MAX_INT_DIGITS) {
    throw new FormatError(`Exceeds the limit (${MAX_INT_DIGITS} digits) for integer string conversion: value has ${digits} digits`);
  }
  return BigInt(text.replaceAll('_', ''));
}

export function castNumber(raw: string): Stored {
  const text = asciiDigits(strip(raw));
  if (/[.eE]/.test(raw)) {
    if (!NUMBER.test(text)) throw new FormatError(`could not convert string to float: '${raw}'`);
    return { kind: 'float', value: Number(text.replaceAll('_', '')) };
  }
  if (!INTEGER.test(text)) throw new FormatError(`invalid literal for int(): '${raw}'`);
  return { kind: 'int', value: integerOf(text) };
}

/** int(text) as Python reads it: any size, white space around it and `_` between digits allowed. */
export function parseInt10(raw: string, what: string): bigint {
  const text = asciiDigits(strip(raw));
  if (!INTEGER.test(text)) throw new FormatError(`${what} is not a whole number: '${raw}'`);
  return integerOf(text);
}

export function storedText(stored: Stored): string {
  return stored.kind === 'int' ? stored.value.toString() : floatText(stored.value);
}

/** Round half to even, as Python's round(). */
function roundEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

const pad = (value: number, width: number): string => String(value).padStart(width, '0');
const MS_PER_DAY = 86_400_000;
const US_PER_DAY = 86_400_000_000n;
// Days from 1970-01-01 to the day zero of each calendar the file can use (1899-12-30, 1904-01-01).
const EPOCH_1900 = -25569;
const EPOCH_1904 = -24107;

function civilFromDays(days: number): { year: number; month: number; day: number } {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function timeText(hours: number, minutes: number, seconds: number, microseconds: number): string {
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}${microseconds ? `.${pad(microseconds, 6)}` : ''}`;
}

function dateText(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** str(timedelta) of a number of microseconds, the way Python prints it. */
function durationText(microseconds: bigint): string {
  let days = microseconds / US_PER_DAY;
  let rest = microseconds % US_PER_DAY;
  if (rest < 0n) {
    days -= 1n;
    rest += US_PER_DAY;
  }
  const micro = Number(rest % 1_000_000n);
  const wholeSeconds = Number(rest / 1_000_000n);
  const seconds = wholeSeconds % 60;
  const minutes = Math.floor(wholeSeconds / 60) % 60;
  const hours = Math.floor(wholeSeconds / 3600);
  const clock = `${hours}:${pad(minutes, 2)}:${pad(seconds, 2)}${micro ? `.${pad(micro, 6)}` : ''}`;
  if (days === 0n) return clock;
  return `${days} day${days === 1n || days === -1n ? '' : 's'}, ${clock}`;
}

/** timedelta(days=value) in microseconds, the rounding Python does for a float. */
function daysToMicroseconds(stored: Stored): bigint | null {
  if (stored.kind === 'int') {
    const total = stored.value * US_PER_DAY;
    return total / US_PER_DAY > 999_999_999n || total / US_PER_DAY < -999_999_999n ? null : total;
  }
  const value = stored.value;
  if (!Number.isFinite(value) || Math.abs(value) >= 1_000_000_000) return null;
  const whole = Math.trunc(value);
  const fraction = value - whole;
  let total = BigInt(whole) * US_PER_DAY;
  if (fraction !== 0) {
    const scaled = Number(US_PER_DAY) * fraction;
    const scaledWhole = Math.trunc(scaled);
    total += BigInt(scaledWhole) + BigInt(roundEven(scaled - scaledWhole));
  }
  return total;
}

/** A number in a cell that is formatted as a duration ([h]:mm:ss), as text; null when it is out of range. */
export function durationFromExcel(stored: Stored): string | null {
  const total = daysToMicroseconds(stored);
  if (total === null) return null;
  let whole = total / 1_000_000n;
  let micro = total % 1_000_000n;
  if (micro < 0n) {
    whole -= 1n;
    micro += 1_000_000n;
  }
  if (micro === 0n) return durationText(total);
  // openpyxl keeps milliseconds: the whole seconds (as the float total_seconds() // 1 gives them, which can round up
  // to the next second for a very large number of days), plus the microseconds rounded to a thousand (half to even).
  const seconds = BigInt(Math.floor(Number(whole) + Number(micro) / 1e6));
  let thousands = Number(micro / 1000n);
  const left = Number(micro % 1000n);
  if (left > 500 || (left === 500 && thousands % 2 === 1)) thousands += 1;
  return durationText(seconds * 1_000_000n + BigInt(thousands * 1000));
}

/** A number in a cell that is formatted as a date or time, as ISO text; null when it is out of range. */
export function dateFromExcel(stored: Stored, epoch1904: boolean): string | null {
  const value = stored.kind === 'int' ? Number(stored.value) : stored.value;
  if (!Number.isFinite(value)) return null;
  let day: number;
  let fraction: number;
  if (stored.kind === 'int') {
    day = value;
    fraction = 0;
  } else {
    fraction = value % 1;
    day = (value - fraction) / 1;
    if (fraction !== 0 && fraction < 0) {
      fraction += 1;
      day -= 1;
    } else if (fraction === 0) {
      fraction = 0;
    }
  }
  const diffMs = roundEven(fraction * 86400 * 1000);
  if (value >= 0 && value < 1 && diffMs < MS_PER_DAY) {
    const seconds = Math.floor(diffMs / 1000);
    return timeText(Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, (diffMs % 1000) * 1000);
  }
  if (value > 0 && value < 60 && !epoch1904) day += 1;
  if (Math.abs(day) > 4_000_000) return null;
  const totalMs = day * MS_PER_DAY + diffMs;
  const days = Math.floor(totalMs / MS_PER_DAY);
  const msOfDay = totalMs - days * MS_PER_DAY;
  const { year, month, day: dayOfMonth } = civilFromDays((epoch1904 ? EPOCH_1904 : EPOCH_1900) + days);
  if (year < 1 || year > 9999) return null;
  const seconds = Math.floor(msOfDay / 1000);
  return `${dateText(year, month, dayOfMonth)}T${timeText(Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, (msOfDay % 1000) * 1000)}`;
}

const ISO_DATE_TIME = /^(?:(\d{4})-(\d{2})-(\d{2}))?T?(?:(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?)?Z?/;
const ISO_DURATION = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d{1,3})?)S)?/;

/** A cell of type `d`: an ISO 8601 date, time, date and time, or duration, as ISO text. */
export function isoCellText(raw: string): string {
  const match = ISO_DATE_TIME.exec(raw);
  if (match && match.slice(1).some((part) => part !== undefined && part !== '')) {
    const [, year, month, day, hour, minute, second, fraction] = match;
    const micro = fraction ? Math.trunc(parseFloat(fraction) * 1_000_000) : 0;
    const hasDate = year !== undefined;
    const hasTime = hour !== undefined;
    const parts = { y: Number(year ?? 0), mo: Number(month ?? 0), d: Number(day ?? 0), h: Number(hour ?? 0), mi: Number(minute ?? 0), s: Number(second ?? 0) };
    if (hasTime && (parts.h > 23 || parts.mi > 59 || parts.s > 59)) throw new FormatError(`bad time in ${raw}`);
    if (hasDate && (parts.y < 1 || parts.mo < 1 || parts.mo > 12 || parts.d < 1 || parts.d > civilFromDaysLength(parts.y, parts.mo))) {
      throw new FormatError(`bad date in ${raw}`);
    }
    if (!hasDate) return timeText(parts.h, parts.mi, parts.s, micro);
    if (!hasTime) return dateText(parts.y, parts.mo, parts.d);
    return `${dateText(parts.y, parts.mo, parts.d)}T${timeText(parts.h, parts.mi, parts.s, micro)}`;
  }
  const duration = ISO_DURATION.exec(raw);
  if (duration && duration.slice(1).some((part) => part !== undefined)) {
    const seconds = Number(duration[1] ?? 0) * 3600 + Number(duration[2] ?? 0) * 60 + Number(duration[3] ?? 0);
    return durationText(BigInt(Math.round(seconds * 1_000_000)));
  }
  throw new FormatError(`Invalid datetime value ${raw}`);
}

function civilFromDaysLength(year: number, month: number): number {
  return daysFromCivil(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1) - daysFromCivil(year, month, 1);
}


// ---------------------------------------------------------------------------------------------------------------------
// Number formats: which cells hold dates
// What is a date: a format with a d, m, h, y or s that is not inside quotes, a locale or colour tag, or escaped.
export const BUILTIN_FORMATS: Readonly<Record<number, string>> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"$"#,##0_);("$"#,##0)', 6: '"$"#,##0_);[Red]("$"#,##0)',
  7: '"$"#,##0.00_);("$"#,##0.00)', 8: '"$"#,##0.00_);[Red]("$"#,##0.00)', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?',
  13: '# ??/??', 14: 'mm-dd-yy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm',
  21: 'h:mm:ss', 22: 'm/d/yy h:mm', 37: '#,##0_);(#,##0)', 38: '#,##0_);[Red](#,##0)', 39: '#,##0.00_);(#,##0.00)',
  40: '#,##0.00_);[Red](#,##0.00)', 41: '_(* #,##0_);_(* \\(#,##0\\);_(* "-"_);_(@_)',
  42: '_("$"* #,##0_);_("$"* \\(#,##0\\);_("$"* "-"_);_(@_)', 43: '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)',
  44: '_("$"* #,##0.00_)_("$"* \\(#,##0.00\\)_("$"* "-"??_)_(@_)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@',
};

const STRIP_FORMAT = /".*?"|\[(?!hh?\]|mm?\]|ss?\])[^\]]*\]/g;

const DURATION_FORMAT = /\[hh?\](:mm(:ss(\.0*)?)?)?|\[mm?\](:ss(\.0*)?)?|\[ss?\](\.0*)?/i;

export function isDateFormat(format: string | undefined): boolean {
  if (format === undefined) return false;
  const first = format.split(';')[0]!.replace(STRIP_FORMAT, '');
  return /(?<![_\\])[dmhysDMHYS]/.test(first);
}

// The built-in formats of the Chinese, Japanese and Korean locales that hold a date or a time. openpyxl knew none of
// them and read the cells as plain numbers; they are read as dates and times here, the way ids 14-22 and 45-47 are.
// Source: the list of implied formats in ECMA-376 (Part 4, 3.8.30 numFmt), which gives each id a code for CHT, CHS, JPN
// and KOR. Every one of the 19 ids is a date or a time in all four locales' tables, except where noted:
//   date in all four: 27 28 29 30 31 36 50 51 54 57 58
//   time in all four: 32 33 (h:mm, h:mm:ss with the locale's hour and minute marks)
//   time in CHT or CHS, a date in JPN and KOR: 34 35 52 53 55 56 (52 and 53 are a date in CHS too)
// A file does not say which locale it was made for, and the reader writes a date and a time the same way (a value
// under 1 is a time of day, any other a date and time, as for ids 18-21), so the ids whose meaning depends on the
// locale come out right either way and none has to be left as a number.
export function isEastAsianDateId(id: number): boolean {
  return (id >= 27 && id <= 36) || (id >= 50 && id <= 58);
}

export function isDurationFormat(format: string | undefined): boolean {
  return format !== undefined && DURATION_FORMAT.test(format.split(';')[0]!);
}

// ---------------------------------------------------------------------------------------------------------------------
// Cell references
function columnNumber(letters: string): number {
  let column = 0;
  for (const letter of letters.toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
  return column;
}

/** A row number: a whole number, or a float that has no fraction (1.0), as openpyxl reads `r`. */
export function parseRowNumber(raw: string): number {
  const text = asciiDigits(strip(raw));
  if (INTEGER.test(text)) return Number(text.replaceAll('_', ''));
  if (NUMBER.test(text) && Number.isInteger(Number(text.replaceAll('_', '')))) return Number(text.replaceAll('_', ''));
  throw new FormatError(`${raw} is not a valid row number`);
}

// Excel's last column, XFD.
export const MAX_SHEET_COLUMN = 16_384;

/** The column of a cell reference: the letters before its first ASCII digit (before its last character when there is
 *  none, as openpyxl splits it); what follows must be a whole number. A column past XFD (up to ZZZ) is returned: what
 *  to do with a cell there is for the caller. */
export function referenceColumn(reference: string): number {
  const found = reference.search(/[0-9]/);
  const digit = found < 0 ? reference.length - 1 : found;
  const letters = reference.slice(0, digit);
  if (!INTEGER.test(asciiDigits(strip(reference.slice(digit)))) || !/^[A-Za-z]{1,3}$/.test(letters)) {
    throw new FormatError(`${reference} is not a valid cell coordinate`);
  }
  return columnNumber(letters);
}
