/**
 * Keeps the app itself up to date. A home screen app is rarely closed, so it looks for a newer version
 * whenever it comes back into view, and takes it when nobody would notice: not under a finger, and
 * never with a sheet open.
 */
export function keepUpToDate(settled: () => Promise<void>) {
  const { serviceWorker } = navigator;
  if (!serviceWorker) return;
  let isRunning = serviceWorker.controller !== null, isNewer = false, isTouched = false;
  const take = async () => {
    const isFree = () => isNewer && !isTouched && !document.querySelector('dialog[open]');
    if (!isFree()) return;
    await settled();
    if (isFree()) location.reload();
  };
  serviceWorker.addEventListener('controllerchange', () => {
    // The first one ever is this very version.
    if (isRunning) isNewer = true;
    isRunning = true;
    void take();
  });
  for (const touch of ['pointerdown', 'keydown']) addEventListener(touch, () => { isTouched = true; }, { capture: true, passive: true });
  const registered = serviceWorker.register('/sw.js');
  registered.catch(() => {});
  document.addEventListener('visibilitychange', () => {
    isTouched = false;
    void take();
    if (!document.hidden) registered.then(registration => registration.update()).catch(() => {});
  });
}
