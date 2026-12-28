import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { library } from '../models/library';
import type { Store } from '../store/store';

/** Room for the library and an exercise side by side. Kept the same as in styles.css. */
const wide = matchMedia('(min-width: 800px) and (min-height: 500px)');

export function useWide(): boolean {
  const [is, set] = useState(wide.matches);
  useLayoutEffect(() => {
    const look = () => set(wide.matches);
    wide.addEventListener('change', look);
    return () => wide.removeEventListener('change', look);
  }, []);
  return is;
}

/** What stands beside the library: what was opened, else what was logged last, so it is never empty. */
export function useBeside(store: Store, opened: string | null): string | null {
  const stood = useRef<{ half: string; id: string } | null>(null), { half } = store;
  if (opened) {
    stood.current = null;
    return opened;
  }
  // It stays when another device logs something meanwhile.
  if (stood.current?.half !== half || !store.graph.exercises.has(stood.current.id)) {
    const id = library(store, half).tiles[0]?.exercise.id;
    stood.current = id ? { half, id } : null;
  }
  return stood.current?.id ?? null;
}
