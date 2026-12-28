import type { DistanceUnit, ErgUnit, WeightUnit } from './rows';
import { weightText } from './text';

// MARK: an erg's unit

const steps1: Record<ErgUnit, number> = { speed: 0.1, watts: 1, split: 0.1, level: 1 };
export const ergUnits: ErgUnit[] = ['speed', 'watts', 'split', 'level'];
export const step = (unit: ErgUnit) => steps1[unit];
export const steps = (unit: ErgUnit, value: number) => Math.round(value / step(unit));
export const roundedTo = (unit: ErgUnit, value: number) => steps(unit, value) / Math.round(1 / step(unit));
/** A lower split is harder, so everything compared by hardness is flipped for it. */
export const hardnessSign = (unit: ErgUnit) => (unit === 'split' ? -1 : 1);
export const hardness = (unit: ErgUnit, value: number) => steps(unit, value) * hardnessSign(unit);

export const hasIncline = (unit: ErgUnit | null) => unit === 'speed';
export const inclineSteps = (incline: number) => Math.round(incline / 0.5);
export const roundedIncline = (incline: number) => inclineSteps(incline) * 0.5;

export function pickerTitle(unit: ErgUnit, distance: DistanceUnit): string {
  switch (unit) {
    case 'speed': return `Speed (${speedSymbol(distance)})`;
    case 'watts': return 'Watts';
    case 'split': return 'Split (/500 m)';
    case 'level': return 'Level';
  }
}

// MARK: the weight unit

export const weightUnits: WeightUnit[] = ['kg', 'lb'];
const kilograms: Record<WeightUnit, number> = { kg: 1, lb: 0.45359237 };
/** The stepper grid: a pair of the scale's smallest standard plates (SPEC §6.2). */
export const weightGrid = (unit: WeightUnit) => (unit === 'kg' ? 2.5 : 5);
export const writeWeight = (weight: number, unit: WeightUnit) => `${weightText(weight)} ${unit}`;
/** What was on the bar, where nothing at all is bodyweight. */
export const loadText = (weight: number, unit: WeightUnit) => (weight === 0 ? 'bodyweight' : writeWeight(weight, unit));
export const spokenLoad = (weight: number, unit: WeightUnit) => (weight === 0 ? 'bodyweight' : spokenWeight(weight, unit));
export const weightName = (unit: WeightUnit) => (unit === 'kg' ? 'kilograms' : 'pounds');
export function spokenWeight(weight: number, unit: WeightUnit, written = weightText(weight)): string {
  const one = unit === 'kg' ? 'kilogram' : 'pound';
  return `${written} ${one}${weight === 1 ? '' : 's'}`;
}
export function convertWeight(weight: number, from: WeightUnit, to: WeightUnit): number {
  const grid = to === 'kg' ? 2 : 1;
  return Math.round(((weight * kilograms[from]) / kilograms[to]) * grid) / grid;
}

// MARK: the distance unit

export const distanceUnits: DistanceUnit[] = ['km', 'mi'];
const kilometres: Record<DistanceUnit, number> = { km: 1, mi: 1.609344 };
export const speedSymbol = (unit: DistanceUnit) => (unit === 'km' ? 'km/h' : 'mph');
export const paceSymbol = (unit: DistanceUnit) => (unit === 'km' ? '/km' : '/mi');
export const distanceName = (unit: DistanceUnit) => (unit === 'km' ? 'km' : 'miles');
export const spokenDistanceName = (unit: DistanceUnit) => (unit === 'km' ? 'kilometres' : 'miles');
export const spokenSpeedName = (unit: DistanceUnit) => `${spokenDistanceName(unit)} per hour`;
export const spokenPaceDistance = (unit: DistanceUnit) => (unit === 'km' ? 'kilometre' : 'mile');
export const convertSpeed = (speed: number, from: DistanceUnit, to: DistanceUnit) =>
  Math.round(((speed * kilometres[from]) / kilometres[to]) * 10) / 10;
