import { render } from 'preact';
import { LocalDB } from './store/db';
import { Store } from './store/store';
import { Sync } from './store/sync';
import './styles.css';
import { App, Broken } from './ui/app';
import { open } from './ui/session';
import { keepUpToDate } from './update';

const root = document.getElementById('app')!;
let settled = async () => {};
try {
  const store = await Store.open(await LocalDB.open(), localStorage);
  store.onReset = () => location.assign('/');
  const sync = new Sync(store);
  open({ store, sync });
  render(<App />, root);
  sync.start();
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
const fit = () => {
  if (!viewport || viewport.scale > 1.01) return;
  document.documentElement.style.setProperty('--free-height', `${viewport.height}px`);
  document.documentElement.style.setProperty('--free-top', `${viewport.offsetTop}px`);
};
viewport?.addEventListener('resize', fit);
viewport?.addEventListener('scroll', fit);
