import { toMillis } from '../src/domain/dates';
import { goalOn, scopeOf } from '../src/domain/goals';
import {
  buildGraph, isALift, isAnInterval, isErg, machineName, type Entry, type Exercise, type Graph, type Machine,
} from '../src/domain/graph';
import { entriesInScope } from '../src/domain/recency';
import { repMaxCurve } from '../src/domain/rep-max-curve';
import {
  entryRow, exerciseRow, machineRow,
  type Collection, type DistanceUnit, type EntryRow, type ErgUnit, type ExerciseRow, type MachineRow, type SettingRow, type WeightUnit,
} from '../src/domain/rows';
import { hasIncline, roundedIncline, speedSymbol } from '../src/domain/units';
import { zoneLines } from '../src/domain/zone-line';
import { zoneRange, zonesFrom, type Zones } from '../src/domain/zones';
import { HTTPError, type Env } from './index';
import { hashed, newToken, type Session } from './sessions';

// MARK: the link

const seenAgainAfter = 3_600_000;
export interface ReaderState { createdAt: number; seenAt: number | null }

export async function readerState({ accountID }: Session, env: Env): Promise<ReaderState | null> {
  const row = await env.DB.prepare('SELECT created_at, seen_at FROM reader WHERE account_id = ?')
    .bind(accountID).first<{ created_at: number; seen_at: number | null }>();
  return row && { createdAt: row.created_at, seenAt: row.seen_at };
}
/** Makes the link anew, which ends the one before. It is said this once and never again. */
export async function newReader({ accountID }: Session, url: URL, env: Env): Promise<{ link: string }> {
  const key = newToken();
  await env.DB.prepare('INSERT OR REPLACE INTO reader (account_id, key_hash, created_at, seen_at) VALUES (?, ?, ?, NULL)')
    .bind(accountID, await hashed(key), Date.now()).run();
  return { link: `${url.origin}/mcp/${key}` };
}
export const endReader = ({ accountID }: Session, env: Env) =>
  env.DB.prepare('DELETE FROM reader WHERE account_id = ?').bind(accountID).run();

// MARK: the protocol

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
interface Message { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }

/**
 * Answers an assistant over MCP (Streamable HTTP, without a session): it can look at the record and
 * change nothing. The key in the address is all it needs, so a wrong one is an address that isn't there.
 */
export async function answerReader(request: Request, url: URL, env: Env): Promise<Response> {
  const hash = await hashed(url.pathname.slice('/mcp/'.length)), now = Date.now();
  const row = await env.DB.prepare('SELECT account_id, seen_at FROM reader WHERE key_hash = ?')
    .bind(hash).first<{ account_id: string; seen_at: number | null }>();
  if (!row) throw new HTTPError(404, 'Nothing here.');
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  const message = await request.json<Message>().catch(() => null);
  if (typeof message !== 'object' || message === null || Array.isArray(message)) {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not a message.' } }, { status: 400 });
  }
  // A notification wants no answer.
  if (message.id === undefined || message.id === null) return new Response(null, { status: 202 });
  const answer = (body: object) => Response.json({ jsonrpc: '2.0', id: message.id, ...body });
  const { method, params = {} } = message;
  switch (method) {
    case 'initialize': return answer({ result: {
      protocolVersion: versions.includes(params.protocolVersion as string) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: 'chalk', title: 'Chalk', version: '1.0.0' }, instructions,
    } });
    case 'ping': return answer({ result: {} });
    case 'tools/list': return answer({ result: { tools } });
    case 'tools/call': {
      if ((row.seen_at ?? 0) < now - seenAgainAfter) {
        await env.DB.prepare('UPDATE reader SET seen_at = ? WHERE key_hash = ?').bind(now, hash).run();
      }
      const said = (value: string, isError = false) => answer({ result: { content: [{ type: 'text', text: value }], isError } });
      const run = { training_overview: overview, training_entries: entriesOf }[params.name as string];
      if (!run) return answer({ error: { code: -32602, message: 'No such tool.' } });
      try {
        return said(JSON.stringify(run(await recordOf(row.account_id, env), (params.arguments ?? {}) as Record<string, unknown>)));
      } catch (error) {
        if (error instanceof Unclear) return said(error.message, true);
        throw error;
      }
    }
    default: return answer({ error: { code: -32601, message: 'No such method.' } });
  }
}

const instructions = `Chalk is one person's training record, read-only here. Strength: every set is an entry of reps × weight. \
A weight of 0 is at bodyweight: nothing was added, and what the person weighs isn't known. Where every entry of an exercise is at \
bodyweight, mostReps says the most in one set. A goal of weight 0 is a rep count, and its current is in reps. A rep-max at n reps is the heaviest weight ever lifted for n or more reps, so it only ever rises; judge progress and plateaus from \
the dated entries instead. Endurance: every interval on an indoor erg is an entry of duration, intensity and heart rate. A zone line \
is what was held for a duration in a heart-rate zone, averaged over the last ten days trained on it. A gym-bound exercise is kept \
apart per machine, and numbers on two machines don't compare. Chalk knows no sessions, programmes or body weight. Dates are UTC. \
Start with training_overview, then ask training_entries for the history of what matters.`;

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const tools = [
  {
    name: 'training_overview', title: 'Training overview', annotations: readOnly,
    description: 'Every exercise and erg with its group, machines, rep-maxes or heart-rate zone lines, goals, how many entries it has and when it was first and last trained. Also the units and heart-rate zones.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'training_entries', title: 'Training entries', annotations: readOnly,
    description: 'The logged sets and intervals themselves, newest first, for one exercise or for all, between two days.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: {
        exercise: { type: 'string', description: 'Name or id from training_overview. Leave out for everything.' },
        from: { type: 'string', description: 'First day, YYYY-MM-DD.' },
        to: { type: 'string', description: 'Last day, YYYY-MM-DD, included.' },
        limit: { type: 'integer', minimum: 1, maximum: 1000, default: 200 },
      },
    },
  },
];
/** Something in the question can't be answered, said to whoever asks. */
class Unclear extends Error {}

// MARK: what it says

interface TrainingRecord { graph: Graph; zones: Zones | null; weightUnit: WeightUnit; distanceUnit: DistanceUnit }

async function recordOf(accountID: string, env: Env): Promise<TrainingRecord> {
  const { results } = await env.DB.prepare('SELECT collection, data FROM record WHERE account_id = ? AND data IS NOT NULL')
    .bind(accountID).all<{ collection: Collection; data: string }>();
  const rows = <T>(collection: Collection) => results.filter(r => r.collection === collection).map(r => JSON.parse(r.data) as T);
  const settings = new Map(rows<SettingRow>('setting').map(row => [row.id, row.value]));
  return {
    graph: buildGraph({
      group: rows('group'), gym: rows('gym'), alias: rows('alias'), exercise: rows<ExerciseRow>('exercise').map(exerciseRow),
      machine: rows<MachineRow>('machine').map(machineRow), entry: rows<EntryRow>('entry').map(entryRow),
    }),
    zones: zonesFrom(settings.get('heartRateZones')),
    weightUnit: settings.get('weightUnit') === 'lb' ? 'lb' : 'kg', distanceUnit: settings.get('distanceUnit') === 'mi' ? 'mi' : 'km',
  };
}
const dateOf = (at: number) => new Date(toMillis(at)).toISOString().slice(0, 19) + 'Z';
const intensityUnit = (unit: ErgUnit, distance: DistanceUnit) =>
  ({ speed: speedSymbol(distance), watts: 'watts', split: 'seconds per 500 m', level: 'machine level' })[unit];
function strengthOf(entries: Entry[]) {
  const { best, mostReps } = repMaxCurve(entries);
  return mostReps === null ? { repMaxes: Object.fromEntries([...best].sort(([a], [b]) => a - b)) } : { mostReps };
}
const byNewest = (a: Entry, b: Entry) => b.date - a.date;

function overview({ graph, zones, weightUnit, distanceUnit }: TrainingRecord) {
  const one = (exercise: Exercise, machine: Machine | null) => {
    const entries = entriesInScope(exercise, machine).filter(e => (isErg(exercise) ? isAnInterval(e) : isALift(e))).sort(byNewest);
    const scope = scopeOf(exercise, machine), goal = scope && goalOn(scope, zones, distanceUnit), { unit } = exercise;
    const inclines = unit && hasIncline(unit) ? [...new Set(entries.map(e => roundedIncline(e.incline)))].sort((a, b) => a - b) : [0];
    return {
      ...(machine && { machine: machineName(machine), gym: machine.gym?.name }),
      entries: entries.length, first: entries.length ? dateOf(entries.at(-1)!.date) : null, last: entries.length ? dateOf(entries[0].date) : null,
      ...(unit ? {
        zoneLines: inclines.flatMap(incline => [...zoneLines(entries, zones, unit, incline)].filter(([, line]) => line.points.length)
          .map(([zone, line]) => ({ zone, ...(hasIncline(unit) && { incline }), points: line.points }))),
      } : strengthOf(entries)),
      ...(goal && { goal: {
        ...(goal.half === 'strength' ? { reps: goal.reps, weight: goal.weight }
          : { zone: goal.zone, duration: goal.duration, intensity: goal.intensity, ...(goal.incline !== null && { incline: goal.incline }) }),
        current: goal.current, isReached: goal.isReached, setAt: dateOf(goal.setAt),
      } }),
    };
  };
  return {
    units: { weight: weightUnit, distance: distanceUnit, duration: 'seconds', incline: 'percent', heartRate: 'bpm' },
    heartRateZones: zones && [1, 2, 3, 4, 5].map(zone => ({ zone, range: zoneRange(zones, zone) })),
    exercises: [...graph.exercises.values()].sort((a, b) => (a.name < b.name ? -1 : 1)).map(exercise => ({
      id: exercise.id, name: exercise.name, half: isErg(exercise) ? 'endurance' : 'strength', group: exercise.group?.name ?? null,
      ...(exercise.unit && { intensityUnit: intensityUnit(exercise.unit, distanceUnit) }),
      ...(exercise.kind === 'gymBound' ? { machines: exercise.machines.map(machine => one(exercise, machine)) } : one(exercise, null)),
    })),
  };
}

function entriesOf({ graph, weightUnit, distanceUnit }: TrainingRecord, asked: Record<string, unknown>) {
  const day = (value: unknown, name: string) => {
    if (value === undefined) return null;
    const at = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
    if (Number.isNaN(at)) throw new Unclear(`"${name}" has to be a day such as 2026-12-31.`);
    return at;
  };
  const from = day(asked.from, 'from') ?? -Infinity, to = (day(asked.to, 'to') ?? Infinity) + 86_400_000;
  const limit = Math.min(1000, Math.max(1, Math.trunc(Number(asked.limit ?? 200)) || 200));
  let entries = [...graph.entries.values()];
  if (asked.exercise !== undefined) {
    const wanted = String(asked.exercise).trim().toLowerCase();
    const found = [...graph.exercises.values()].filter(e => e.id.toLowerCase() === wanted || e.name.trim().toLowerCase() === wanted);
    if (!found.length) throw new Unclear('There is no exercise of that name. training_overview lists them all.');
    entries = found.flatMap(e => e.entries);
  }
  const all = entries.filter(e => (isALift(e) || isAnInterval(e)) && toMillis(e.date) >= from && toMillis(e.date) < to).sort(byNewest);
  return {
    count: all.length, shown: Math.min(all.length, limit),
    entries: all.slice(0, limit).map(entry => {
      const { exercise, machine } = entry, { unit } = exercise;
      return {
        date: dateOf(entry.date), exercise: exercise.name, ...(machine && { machine: machineName(machine), gym: machine.gym?.name }),
        ...(unit ? {
          duration: entry.duration, intensity: entry.intensity, unit: intensityUnit(unit, distanceUnit),
          ...(hasIncline(unit) && { incline: entry.incline }), averageHeartRate: entry.averageHeartRate, peakHeartRate: entry.peakHeartRate,
        } : { reps: entry.reps, weight: entry.weight, unit: weightUnit }),
      };
    }),
  };
}
