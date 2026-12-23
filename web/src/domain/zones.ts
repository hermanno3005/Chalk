import { spokenHeartRate } from './endurance-text';

/** The four lower bounds of Z2 to Z5, typed by hand and never computed (ADR-0005). */
export type Zones = readonly [number, number, number, number];
export const heartRateRange = { low: 40, high: 230 };
export const inHeartRateRange = (bpm: number) => bpm >= heartRateRange.low && bpm <= heartRateRange.high;

export function zonesFrom(bounds: unknown): Zones | null {
  if (!Array.isArray(bounds) || bounds.length !== 4) return null;
  if (!bounds.every(b => Number.isInteger(b) && inHeartRateRange(b))) return null;
  return bounds.every((b, i) => i === 0 || bounds[i - 1] < b) ? (bounds as unknown as Zones) : null;
}
export const allZones = [1, 2, 3, 4, 5];
export function zoneOf(zones: Zones, bpm: number): number {
  let zone = 1;
  for (const bound of zones) if (bpm >= bound) zone++;
  return zone;
}

export function zoneRange(zones: Zones, zone: number): string {
  if (zone <= 1) return `below ${zones[0]} bpm`;
  if (zone >= 5) return `${zones[3]}+ bpm`;
  return `${zones[zone - 2]}–${zones[zone - 1] - 1} bpm`;
}
export function spokenZoneRange(zones: Zones, zone: number): string {
  if (zone <= 1) return `below ${spokenHeartRate(zones[0])}`;
  if (zone >= 5) return `${spokenHeartRate(zones[3])} and up`;
  return `${zones[zone - 2]} to ${spokenHeartRate(zones[zone - 1] - 1)}`;
}
