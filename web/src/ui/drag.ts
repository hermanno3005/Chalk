import { useEffect, useRef, useState } from 'preact/hooks';

const hold = 350;

/** A tile held for a moment is picked up, and filed in the section it is let go over. */
export function useDragToGroup(onDrop: (exerciseID: string, groupID: string | null) => void) {
  const [target, setTarget] = useState<string | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);

  const start = (event: PointerEvent, exerciseID: string) => {
    if (event.button !== 0 || (event.target as Element).closest('select')) return;
    const tile = event.currentTarget as HTMLElement, { pointerId, pointerType, clientX: fromX, clientY: fromY } = event;
    const scroller = tile.closest<HTMLElement>('.library-scroll')!;
    let ghost: HTMLElement | null = null, over: string | null = null, y = fromY, frame = 0;

    const pickUp = () => {
      const box = tile.getBoundingClientRect();
      ghost = tile.cloneNode(true) as HTMLElement;
      ghost.classList.add('in-hand');
      Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
      document.body.appendChild(ghost);
      tile.classList.add('picked-up');
      frame = requestAnimationFrame(scroll);
    };
    /** Near an edge the library moves along. */
    const scroll = () => {
      const { top, bottom } = scroller.getBoundingClientRect(), edge = 90;
      if (y < top + edge) scroller.scrollTop -= (top + edge - y) / 8;
      if (y > bottom - edge) scroller.scrollTop += (y - bottom + edge) / 8;
      frame = requestAnimationFrame(scroll);
    };
    const timer = pointerType === 'mouse' ? undefined : setTimeout(pickUp, hold);
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      const [dx, dy] = [event.clientX - fromX, event.clientY - fromY];
      y = event.clientY;
      if (!ghost) {
        if (Math.hypot(dx, dy) < 6) return;
        if (pointerType !== 'mouse') return stop.current();
        pickUp();
      }
      ghost!.style.transform = `translate(${dx}px, ${dy}px) scale(1.03)`;
      const under = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-group]');
      over = under?.dataset.group ?? null;
      setTarget(over);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      if (ghost) {
        // The click that ends the drag opens nothing.
        addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => removeEventListener('click', swallow, true), 0);
        if (over && event.type === 'pointerup') drop.current(exerciseID, over === 'none' ? null : over);
      }
      stop.current();
    };
    const holdStill = (event: TouchEvent) => { if (ghost) event.preventDefault(); };
    stop.current = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      ghost?.remove();
      tile.classList.remove('picked-up');
      setTarget(null);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      tile.removeEventListener('touchmove', holdStill);
      stop.current = () => {};
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    tile.addEventListener('touchmove', holdStill, { passive: false });
  };
  return {
    target,
    handlers: (exerciseID: string) => ({
      onPointerDown: (event: PointerEvent) => { stop.current(); start(event, exerciseID); },
      onContextMenu: (event: Event) => { if (matchMedia('(pointer: coarse)').matches) event.preventDefault(); },
      onDragStart: (event: Event) => event.preventDefault(),
    }),
  };
}
const swallow = (event: Event) => { event.stopPropagation(); event.preventDefault(); };
