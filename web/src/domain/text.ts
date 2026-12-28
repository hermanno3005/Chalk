/** Numbers follow the device, words are English: the Swift app's `en_DE` on a German phone. */
let locale: string | undefined = typeof navigator === 'undefined' ? 'en-US' : navigator.language;
let formatters = new Map<string, Intl.NumberFormat>();
let separator: string | null = null;

/** For tests, which pin the locale the numbers are written in. */
export function useLocale(tag: string) {
  locale = tag;
  formatters = new Map();
  separator = null;
}

function formatter(minimum: number, maximum: number, grouping: boolean): Intl.NumberFormat {
  const key = `${minimum}${maximum}${grouping}`;
  let found = formatters.get(key);
  if (!found) {
    // Swift's `formatted` rounds half to even, and so does this.
    const options: Intl.NumberFormatOptions & { roundingMode: string } = {
      minimumFractionDigits: minimum, maximumFractionDigits: maximum, useGrouping: grouping, roundingMode: 'halfEven',
    };
    found = new Intl.NumberFormat(locale, options as Intl.NumberFormatOptions);
    formatters.set(key, found);
  }
  return found;
}

export function decimalSeparator(): string {
  separator ??= new Intl.NumberFormat(locale).formatToParts(1.1).find(p => p.type === 'decimal')?.value ?? '.';
  return separator;
}

/** `60`, never `60.0`; `57.5` stays `57.5`. */
export const weightText = (value: number) => formatter(0, 1, true).format(value);
export const upToOneDecimal = (value: number) => formatter(0, 1, false).format(value);
export const oneDecimal = (value: number) => formatter(1, 1, false).format(value);
export const plainInteger = (value: number) => formatter(0, 0, false).format(value);
export const count = (value: number) => formatter(0, 0, true).format(value);

export const capitalised = (text: string) => text[0].toUpperCase() + text.slice(1);
export const plural = (n: number, one: string, other = `${one}s`) => `${count(n)} ${n === 1 ? one : other}`;
export const entriesText = (n: number) => plural(n, 'entry', 'entries');
export const repsText = (n: number) => plural(n, 'rep');

export function listed(parts: string[]): string | null {
  if (parts.length < 2) return parts[0] ?? null;
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Breaks before `×` and `at` and after `·`, never inside a number and its unit. */
export const keptTogether = (text: string) => text.replaceAll(' ', '\u00a0').replaceAll('/', '/\u2060')
  .replace(/\u00a0(×|at|·)\u00a0/g, '\u00a0$1 ');
