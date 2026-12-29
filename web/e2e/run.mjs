// Chalk as it is used: the built app on `wrangler dev`, in a browser with a passkey.
// `npm run e2e` builds and runs it. SHOTS=<folder> keeps a picture of every screen.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { sampleLibrary } from './sample-library.mjs';
import { device, launch, serve, setupCode } from './server.mjs';

const shots = process.env.SHOTS, only = process.env.ONLY;
if (shots) mkdirSync(shots, { recursive: true });
let taken = 0;

const server = await serve(Number(process.env.PORT) || undefined), browser = await launch(), open = [];
const use = async (options, credentials) => {
  const it = await device(browser, server.origin, options, credentials), { page } = it;
  page.setDefaultTimeout(3000);
  const button = (name, within = page) => within.getByRole('button', { name, exact: typeof name === 'string' });
  const chalk = {
    ...it, button,
    sheet: () => page.locator('dialog .sheet').last(),
    alert: () => page.locator('.alert').last(),
    /** Types on the keypad of the sheet in front. */
    async type(text) {
      if (await page.locator('dialog .sheet').last().locator('.steppers').count()) await page.locator('dialog .sheet').last().locator('.giant-number').click();
      for (const c of text) await page.locator('dialog .sheet').last().locator('.keypad').getByRole('button', { name: c === '.' ? 'Decimal point' : c, exact: true }).click();
    },
    async item(name) { await page.getByRole('menuitem', { name }).or(page.getByRole('menuitemradio', { name })).last().click(); },
    async overflow(...names) { await button('More').last().click(); for (const name of names) await chalk.item(name); },
    async half(name) { await page.getByRole('radio', { name, exact: true }).click(); },
    /** Closes the sheet in front and waits until it is gone. */
    async close(name) {
      const count = await page.locator('dialog .sheet').count();
      await button(name, chalk.sheet()).click();
      await page.waitForFunction(n => document.querySelectorAll('.sheet').length < n, count);
    },
    async back() { await button('Back').click(); await gone(page.locator('.detail')); },
    async shot(name) {
      if (!shots) return;
      await page.waitForTimeout(450);
      await page.screenshot({ path: `${shots}/${String(++taken).padStart(2, '0')}-${name}.png` });
    },
    async restore(json) {
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Restore from a backup…' }).click();
      await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(json) });
    },
    /** Everything logged here has reached the account. */
    async synced() {
      await chalk.overflow('Settings…');
      await seen(page.locator('dialog .sheet').getByText('Up to date', { exact: true }));
      await chalk.close('Done');
    },
  };
  open.push(chalk);
  return chalk;
};
const seen = locator => locator.first().waitFor({ state: 'visible' });
const gone = locator => locator.first().waitFor({ state: 'detached' });

const failed = [];
async function test(name, run) {
  if (only && !name.includes(only) && !name.startsWith('*')) return;
  try {
    await run();
    console.log(`✓ ${name}`);
  } catch (error) {
    failed.push(name);
    console.log(`✗ ${name}\n${error.stack}`, open.map(d => d.problems));
    if (shots) for (const [i, { page }] of open.entries()) await page.screenshot({ path: `${shots}/failed-${failed.length}-${i}.png` }).catch(() => {});
    if (name.startsWith('*')) throw error;
    // The next one starts from the library again.
    await mine.page.goto(server.origin);
  }
}

let mine;
try {
  await test('* a wrong setup code makes no passkey, the right one does', async () => {
    mine = await use();
    const { page, button } = mine;
    await mine.shot('sign-in');
    await button('Setup code…').click();
    await page.getByLabel('Setup code').fill('not the setup code');
    await button('Create a passkey').click();
    await seen(page.getByText("That setup code isn't right."));
    await mine.shot('setup-code');
    await page.getByLabel('Setup code').fill(setupCode);
    await button('Create a passkey').click();
    await seen(page.getByRole('heading', { name: 'Pick your units' }));
    assert.equal((await mine.passkeys()).length, 1);
    await mine.shot('units');
  });

  await test('* units, then an empty library', async () => {
    const { page, button } = mine;
    await button('Continue').click();
    await seen(button('Add your first exercise'));
    await mine.shot('empty');
    await mine.half('Endurance');
    await seen(button('Add your first erg'));
    await mine.half('Strength');
  });

  await test('* an exercise, a lift on it, and its curve', async () => {
    const { page, button } = mine;
    await button('Add your first exercise').click();
    assert(await button('Add', mine.sheet()).isDisabled());
    await page.keyboard.type('Front Squat');
    await mine.shot('new-exercise');
    await button('Add', mine.sheet()).click();
    await button(/^Front Squat, Nothing logged yet/).click();
    await seen(page.locator('.detail-name', { hasText: 'Front Squat' }));
    await mine.shot('nothing-logged');
    assert.match(page.url(), /\/exercise\//);
    await button('Log').click();
    await mine.shot('log-reps');
    await mine.type('5');
    await button('Next').click();
    await mine.type('82.5');
    await mine.shot('log-weight');
    await button('Save').click();
    await seen(page.locator('.toast', { hasText: 'Logged' }));
    await seen(button(/^Front Squat, 82.5 kilograms for 5 reps/));
    await mine.shot('one-lift');
    // On a keyboard, over what was proven.
    await button('Log').click();
    await seen(page.locator('dialog .sheet'));
    await page.keyboard.press('3');
    await page.keyboard.press('Enter');
    await page.keyboard.type('90');
    await seen(page.locator('.verdict').getByText(/best|more/i));
    await button('Save').click();
    await gone(page.locator('dialog .sheet'));
    await page.getByRole('slider').focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await seen(button(/^Front Squat, 90 kilograms for 3 reps/));
  });

  await test('a goal is set, shown, changed and cleared', async () => {
    const { page, button } = mine;
    await mine.overflow('Set a goal…');
    await mine.shot('goal');
    await button('Next').click();
    await mine.type('100');
    await button('Set goal').click();
    await seen(button(/^Goal 100 kilograms for 3 reps, 10 kilograms to go/));
    await mine.shot('goal-set');
    await button(/^Goal 100/).click();
    await button('Clear goal').click();
    await gone(page.locator('.goal-line'));
  });

  await test('an entry is edited, and deleted from the history', async () => {
    const { page, button } = mine;
    await button(/^Entries at 3 or more reps/).click();
    await seen(page.getByRole('heading', { name: '3 reps and above' }));
    await mine.shot('history');
    await button(/^5 reps at 82.5 kilograms/).click();
    await button('Next').click();
    await mine.type('85');
    await button('Save').click();
    await seen(button(/^5 reps at 85 kilograms/));
    await page.locator('.swipe-row').last().locator('.swipe-actions button', { hasText: 'Delete' }).evaluate(b => b.click());
    await page.waitForFunction(() => document.querySelectorAll('.swipe-row').length === 1);
    await mine.close('Done');
    await seen(page.getByText('1 entry'));
  });

  await test('kept over a reload, on the same address', async () => {
    const { page, button } = mine;
    await page.reload();
    await seen(page.locator('.detail-name', { hasText: 'Front Squat' }));
    await button('Log').click();
    await page.locator('dialog .sheet').waitFor();
    // The way back closes the sheet's page underneath, never the app.
    await mine.close('Cancel');
    await gone(page.locator('dialog .sheet'));
    await mine.back();
    assert.equal(new URL(page.url()).pathname, '/');
  });

  await test('sets at bodyweight are counted in reps, until one is loaded', async () => {
    const { page, button } = mine;
    await button('New exercise').click();
    await page.keyboard.type('Pull-up');
    await mine.close('Add');
    const log = async (reps, weight) => {
      await button('Log').click();
      await mine.type(reps);
      await button('Next').click();
      if (weight !== null) await mine.type(weight);
      await button('Save').click();
      await seen(page.locator('.toast', { hasText: 'Logged' }));
    };
    await button(/^Pull-up, Nothing logged yet/).click();
    await log('16', '0');
    await seen(button(/^Pull-up, Most reps: 16, at bodyweight/));
    await mine.overflow('Set a goal…');
    await mine.type('20');
    await button('Next').click();
    await seen(page.getByText('4 reps above your best'));
    await mine.shot('bodyweight-goal');
    await button('Set goal').click();
    await seen(button(/^Goal 20 reps at bodyweight, 4 reps to go/));
    await log('24', null);
    await seen(button(/^Pull-up, Most reps: 24/));
    await seen(button(/^Goal 20 reps at bodyweight, reached/));
    await mine.shot('bodyweight');
    await button(/^Entries 2/).click();
    await seen(page.getByRole('heading', { name: 'All entries' }));
    await seen(button(/^24 reps at bodyweight, today, sets this best/));
    await mine.shot('bodyweight-history');
    await mine.close('Done');
    await log('5', '20');
    await seen(button(/^Pull-up, 20 kilograms for 5 reps/));
    await page.getByRole('slider').focus();
    await page.keyboard.press('ArrowRight');
    await seen(button(/^Pull-up, bodyweight for 6 reps/));
    await mine.shot('bodyweight-and-loaded');
    await mine.back();
  });

  await test('* a backup replaces everything after asking', async () => {
    const { page, button } = mine;
    await mine.overflow('Settings…');
    // What is typed is kept at once, as soon as it makes sense.
    for (const [zone, from] of [[2, '120'], [3, '140'], [4, '158'], [5, '150']]) await page.getByLabel(`Zone ${zone} from`).fill(from);
    await seen(page.getByRole('alert').getByText(/^Each zone starts above/));
    await page.getByLabel('Zone 5 from').fill('172');
    await gone(page.getByText(/^Each zone starts above/));
    await mine.close('Done');
    await mine.overflow('Settings…');
    assert.equal(await page.getByLabel('Zone 5 from').inputValue(), '172');
    await mine.shot('settings');
    await mine.restore('{"nothing":1}');
    await seen(page.getByText("This file isn't a Chalk backup."));
    await button('OK').click();
    await mine.restore(sampleLibrary());
    await seen(page.getByText('Restore this backup?'));
    await mine.shot('restore');
    await button('Restore', mine.alert()).click();
    await seen(button('Log again'));
    await gone(page.locator('dialog .sheet'));
    assert.equal(await page.locator('.tile').count(), 12);
    await mine.shot('library');
  });

  await test('the backup made is the one restored', async () => {
    const { page, button } = mine;
    await page.evaluate(() => { navigator.canShare = () => false; });
    await mine.overflow('Settings…');
    const download = page.waitForEvent('download');
    await button('Make a backup').click();
    const file = await (await download).path();
    const made = JSON.parse(readFileSync(file, 'utf8')), given = JSON.parse(sampleLibrary());
    assert.equal(made.format, 'Chalk backup');
    assert.deepEqual(made.exercises.map(e => e.name).sort(), given.exercises.map(e => e.name).sort());
    const entries = b => b.exercises.flatMap(e => [...e.entries ?? [], ...(e.machines ?? []).flatMap(m => m.entries ?? [])]).length;
    assert.equal(entries(made), entries(given));
    await mine.close('Done');
  });

  await test('search finds, and offers to create', async () => {
    const { page, button } = mine;
    await page.getByRole('textbox', { name: 'Search or add an exercise' }).fill('press');
    await seen(page.locator('.results'));
    assert.equal(await page.locator('.results .row').count(), 5);
    await mine.shot('search');
    await page.getByRole('textbox', { name: 'Search or add an exercise' }).fill('Dips');
    await button('Create “Dips”').click();
    assert.equal(await page.getByRole('textbox', { name: 'Exercise name' }).inputValue(), 'Dips');
    await page.getByRole('radio', { name: 'Gym machine' }).click();
    await mine.shot('new-gym-machine');
    await mine.close('Cancel');
    await button('Clear search').click();
  });

  await test('groups: arranged, dragged, renamed, reordered, deleted', async () => {
    const { page, button } = mine;
    await mine.overflow('Arrange');
    await mine.shot('arrange');
    await page.getByRole('combobox', { name: 'Group for Bench Press' }).selectOption({ label: 'Push' });
    await seen(page.getByRole('region', { name: /Push/ }).getByText('Bench Press'));
    await button('Done').click();
    // Held and dragged back with a mouse.
    const from = await page.getByRole('region', { name: /Push/ }).getByRole('button', { name: /^Bench Press/ }).boundingBox();
    const to = await page.getByRole('region', { name: /Compound/ }).boundingBox();
    await page.mouse.move(from.x + 40, from.y + 30);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y - 20, { steps: 4 });
    await page.mouse.move(to.x + 60, to.y + 60, { steps: 8 });
    await mine.shot('dragging');
    await page.mouse.up();
    await seen(page.getByRole('region', { name: /Compound/ }).getByText('Bench Press'));
    assert.equal(await page.locator('.detail').count(), 0);

    await mine.overflow('Edit groups…');
    await mine.shot('groups');
    await button(/^Compound, 4 exercises/).click();
    await page.getByRole('textbox', { name: 'Name' }).last().fill('Main');
    await button('Rename', mine.alert()).click();
    await button(/^Move Main/).focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.querySelectorAll('.group-row')[1]?.textContent.includes('Main'));
    const handle = await button(/^Move Pull/).boundingBox();
    await page.mouse.move(handle.x + 10, handle.y + 10);
    await page.mouse.down();
    await page.mouse.move(handle.x + 10, handle.y - 200, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelectorAll('.group-row')[0]?.textContent.includes('Pull'));
    await button('Delete Legs').click();
    await button('Delete', mine.alert()).click();
    await mine.close('Done');
    await seen(page.getByRole('region', { name: /Ungrouped/ }));
    assert.equal(await page.getByRole('region', { name: /Ungrouped/ }).locator('.tile').count(), 3);
  });

  await test('a lift at another machine, named on the way', async () => {
    const { page, button } = mine;
    await button(/^Leg Press, /).click();
    await seen(page.getByText('Plate-loaded'));
    await mine.shot('gym-bound');
    await button('Log').click();
    await page.locator('.machine-caption').click();
    await mine.shot('machine-menu');
    await mine.item('New machine here');
    await page.getByRole('textbox', { name: 'Optional' }).fill('Plate loaded');
    await button('Add', mine.alert()).click();
    await seen(page.locator('.machine-caption', { hasText: 'Plate loaded' }));
    await button('Next').click();
    await mine.type('150');
    await button('Save').click();
    await seen(page.locator('.toast', { hasText: 'Logged' }));
    await page.locator('.qualifier').click();
    await mine.item('Plate loaded');
    await seen(page.locator('.qualifier', { hasText: 'Plate loaded' }));
    await seen(page.getByText('1 entry'));
    await mine.back();
  });

  await test('gyms: made, renamed, a machine moved and merged', async () => {
    const { page, button } = mine;
    await mine.overflow('Riverside', 'New gym…');
    await page.getByRole('textbox', { name: 'Gym name' }).fill('riverside ');
    await seen(page.getByText('You already have a gym called Riverside.'));
    await page.getByRole('textbox', { name: 'Gym name' }).fill('Harbour');
    await mine.shot('new-gym');
    await button('Add').click();
    await gone(page.locator('dialog .sheet'));
    await mine.overflow('Harbour', 'Manage gyms…');
    await mine.shot('gyms');
    await button(/machines\. Shows the machines at Riverside/).click();
    await seen(page.getByRole('heading', { name: 'Riverside' }));
    await mine.shot('machines');
    await page.locator('.row', { hasText: 'Plate loaded' }).click();
    await mine.item('Merge into…');
    await mine.shot('submenu');
    await mine.item('Plate-loaded');
    await mine.shot('merge');
    await button('Merge', mine.alert()).click();
    await gone(page.locator('.row', { hasText: 'Plate loaded' }));
    await page.locator('.row', { hasText: 'Lat Pulldown' }).click();
    await mine.item('Move to another gym…');
    await mine.item('Harbour');
    await gone(page.locator('.row', { hasText: 'Lat Pulldown' }));
    await mine.close('Done');
    await seen(button('1 machine. Shows the machines at Harbour'));
    await mine.close('Done');
    await gone(page.locator('dialog .sheet'));
  });

  await test('an erg, and a machine whose name looks like one elsewhere', async () => {
    const { page, button } = mine;
    await mine.half('Endurance');
    await button('New erg').click();
    await page.keyboard.type('Ski Erg');
    await mine.shot('new-erg');
    assert(await button('Add', mine.sheet()).isDisabled());
    await page.getByRole('combobox', { name: 'Unit' }).selectOption({ index: 2 });
    await mine.close('Add');
    await page.locator('.tile', { hasText: 'Treadmill' }).click();
    await page.locator('.qualifier').click();
    await mine.shot('erg-machines');
    await page.getByRole('group', { name: 'Harbour' }).getByRole('menuitem', { name: 'New machine here' }).click();
    await page.getByRole('textbox', { name: 'Optional' }).fill('Upstair');
    await button('Add', mine.alert()).click();
    await seen(mine.alert().getByText('Same model as Upstairs at Riverside?'));
    await mine.shot('near-match');
    await button('Use Upstairs').click();
    await seen(page.getByText(/^6:00 in Z4 at .* on Upstairs/));
    await mine.shot('nothing-on-machine');
    await mine.back();
    await mine.half('Strength');
  });

  await test('laps: a session is typed, saved, and moves the line', async () => {
    const { page, button } = mine;
    await mine.half('Endurance');
    await mine.shot('endurance-library');
    await page.locator('.tile', { hasText: 'Treadmill' }).click();
    await page.locator('.qualifier').click();
    await page.getByRole('group', { name: 'Riverside' }).getByRole('menuitemradio', { name: 'Upstairs' }).click();
    await page.getByRole('radio', { name: 'Zone 4' }).click();
    await mine.shot('endurance');
    const entries = () => button(/^Entries \d/).innerText();
    const before = await entries();
    await button('Log').click();
    await mine.shot('laps');
    await page.locator('.lap-cell').first().click();
    await mine.type('600');
    await button('Next', mine.sheet()).click();
    await mine.type('14.9');
    await button('Next', mine.sheet()).click();
    await mine.shot('laps-typing');
    // Leaving with something typed asks first.
    await button('Cancel').click();
    await seen(button('Keep typing'));
    await mine.shot('discard');
    await button('Keep typing').click();
    // The incline is carried over, so the heart rate is already next, and three digits of it are all there can be.
    await mine.type('165');
    await mine.type('172');
    await mine.shot('laps-done');
    await button(/^Save/, mine.sheet()).click();
    await gone(page.locator('dialog .sheet'));
    await page.waitForFunction(was => ![...document.querySelectorAll('.fact')].some(f => f.innerText === was), before);
    await button(/^Goal 14.6/).click();
    await mine.shot('endurance-goal');
    await mine.close('Cancel');
    await button(/^Entries \d/).click();
    await mine.shot('erg-history');
    await mine.close('Done');
    await page.getByRole('radio', { name: 'Zone 1, no line yet' }).click();
    await mine.shot('no-line');
    await mine.back();
  });

  await test('the kind changes with what it costs said first, and back', async () => {
    const { page, button } = mine;
    await button(/^Rower, /).click();
    await mine.overflow('Change kind');
    await mine.shot('change-kind');
    await button('Riverside').click();
    await button('Skip').click();
    await seen(page.locator('.qualifier'));
    await mine.overflow('Change kind');
    await mine.shot('change-kind-back');
    await mine.alert().locator('.destructive').click();
    await gone(page.locator('.qualifier'));
    await mine.back();
  });

  await test('units: written numbers are relabelled or converted', async () => {
    const { page, button } = mine;
    await mine.half('Strength');
    await mine.overflow('Settings…');
    await page.getByRole('combobox', { name: 'Weights' }).selectOption('lb');
    await mine.shot('unit-change');
    await button(/^Convert/, mine.alert()).click();
    await button('Convert', mine.alert()).click();
    await gone(page.locator('dialog .sheet'));
    await seen(page.getByText(/\slb/));
    await mine.overflow('Settings…');
    await page.getByRole('combobox', { name: 'Weights' }).selectOption('kg');
    await button(/^Convert/, mine.alert()).click();
    await button('Convert', mine.alert()).click();
    await seen(page.getByText(/\skg/));
  });

  await test('* offline it opens, logs, and syncs when it is back', async () => {
    const { page, button, context } = mine;
    await page.evaluate(() => navigator.serviceWorker.ready);
    await mine.synced();
    await context.setOffline(true);
    await page.reload();
    await seen(button('Log again'));
    await mine.half('Strength');
    await button(/^Back Squat, /).click();
    await button('Log').click();
    await button('Next').click();
    await mine.type('300');
    await button('Save').click();
    await seen(page.locator('.toast', { hasText: 'Logged' }));
    await page.reload();
    await seen(page.locator('.detail-name', { hasText: 'Back Squat' }));
    await mine.back();
    await mine.overflow('Settings…');
    await seen(page.getByText(/Offline · 1 change waiting/));
    await mine.shot('offline');
    await mine.close('Done');
    await context.setOffline(false);
    await mine.synced();
  });

  await test('without a session it keeps logging, and a passkey picks it up again', async () => {
    const { page, button, context } = mine;
    await context.clearCookies();
    await page.reload();
    await seen(page.getByText('Signed out', { exact: true }));
    await mine.shot('signed-out');
    await button(/^Signed out/).click();
    await gone(page.locator('.signed-out'));
    await seen(button('Log again'));
  });

  await test('a second device signs in, sees it all, and what each logs reaches the other', async () => {
    const theirs = await use({}, await mine.passkeys());
    await theirs.button('Sign in with a passkey').click();
    await seen(theirs.button('Log again'));
    await seen(theirs.button(/^Back Squat, .*300 kilograms/));
    await theirs.button(/^Deadlift, /).click();
    await theirs.button('Log').click();
    await theirs.button('Next').click();
    await theirs.type('222.5');
    await theirs.button('Save').click();
    await seen(theirs.page.locator('.toast', { hasText: 'Logged' }));
    await theirs.back();
    await theirs.synced();
    // What brings a phone up to date is being looked at again.
    await mine.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await seen(mine.button(/^Deadlift, .*222.5 kilograms/));
    // Signing out empties the device and closes the session.
    await theirs.overflow('Settings…');
    await theirs.button('Sign out').first().click();
    await theirs.button('Sign out', theirs.alert()).click();
    await seen(theirs.button('Sign in with a passkey'));
    assert.equal(await theirs.page.evaluate(() => fetch('/api/sync', { method: 'POST', body: '{}' }).then(r => r.status)), 401);
  });

  await test('a set forgotten yesterday is logged for yesterday', async () => {
    const { page, button } = mine;
    await button(/^Overhead Press, /).click();
    await button('Log').click();
    const day = page.getByLabel('Day', { exact: true }), yesterday = await page.evaluate(() => {
      const at = new Date();
      at.setDate(at.getDate() - 1);
      return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    });
    await seen(page.locator('.day-picker', { hasText: 'today' }));
    await day.fill(yesterday);
    await seen(page.locator('.day-picker', { hasText: 'yesterday' }));
    await button('Next').click();
    await mine.type('99');
    await mine.shot('another-day');
    await button('Save').click();
    await seen(page.locator('.toast', { hasText: 'Logged' }));
    await page.locator('.fact').first().click();
    await seen(mine.sheet().getByRole('button', { name: /99 kilograms, .*yesterday/ }));
    await mine.close('Done');
    await mine.back();
    await mine.half('Endurance');
    await button(/^Rower, /).click();
    await button('Log').click();
    await seen(page.locator('dialog .sheet .day-picker', { hasText: 'today' }));
    await mine.shot('laps-day');
    await mine.close('Cancel');
    await mine.back();
    await mine.half('Strength');
  });

  await test('a nightly backup is listed, and restored after asking', async () => {
    const { page, button } = mine;
    await mine.synced();
    assert.equal(await page.evaluate(() => fetch('/api/backups/make', { method: 'POST', body: '{}' }).then(r => r.status)), 200);
    await button(/^Leg Curl, /).click();
    await mine.overflow('Delete exercise');
    await button('Delete', mine.alert()).click();
    await gone(page.locator('.detail'));
    await mine.synced();
    await mine.overflow('Settings…');
    await button('Nightly backups').click();
    await mine.shot('nightly-backups');
    await button(/^Today · .*Restores this backup$/, mine.sheet()).first().click();
    await seen(mine.alert().getByText(/^This replaces/));
    await button('Restore', mine.alert()).click();
    await seen(button(/^Leg Curl, /));
    await gone(page.locator('dialog .sheet'));
    // What it replaced was put aside first.
    await mine.synced();
    assert.equal((await page.evaluate(() => fetch('/api/backups', { method: 'POST', body: '{}' }).then(r => r.json()))).backups.length, 3);
  });

  await test('a device is signed out from another', async () => {
    const { page, button } = mine, lost = await use({}, await mine.passkeys());
    await lost.button('Sign in with a passkey').click();
    await seen(lost.button('Log again'));
    await mine.overflow('Settings…');
    await button('Devices').click();
    await seen(page.getByText('this device'));
    await mine.shot('devices');
    await button('Sign out everywhere else').click();
    await button('Sign out', mine.alert()).click();
    await gone(button('Sign out everywhere else'));
    await mine.close('Done');
    await mine.close('Done');
    await lost.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await seen(lost.page.locator('.signed-out'));
  });

  await test('a read-only link is made, answers, and is turned off', async () => {
    const { page, button } = mine;
    await mine.overflow('Settings…');
    await button('Access for Claude').click();
    await button('Make a link').click();
    const link = await page.locator('.row.link').innerText();
    await mine.shot('access');
    const ask = () => fetch(link, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'training_overview' } }) });
    const { exercises } = JSON.parse((await (await ask()).json()).result.content[0].text);
    assert(exercises.some(e => e.name === 'Bench Press' && e.repMaxes[1] > 0));
    await button('Turn off').click();
    await button('Turn off', mine.alert()).click();
    await seen(button('Make a link'));
    assert.equal((await ask()).status, 404);
    await mine.close('Done');
    await mine.close('Done');
  });

  await test('someone is invited, has a record of their own, comes back by a new link, and leaves', async () => {
    const { page, button } = mine;
    const invite = async () => {
      const link = await page.locator('.row.link').innerText();
      await button('Copy message').click();
      const message = await page.evaluate(() => navigator.clipboard.readText());
      assert(message.includes(link) && message.includes('once, within 7 days'));
      return link;
    };
    await mine.context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await mine.overflow('Settings…');
    assert.equal(await button('Delete account…').count(), 0);
    await button('People').click();
    await button('Invite someone…').click();
    await mine.shot('invite-name');
    await page.keyboard.type('Dana');
    await page.keyboard.press('Enter');
    await seen(button(/^Dana\s*invited until/));
    const link = await invite();
    await mine.shot('people');

    // Whoever is signed in isn't thrown out by a link meant for someone else.
    const second = await use({}, await mine.passkeys());
    await second.button('Sign in with a passkey').click();
    await seen(second.button('Log again'));
    await second.page.goto(link);
    await seen(second.page.getByText('This device holds another record'));
    await second.shot('join-elsewhere');
    await second.button('Open Chalk').click();
    await seen(second.button('Log again'));

    const dana = await use();
    // Without a connection the link isn't lost.
    await dana.page.route('**/api/invite', route => route.abort());
    await dana.page.goto(link);
    await seen(dana.page.getByText("Chalk couldn't reach its server. Check your connection, then try again."));
    await dana.page.unroute('**/api/invite');
    await dana.button('Try again').click();
    await seen(dana.page.getByRole('heading', { name: 'Welcome, Dana' }));
    await dana.shot('join');
    await dana.button('Privacy').click();
    await dana.shot('privacy');
    await dana.close('Done');
    await dana.button('Create a passkey').click();
    await seen(dana.page.getByRole('heading', { name: 'Pick your units' }));
    assert.equal(dana.page.url(), `${server.origin}/`);
    await dana.button('Continue').click();
    await dana.button('Add your first exercise').click();
    await dana.page.keyboard.type('Danas Press');
    await dana.close('Add');
    await seen(dana.button(/^Danas Press, Nothing logged yet/));
    assert.equal(await dana.button(/^Bench Press, /).count(), 0);
    await dana.synced();
    await dana.overflow('Settings…');
    assert.equal(await dana.button('People').count(), 0);
    await dana.button('Delete account…').scrollIntoViewIfNeeded();
    await dana.shot('settings-invited');
    await dana.close('Done');
    // The old link again only leads into Chalk.
    await dana.page.goto(link);
    await seen(dana.button(/^Danas Press, /));
    const late = await use();
    await late.page.goto(link);
    await seen(late.page.getByText('This link has been used or has run out. Ask for a new one.'));
    await late.shot('join-over');

    // A lost passkey: a new link into the same record.
    await mine.close('Done');
    await button('People').click();
    await button(/^Dana\s*last used today/).click();
    await mine.shot('person');
    await button('Make a new link', mine.alert()).click();
    await seen(page.getByText('Link for Dana, shown once'));
    await late.page.goto(await invite());
    await late.button('Create a passkey').click();
    await seen(late.button(/^Danas Press, /));

    await dana.overflow('Settings…');
    await dana.button('Delete account…').click();
    await dana.shot('delete-account');
    await dana.button('Delete', dana.alert()).click();
    await seen(dana.button('Sign in with a passkey'));
    await late.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await seen(late.page.locator('.signed-out'));
    await mine.close('Done');
    await button('People').click();
    await seen(button('Invite someone…'));
    assert.equal(await button(/^Dana/).count(), 0);

    // An invite is taken back.
    await button('Invite someone…').click();
    await page.keyboard.type('Kim');
    await button('Make a link', mine.alert()).click();
    await button(/^Kim\s*invited until/).click();
    await button('Remove…', mine.alert()).click();
    await button('Remove', mine.alert()).click();
    await gone(button(/^Kim/));
    await gone(page.locator('.row.link'));
    await mine.close('Done');
    await mine.close('Done');
    await seen(button('Log again'));
  });

  // The files are the server's own, so only the usual way of running it can change one.
  if (!process.env.BUNDLED) await test('a newer version is taken on coming back, but not over a sheet', async () => {
    const { page, button } = mine, file = 'dist/sw.js', kept = readFileSync(file);
    const isNew = () => page.waitForFunction(() => !window.isOld, null, { timeout: 8000 });
    const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    try {
      await page.evaluate(() => { window.isOld = true; });
      await button('Log again').first().click();
      writeFileSync(file, `${kept}\n// newer`);
      const taken = page.evaluate(() => new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true })));
      for (const start = Date.now(); Date.now() - start < 8000;) {
        await comeBack();
        if (await Promise.race([taken.then(() => true), page.waitForTimeout(500).then(() => false)])) break;
      }
      await taken;
      assert.equal(await page.evaluate(() => window.isOld), true);
      await mine.close('Cancel');
      await comeBack();
      await isNew();
      await seen(button('Log again'));
    } finally {
      writeFileSync(file, kept);
    }
  });

  if (process.env.BUNDLED) await test('the files arrive as they were squeezed, and whole for who takes them otherwise', async () => {
    for (const [ways, vary] of [['gzip, br', 'accept-encoding'], ['identity', null]]) {
      const response = await fetch(server.origin, { headers: { 'accept-encoding': ways } });
      assert.equal(response.headers.get('vary'), vary);
      assert.equal(await response.text(), readFileSync('dist/index.html', 'utf8'));
    }
  });
  await test('an exercise is deleted, and its address leads home', async () => {
    const { page, button } = mine;
    await button(/^Overhead Press, /).click();
    const address = page.url();
    await mine.overflow('Rename…');
    await page.getByRole('textbox', { name: 'Name' }).fill('Press');
    await button('Rename', mine.alert()).click();
    await seen(page.locator('.detail-name', { hasText: /^Press$/ }));
    await mine.overflow('Delete exercise');
    await mine.shot('delete');
    await button('Delete', mine.alert()).click();
    await gone(page.locator('.detail'));
    await page.goto(address);
    await seen(button('Log again'));
    assert.equal(new URL(page.url()).pathname, '/');
  });

  await test('a phone on its side keeps the page upright', async () => {
    const { page, button } = mine, upright = page.viewportSize(), { width, height } = upright;
    const things = {
      library: button('Log again'), menu: page.getByRole('menuitem', { name: 'Settings…' }), sheet: button('Done'),
    };
    // Lying with its top to the left, what was at the top is at the left, as far in as before.
    const staysPut = async thing => {
      await page.waitForTimeout(250);
      const before = await thing.boundingBox();
      await page.setViewportSize({ width: height, height: width });
      await page.locator('[data-turned=left]').waitFor({ state: 'attached' });
      await page.waitForTimeout(50);
      const { x, y, ...size } = await thing.boundingBox();
      const now = { x: width - y - size.height, y: x, width: size.height, height: size.width };
      for (const side in now) assert.ok(Math.abs(now[side] - before[side]) < 1, `${side} ${now[side]}, not ${before[side]}`);
    };
    const standUp = async () => {
      await page.setViewportSize(upright);
      await page.locator('html:not([data-turned])').waitFor({ state: 'attached' });
    };
    await staysPut(things.library);
    await button('More').first().click();
    await page.waitForTimeout(250);
    const lying = await things.menu.boundingBox();
    await standUp();
    await page.waitForTimeout(50);
    const standing = await things.menu.boundingBox();
    assert.ok(Math.abs(width - lying.y - lying.height - standing.x) < 1, 'an open menu stays by its button');
    await staysPut(things.menu);
    await things.menu.click();
    await seen(things.sheet);
    await standUp();
    await staysPut(things.sheet);
    await things.sheet.click();
    await gone(things.sheet);
    await standUp();
  });

  await test('dark, and on a computer', async () => {
    const { page, button } = mine;
    await page.emulateMedia({ colorScheme: 'dark' });
    await mine.shot('dark-library');
    await button(/^Bench Press, .*(ago|day)$/).click();
    await mine.shot('dark-detail');
    await button('Log').click();
    await mine.shot('dark-log');
    await mine.close('Cancel');
    await mine.back();
    const desk = await use({ viewport: { width: 1280, height: 860 }, isMobile: false, hasTouch: false }, await mine.passkeys());
    await desk.button('Sign in with a passkey').click();
    await seen(desk.button('Log again'));
    // The one logged last stands beside the library, then whichever is opened, and the way back is the browser's.
    const beside = name => seen(desk.page.locator('.detail .detail-name', { hasText: name }));
    const last = await desk.page.locator('.resume-name').innerText();
    await beside(last);
    assert.equal(new URL(desk.page.url()).pathname, '/');
    await seen(desk.page.locator('.tile[aria-current]', { hasText: last }));
    await desk.shot('desktop');
    await desk.page.locator('.tile', { hasText: 'Bench Press' }).click();
    await beside('Bench Press');
    await desk.half('Endurance');
    await beside('Treadmill');
    await desk.shot('desktop-endurance');
    await desk.half('Strength');
    await beside(last);
    await desk.page.locator('.tile', { hasText: 'Bench Press' }).click();
    await desk.button('Log', desk.page.locator('.detail')).click();
    await desk.close('Cancel');
    // Made narrow it is a phone's one screen, and the library is behind.
    await desk.page.setViewportSize({ width: 600, height: 860 });
    await seen(desk.page.locator('.library[inert]'));
    await desk.button('Back').click();
    await gone(desk.page.locator('.detail'));
    await desk.page.setViewportSize({ width: 1280, height: 860 });
    await seen(desk.page.locator('.detail'));
    await desk.button('More').first().click();
    await desk.shot('desktop-menu');
    await desk.item('Settings…');
    await desk.shot('desktop-sheet');
    // A click beside a sheet closes it, as does Escape.
    await desk.page.mouse.click(40, 400);
    await gone(desk.page.locator('dialog .sheet'));
  });

  await test('nothing went wrong on the way', async () => {
    const expected = /401|403|410|ERR_INTERNET_DISCONNECTED|ERR_FAILED|Failed to load resource/;
    assert.deepEqual(open.flatMap(d => d.problems).filter(p => !expected.test(p)), []);
  });
} catch (error) {
  console.error(error.message);
} finally {
  await browser.close();
  server.stop();
}
console.log(failed.length ? `\n${failed.length} failed` : '\nAll passed');
process.exit(failed.length ? 1 : 0);
