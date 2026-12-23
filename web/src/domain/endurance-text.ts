import type { DistanceUnit, ErgUnit } from './rows';
import { decimalSeparator, oneDecimal, plainInteger, plural, upToOneDecimal } from './text';
import { paceSymbol, speedSymbol, spokenPaceDistance, spokenSpeedName, step } from './units';

export type Field = 'duration' | 'intensity' | 'incline' | 'averageHeartRate' | 'peakHeartRate';
const fields: Field[] = ['duration', 'intensity', 'incline', 'averageHeartRate', 'peakHeartRate'];
export const columnsFor = (unit: ErgUnit) => (unit === 'speed' ? fields : fields.filter(f => f !== 'incline'));

export function columnTitle(field: Field, unit: ErgUnit, distance: DistanceUnit): string {
  switch (field) {
    case 'duration': return 'Time';
    case 'incline': return '%';
    case 'averageHeartRate': return 'Avg';
    case 'peakHeartRate': return 'Peak';
    case 'intensity': return { speed: speedSymbol(distance), watts: 'W', split: '/500 m', level: 'Level' }[unit];
  }
}
export function fieldName(field: Field, unit: ErgUnit): string {
  switch (field) {
    case 'duration': return 'Duration';
    case 'incline': return 'Incline';
    case 'averageHeartRate': return 'Average heart rate';
    case 'peakHeartRate': return 'Peak heart rate';
    case 'intensity': return { speed: 'Speed', watts: 'Power', split: 'Split', level: 'Level' }[unit];
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

export function clock(seconds: number): string {
  const hours = Math.floor(seconds / 3600), minutes = Math.floor((seconds % 3600) / 60), rest = seconds % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}
function split(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  const tenth = tenths % 10;
  return clock(Math.floor(tenths / 10)) + (tenth ? decimalSeparator() + tenth : '');
}
export function intensityNumber(value: number, unit: ErgUnit): string {
  switch (unit) {
    case 'speed': return oneDecimal(value);
    case 'split': return split(value);
    default: return plainInteger(Math.round(value));
  }
}
export function intensityText(value: number, unit: ErgUnit, distance: DistanceUnit, withPace = true): string {
  const number = intensityNumber(value, unit);
  switch (unit) {
    case 'speed': {
      const speed = `${number} ${speedSymbol(distance)}`;
      return withPace && value > 0 ? `${speed} (${paceText(value, distance)})` : speed;
    }
    case 'watts': return `${number} W`;
    case 'split': return `${number} /500 m`;
    case 'level': return `Level ${number}`;
  }
}
export const goalIntensityText = (value: number, unit: ErgUnit, distance: DistanceUnit) =>
  unit === 'level' ? `L${intensityNumber(value, unit)}` : intensityText(value, unit, distance, false);
export const paceText = (speed: number, distance: DistanceUnit) =>
  `${clock(Math.round(3600 / speed))} ${paceSymbol(distance)}`;
export const inclineText = upToOneDecimal;

export function cellText(value: number, field: Field, unit: ErgUnit): string {
  switch (field) {
    case 'duration': return clock(Math.round(value));
    case 'intensity': return intensityNumber(value, unit);
    case 'incline': return inclineText(value);
    default: return plainInteger(Math.round(value));
  }
}
/** A distance in steps of the unit, as a goal's gap is written. */
export function stepsText(count: number, unit: ErgUnit, distance: DistanceUnit): string {
  const amount = count * step(unit);
  switch (unit) {
    case 'speed': return `${oneDecimal(amount)} ${speedSymbol(distance)}`;
    case 'watts': return `${plainInteger(count)} W`;
    case 'split': return `${upToOneDecimal(amount)} s`;
    case 'level': return plural(count, 'level');
  }
}

// MARK: said aloud

export function spokenDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600), minutes = Math.floor((seconds % 3600) / 60), rest = seconds % 60;
  const parts = [
    hours > 0 && plural(hours, 'hour'), minutes > 0 && plural(minutes, 'minute'), rest > 0 && plural(rest, 'second'),
  ].filter(Boolean);
  return parts.length ? parts.join(' ') : plural(seconds, 'second');
}
export const spokenHeartRate = (bpm: number) => `${bpm} beats per minute`;
export const spokenIncline = (incline: number) => `${inclineText(incline)} percent incline`;
const spokenSeconds = (seconds: number) => `${upToOneDecimal(seconds)} second${seconds === 1 ? '' : 's'}`;

export function spokenIntensity(value: number, unit: ErgUnit, distance: DistanceUnit): string {
  switch (unit) {
    case 'speed': return `${intensityNumber(value, unit)} ${spokenSpeedName(distance)}`;
    case 'watts': return plural(Math.round(value), 'watt');
    case 'level': return `level ${intensityNumber(value, unit)}`;
    case 'split': {
      const tenths = Math.round(value * 10);
      const minutes = Math.floor(tenths / 600);
      const seconds = spokenSeconds((tenths % 600) / 10);
      return `${minutes > 0 ? `${plural(minutes, 'minute')} ${seconds}` : seconds} per 500 metres`;
    }
  }
}
export function spokenSteps(count: number, unit: ErgUnit, distance: DistanceUnit): string {
  const amount = count * step(unit);
  switch (unit) {
    case 'speed': return `${oneDecimal(amount)} ${spokenSpeedName(distance)}`;
    case 'watts': return plural(count, 'watt');
    case 'split': return spokenSeconds(amount);
    case 'level': return plural(count, 'level');
  }
}
export function spokenCell(value: number, field: Field, unit: ErgUnit, distance: DistanceUnit): string {
  switch (field) {
    case 'duration': return spokenDuration(Math.round(value));
    case 'intensity': return spokenIntensity(value, unit, distance);
    case 'incline': return `${inclineText(value)} percent`;
    default: return spokenHeartRate(Math.round(value));
  }
}
export const spokenPace = (speed: number, distance: DistanceUnit) =>
  `${spokenDuration(Math.round(3600 / speed))} per ${spokenPaceDistance(distance)}`;
