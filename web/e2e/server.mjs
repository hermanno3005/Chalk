// `wrangler dev` over a database of its own, and phones to use it from.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = await import('playwright').catch(() => ({ default: require('playwright') })).then(m => m.default ?? m);

let copies = 0;
export const setupCode = 'correct-horse-battery-staple';

export async function serve(port = 8799) {
  const state = mkdtempSync(join(tmpdir(), 'chalk-e2e-'));
  const wrangler = 'node_modules/.bin/wrangler', env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
  const migrated = spawnSync(wrangler, ['d1', 'migrations', 'apply', 'chalk', '--local', '--persist-to', state], { env, encoding: 'utf8' });
  if (migrated.status !== 0) throw new Error(migrated.stdout + migrated.stderr);
  const origin = `http://localhost:${port}`;
  // BUNDLED=1 runs it as `npm run deploy:bundled` puts it online.
  const [command, ...first] = process.env.BUNDLED ? ['node', 'scripts/deploy-bundled.mjs', '--dev'] : [wrangler, 'dev'];
  const server = spawn(command, [
    ...first, '--port', String(port), '--host', `localhost:${port}`, '--persist-to', state, '--var', `SETUP_CODE:${setupCode}`, '--show-interactive-dev-session=false',
  ], { env, detached: true });
  let log = '';
  server.stdout.on('data', d => { log += d; });
  server.stderr.on('data', d => { log += d; });
  for (let tries = 0; ; tries++) {
    if (await fetch(origin).then(r => r.ok, () => false)) break;
    if (tries > 120 || server.exitCode !== null) throw new Error(`The server didn't start.\n${log}`);
    await new Promise(done => setTimeout(done, 250));
  }
  return {
    origin, log: () => log,
    stop() { try { process.kill(-server.pid); } catch {} rmSync(state, { recursive: true, force: true }); },
  };
}

export const phone = { viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, locale: 'en-GB', timezoneId: 'Europe/Berlin' };

/** A browser of its own, with a passkey store that answers as Face ID would. */
export async function device(browser, origin, options = {}, credentials = []) {
  const context = await browser.newContext({ ...phone, ...options });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', error => problems.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()); });
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  for (const credential of credentials) await cdp.send('WebAuthn.addCredential', { authenticatorId, credential });
  await page.goto(origin);
  return {
    context, page, problems,
    /** As another device of the same person holds them; their counter runs on past every use so far. */
    passkeys: async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials
      .map(credential => ({ ...credential, signCount: credential.signCount + 100 * ++copies })),
  };
}
export const launch = () => chromium.launch();
