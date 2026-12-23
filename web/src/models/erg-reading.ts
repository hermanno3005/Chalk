import {
  clock, inclineText, intensityText, paceText, spokenDuration, spokenHeartRate, spokenIncline, spokenIntensity, spokenPace,
} from '../domain/endurance-text';
import { isAnInterval, latest, type Entry } from '../domain/graph';
import type { DistanceUnit, ErgUnit } from '../domain/rows';
import { entriesText } from '../domain/text';
import { hasIncline, roundedIncline } from '../domain/units';
import { axisEnd, zoneLines, type ZoneLine, type ZonePoint } from '../domain/zone-line';
import { allZones, spokenZoneRange, zoneOf, zoneRange, type Zones } from '../domain/zones';

export interface Selection { zone: number; duration: number; incline: number }
export interface Readout {
  intensity: string; aside: string; pace: string | null; heartRate: string; entryCount: number;
  spoken: string; spokenPace: string | null; spokenHeartRate: string;
}

/** An erg's five zone lines at one incline, and the point on them you are looking at. */
export class ErgReading {
  readonly isEmpty: boolean;
  readonly inclines: number[];
  readonly selection: Selection | null = null;
  private readonly lines = new Map<number, ZoneLine<Entry>>();

  constructor(
    entries: Entry[], readonly zones: Zones | null, readonly unit: ErgUnit, readonly distance: DistanceUnit,
    wanted: Selection | null,
  ) {
    const intervals = entries.filter(isAnInterval);
    this.isEmpty = !intervals.length;
    this.inclines = hasIncline(unit) ? [...new Set(intervals.map(e => roundedIncline(e.incline)))].sort((a, b) => a - b) : [];
    const last = latest(intervals, isAnInterval);
    if (!zones || !last) return;
    // It opens on the last interval, the point you would come back to.
    const selection = { ...wanted ?? {
      zone: zoneOf(zones, last.averageHeartRate), duration: last.duration,
      incline: hasIncline(unit) ? roundedIncline(last.incline) : 0,
    } };
    if (hasIncline(unit) && !this.inclines.includes(selection.incline)) {
      selection.incline = nearest(selection.incline, this.inclines, i => i)!;
    }
    this.lines = zoneLines(intervals, zones, unit, selection.incline);
    const point = nearest(selection.duration, this.lines.get(selection.zone)!.points, p => p.duration);
    if (point) selection.duration = point.duration;
    this.selection = selection;
  }
  get line(): ZoneLine<Entry> | null { return this.selection && this.lines.get(this.selection.zone)!; }
  get point(): ZonePoint | null { return this.line?.points.find(p => p.duration === this.selection!.duration) ?? null; }
  hasLine(zone: number) { return (this.lines.get(zone)?.points.length ?? 0) > 0; }

  get readout(): Readout | null {
    const { point, unit, distance } = this;
    if (!point) return null;
    const { zone } = this.selection!;
    const hasPace = unit === 'speed' && point.intensity > 0;
    return {
      intensity: intensityText(point.intensity, unit, distance, false),
      aside: `${clock(point.duration)} in Z${zone}`,
      pace: hasPace ? paceText(point.intensity, distance) : null,
      heartRate: `${point.averageHeartRate} bpm`,
      entryCount: point.entryCount,
      spoken: `${spokenIntensity(point.intensity, unit, distance)} for ${spokenDuration(point.duration)} in zone ${zone}`,
      spokenPace: hasPace ? spokenPace(point.intensity, distance) : null,
      spokenHeartRate: spokenHeartRate(point.averageHeartRate),
    };
  }
  get overTheAxis(): { text: string; spoken: string } | null {
    const count = this.line?.overTheAxis.length ?? 0;
    return count
      ? { text: `${entriesText(count)} over 20:00`, spoken: `${entriesText(count)} over ${spokenDuration(axisEnd)}` }
      : null;
  }
  /** What a zone with nothing in it says: which heart rates it wants, and its nearest neighbours. */
  noLine(place: 'erg' | 'machine') {
    const { selection, zones, unit, distance } = this;
    if (!selection || !zones || this.hasLine(selection.zone)) return null;
    const { zone, duration } = selection;
    const held = allZones.filter(z => this.hasLine(z));
    const quotes = ([
      [held.find(z => z > zone), 'too hard'], [held.filter(z => z < zone).at(-1), 'too easy'],
    ] as const).flatMap(([other, verdict]) => {
      const point = other && nearest(duration, this.lines.get(other)!.points, p => p.duration);
      return point ? [{
        zone: other,
        clause: `${clock(point.duration)} at ${intensityText(point.intensity, unit, distance, false)} — ${verdict}`,
        spoken: `Zone ${other}, ${spokenDuration(point.duration)} at ${spokenIntensity(point.intensity, unit, distance)}, ${verdict}`,
      }] : [];
    });
    return {
      title: `No Z${zone} on this ${place} yet.`,
      detail: `Nothing you've logged here averaged ${zoneRange(zones, zone)}.`,
      spokenTitle: `No zone ${zone} on this ${place} yet.`,
      spokenDetail: `Nothing you've logged here averaged ${spokenZoneRange(zones, zone)}.`,
      quotes,
    };
  }

  // MARK: its history

  /** The entries behind the point, those the window has let go of apart; or everything past the axis. */
  history(listing: 'point' | 'overTheAxis'): { rows: Entry[]; older: Entry[] } {
    const { line, selection } = this;
    if (!line || !selection) return { rows: [], older: [] };
    if (listing === 'overTheAxis') return { rows: line.overTheAxis, older: [] };
    const cutOff = line.cutOffAt(selection.duration) ?? -Infinity;
    const all = line.entriesAt(selection.duration);
    return { rows: all.filter(e => e.date >= cutOff), older: all.filter(e => e.date < cutOff) };
  }
  historyTitle(listing: 'point' | 'overTheAxis'): { text: string; spoken: string } {
    const { zone, duration, incline } = this.selection!;
    const seconds = listing === 'point' ? duration : axisEnd, over = listing === 'point' ? '' : 'Over ';
    const inclined = hasIncline(this.unit);
    return {
      text: `${over}${clock(seconds)} in Z${zone}${inclined ? ` · ${inclineText(incline)} %` : ''}`,
      spoken: `${over}${spokenDuration(seconds)} in zone ${zone}${inclined ? `, ${spokenIncline(incline)}` : ''}`,
    };
  }
}
function nearest<T>(value: number, options: T[], of: (option: T) => number): T | undefined {
  let best: T | undefined;
  for (const option of options) if (best === undefined || Math.abs(of(option) - value) < Math.abs(of(best) - value)) best = option;
  return best;
}
