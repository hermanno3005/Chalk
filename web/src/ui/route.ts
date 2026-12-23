import { useLayoutEffect } from 'preact/hooks';
import { dismissAll } from './overlay';
import { useRerender } from './session';

const listeners = new Set<() => void>();
const changed = () => { for (const listener of [...listeners]) listener(); };
const pathOf = (exerciseID: string | null) => (exerciseID ? `/exercise/${exerciseID}` : '/');
const read = () => /^\/exercise\/([0-9A-Fa-f-]+)$/.exec(location.pathname)?.[1] ?? null;
let shown = read();

/** Asks before going back would throw away what was typed. */
let holding: (() => void) | null = null;
export const holdBack = (ask: (() => void) | null) => { holding = ask; };

addEventListener('popstate', () => {
  if (holding) {
    history.pushState({ pushed: true }, '', pathOf(shown));
    holding();
    return;
  }
  shown = read();
  dismissAll();
  changed();
});

export function openExercise(id: string) {
  if (id === shown) return;
  history.pushState({ pushed: true }, '', pathOf(id));
  shown = id;
  changed();
}
export function goBack() {
  if (history.state?.pushed) return history.back();
  goHome();
}
/** Straight to the library, whatever was open. */
export function goHome() {
  history.replaceState(null, '', '/');
  shown = null;
  dismissAll();
  changed();
}
/** The exercise or erg the address names, or `null` for the library. */
export function useRoute(): string | null {
  const rerender = useRerender();
  // Before anything it leads to can send you elsewhere.
  useLayoutEffect(() => {
    listeners.add(rerender);
    return () => { listeners.delete(rerender); };
  }, []);
  return shown;
}
