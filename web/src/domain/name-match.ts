import { cleaned, isErg, machineName, type Exercise, type Gym, type Machine } from './graph';
import { machinesByRecency } from './recency';

/** Whether two names look like one place or one model, spelled twice. */
export function looksAlike(left: string, right: string): boolean {
  const typed = normalised(left), existing = normalised(right);
  if (!typed || !existing) return false;
  if (typed === existing) return true;
  if (Math.max(typed.length, existing.length) >= 4 && (typed.startsWith(existing) || existing.startsWith(typed))) return true;
  return Math.min(typed.length, existing.length) >= 5 && editDistance(typed, existing) <= 1;
}
export const folded = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const normalised = (name: string) => folded(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');

function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let row = 0; row < left.length; row++) {
    const current = [row + 1];
    for (let column = 0; column < right.length; column++) {
      current.push(Math.min(
        previous[column] + (left[row] === right[column] ? 0 : 1), previous[column + 1] + 1, current[column] + 1,
      ));
    }
    previous = current;
  }
  return previous[right.length];
}

/** An erg's machine whose name looks like the one just typed. */
export interface ModelMatch { typed: string; existing: Machine; isSameGym: boolean }

export const modelOf = (machine: Machine) => cleaned(machine.label) ?? cleaned(machine.manufacturer);
const gymName = (match: ModelMatch) => match.existing.gym?.name ?? 'no gym';
export const matchWarning = (m: ModelMatch) => `You have a ${machineName(m.existing)} at ${gymName(m)} — same model?`;
export const moveQuestion = (m: ModelMatch) => `${gymName(m)} already has a ${machineName(m.existing)}. Merge into it?`;

export function modelMatch(
  name: string | null, exercise: Exercise, gym: Gym | null, excluding: Machine | null = null,
): ModelMatch | null {
  const typed = cleaned(name);
  if (!isErg(exercise) || typed === null) return null;
  const candidates = machinesByRecency(exercise.machines.filter(m => m !== excluding && modelOf(m) !== null));
  const here = candidates.filter(m => gym !== null && m.gym?.id === gym.id);
  const elsewhere = candidates.filter(m => !here.includes(m));
  const alike = (m: Machine) => looksAlike(typed, modelOf(m)!);
  const match = here.find(alike);
  if (match) return { typed, existing: match, isSameGym: true };
  if (elsewhere.some(m => modelOf(m) === typed)) return null;
  const other = elsewhere.find(alike);
  return other ? { typed, existing: other, isSameGym: false } : null;
}
/** One at this very gym is simply reused, so only one elsewhere is worth asking about. */
export function matchOnCreate(name: string | null, exercise: Exercise, gym: Gym): ModelMatch | null {
  const match = modelMatch(name, exercise, gym);
  return match?.isSameGym ? null : match;
}
export const matchOnRename = (machine: Machine, name: string) =>
  modelMatch(name, machine.exercise, machine.gym, machine);
export function matchOnMove(machine: Machine, gym: Gym): ModelMatch | null {
  const match = modelMatch(modelOf(machine), machine.exercise, gym, machine);
  return match?.isSameGym ? match : null;
}
