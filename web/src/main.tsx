import { render } from 'preact';
import { dayField, now } from './domain/dates';
import { LocalDB } from './store/db';
import { Store } from './store/store';
import { Sync } from './store/sync';
import './styles.css';
import { App, Broken } from './ui/app';
import { open } from './ui/session';
import { stayUpright } from './ui/turn';
import { keepUpToDate } from './update';

stayUpright();
const root = document.getElementById('app')!;
let settled = async () => {};
try {
  const store = await Store.open(await LocalDB.open(), localStorage);
  store.onReset = () => location.assign('/');
  const sync = new Sync(store);
  open({ store, sync });
  render(<App />, root);
  sync.start();
  let today = dayField(now());
  const lookAtTheDay = () => {
    if (today === (today = dayField(now()))) return;
    store.newDay();
  };
  document.addEventListener('visibilitychange', lookAtTheDay);
  setInterval(lookAtTheDay, 60_000);
  settled = () => store.settled();
  // Asks the browser not to clear the record when space runs short.
  void navigator.storage?.persist?.();
} catch (error) {
  console.error(error);
  render(<Broken detail="Chalk couldn't open its record on this device. A private window can't keep one." />, root);
}
if (import.meta.env.PROD) keepUpToDate(settled);

// The part of the page the keyboard leaves free, which sheets stay in.
const viewport = window.visualViewport;
let fitted = '';
const fit = () => {
  if (!viewport || viewport.scale > 1.01) return;
  const { height, offsetTop } = viewport, now = `${height} ${offsetTop}`;
  if (now === fitted) return;
  fitted = now;
  document.documentElement.style.setProperty('--free-height', `${height}px`);
  document.documentElement.style.setProperty('--free-top', `${offsetTop}px`);
};
viewport?.addEventListener('resize', fit);
viewport?.addEventListener('scroll', fit);
