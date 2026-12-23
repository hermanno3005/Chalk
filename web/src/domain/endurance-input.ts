import { cellText, spokenCell, type Field } from './endurance-text';
import type { DistanceUnit, ErgUnit } from './rows';
import { decimalSeparator } from './text';
import type { Key } from './two-stage-number';

export type Outcome = 'refused' | 'typed' | 'complete';

/** One cell of the grid: a value, typed over a digit at a time (SPEC §12). */
export class EnduranceInput {
  private typed: string | null = null;
  private seed: number | null = null;

  constructor(readonly field: Field, readonly unit: ErgUnit, public value: number | null = null) {}

  get text(): string {
    if (this.typed !== null) return this.display(this.typed);
    return this.value === null ? '' : cellText(this.value, this.field, this.unit);
  }
  get isTyping() { return this.typed !== null; }
  get settledValue() { return this.isTyping ? null : this.value; }
  get takesDecimal() {
    return this.field === 'incline' || (this.field === 'intensity' && (this.unit === 'speed' || this.unit === 'split'));
  }

  type(key: Key): Outcome {
    let text = this.typed ?? '';
    if (key === 'delete') {
      if (this.typed !== null) {
        if (!text) return 'refused';
        text = text.slice(0, -1);
      }
    } else if (key === 'decimal') {
      if (!this.takesDecimal || text.includes('.')) return 'refused';
      text = text ? `${text}.` : '0.';
    } else if (text.includes('.')) {
      if (!text.endsWith('.')) return 'refused';
      if (this.field === 'incline' && key !== 0 && key !== 5) return 'refused';
      text += key;
    } else {
      if (text.length >= this.maxDigits) return 'refused';
      text = text === '0' ? String(key) : text + key;
    }
    if (this.typed === null) this.seed = this.value;
    this.typed = text;
    this.value = this.parse(text);
    return this.isComplete(text) ? 'complete' : 'typed';
  }
  /** Leaving a cell with nothing typed in it gives its value back. */
  settle() {
    if (this.typed === '') this.value = this.seed;
    this.typed = null;
    this.seed = null;
  }

  private get isClock() { return this.field === 'duration' || (this.field === 'intensity' && this.unit === 'split'); }
  private get maxDigits(): number {
    switch (this.field) {
      case 'duration': return 6;
      case 'incline': return 2;
      case 'intensity': return this.unit === 'speed' || this.unit === 'level' ? 2 : 4;
      default: return 3;
    }
  }
  private parse(text: string): number | null {
    if (!text) return null;
    if (!this.isClock) return Number(text);
    const [digits, tenth = ''] = text.split('.');
    const seconds = Number(digits.slice(-2)), minutes = Number(digits.slice(-4, -2)), hours = Number(digits.slice(0, -4));
    return hours * 3600 + minutes * 60 + seconds + Number(tenth) / 10;
  }
  private display(text: string): string {
    if (!text) return '';
    if (!this.isClock) return text.replace('.', decimalSeparator());
    const [digits, tenth] = text.split('.');
    const padded = digits.padStart(2, '0');
    const seconds = padded.slice(-2), rest = padded.slice(0, -2) || '0';
    const clock = rest.length > 2 ? `${rest.slice(0, -2)}:${rest.slice(-2)}:${seconds}` : `${rest}:${seconds}`;
    return tenth === undefined ? clock : clock + decimalSeparator() + tenth;
  }
  private isComplete(text: string): boolean {
    if (this.field === 'averageHeartRate' || this.field === 'peakHeartRate') {
      return text.length === 3 || (text.length === 2 && Number(text[0]) >= 4);
    }
    return this.field === 'intensity' && this.unit === 'speed' && text.includes('.') && !text.endsWith('.');
  }
}

export function spokenInput(input: EnduranceInput | undefined, distance: DistanceUnit): string {
  if (!input?.text) return 'Blank';
  if (input.isTyping || input.value === null) return input.text;
  return spokenCell(input.value, input.field, input.unit, distance);
}
