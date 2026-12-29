/**
 * Chalk stands upright. Where the system can't be told so (an iPhone heeds no web app), a phone on its side has the
 * page turned back by a quarter, so it stays put on the glass. The browser still counts from its own corner; what is
 * measured or placed by hand goes through here. Its styles are under "a phone on its side" in styles.css.
 */
type Turn = 'left' | 'right' | null;
let turn: Turn = null;
const listeners = new Set<() => void>();

/** To which side of what the browser takes for upright the top of the phone points. */
function read(): Turn {
  const isPhone = Math.min(screen.width, screen.height) < 500 && matchMedia('(pointer: coarse)').matches;
  const { clientWidth, clientHeight } = document.documentElement;
  if (!isPhone || clientWidth <= clientHeight) return null;
  // The old one is the one every iPhone knows.
  const angle = ((window as { orientation?: number }).orientation ?? screen.orientation?.angle ?? 0) % 360;
  return angle === 90 ? 'left' : angle === -90 || angle === 270 ? 'right' : null;
}
function look() {
  turn = read();
  if (turn) document.documentElement.dataset.turned = turn;
  else delete document.documentElement.dataset.turned;
  for (const listener of [...listeners]) listener();
}
export function stayUpright() {
  look();
  addEventListener('orientationchange', look);
  addEventListener('resize', look);
}
/** Also when only the size has changed, which an iPhone tells after the turn. */
export function onTurn(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

interface Point { x: number; y: number }
/** From the browser's corner to the upright one, and back. */
function upright({ x, y }: Point): Point {
  const { left, top, right, bottom } = document.body.getBoundingClientRect();
  return turn === 'left' ? { x: bottom - y, y: x - left } : turn === 'right' ? { x: y - top, y: right - x } : { x, y };
}
export function onScreen({ x, y }: Point): Point {
  const { left, top, right, bottom } = document.body.getBoundingClientRect();
  return turn === 'left' ? { x: left + y, y: bottom - x } : turn === 'right' ? { x: right - y, y: top + x } : { x, y };
}

export const pointOf = (event: { clientX: number; clientY: number }) => upright({ x: event.clientX, y: event.clientY });
export function boxOf(element: Element): DOMRect {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const a = upright({ x: left, y: top }), b = upright({ x: right, y: bottom });
  return new DOMRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}
export function pageSize() {
  const { width, height } = document.body.getBoundingClientRect();
  return turn ? { width: height, height: width } : { width, height: innerHeight };
}
