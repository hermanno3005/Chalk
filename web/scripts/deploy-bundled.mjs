// Deploys Chalk with the page's files inside the worker, instead of as static assets.
//
// Wrangler uploads static assets with a short-lived key of their own. In a Claude cloud session the
// Cloudflare token is put on every request on its way out, over that key, so the upload is refused.
// The worker itself goes up with the token. `npm run deploy` is the usual way, and replaces this one.
//
// `--dry-run` and `--dev` do what they say; other arguments go to wrangler.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

const out = '.wrangler/bundled', args = process.argv.slice(2);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter(f => f.isFile() && f.name !== '_headers').map(f => `${f.parentPath}/${f.name}`.slice('dist/'.length)).sort();
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** The rules of `_headers`: a path, then its headers indented under it. */
const rules = [];
for (const line of readFileSync('dist/_headers', 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#'))) {
  if (!/^\s/.test(line)) rules.push({ path: line.trim(), headers: [] });
  else rules.at(-1).headers.push([line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]);
}
const headersOf = address => rules
  .filter(({ path }) => (path.endsWith('*') ? address.startsWith(path.slice(0, -1)) : address === path)).flatMap(r => r.headers);

const imports = [], entries = [];
files.forEach((file, i) => {
  const type = types[extname(file)];
  if (!type) throw new Error(`No content type is known for ${file}.`);
  copyFileSync(`dist/${file}`, `${out}/${i}.asset`);
  imports.push(`import file${i} from './${i}.asset';`);
  // Squeezed once, as small as it goes, instead of quickly for everyone who asks. A picture already is.
  const isText = type !== 'image/png';
  if (isText) {
    writeFileSync(`${out}/${i}.br.asset`, brotliCompressSync(readFileSync(`dist/${file}`), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }));
    imports.push(`import small${i} from './${i}.br.asset';`);
  }
  const address = file === 'index.html' ? '/' : `/${file}`;
  const headers = Object.fromEntries([
    ['content-type', type], ['cache-control', 'public, max-age=0, must-revalidate'],
    ['etag', `"${createHash('sha256').update(readFileSync(`dist/${file}`)).digest('hex').slice(0, 32)}"`],
    ...headersOf(address).map(([name, value]) => [name.toLowerCase(), value]),
  ]);
  entries.push(`  ${JSON.stringify(address)}: { body: file${i}, ${isText ? `small: small${i}, ` : ''}headers: ${JSON.stringify(headers)} },`);
});
writeFileSync(`${out}/index.js`, `${imports.join('\n')}
import worker from '../../worker/index.ts';

const files = {
${entries.join('\n')}
};
const ASSETS = {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
    // Every address that is no file is the page itself.
    const path = new URL(request.url).pathname, { body, small, headers } = Object.hasOwn(files, path) ? files[path] : files['/'];
    const isKnown = (request.headers.get('if-none-match') ?? '').includes(headers.etag);
    if (isKnown || request.method === 'HEAD') return new Response(null, { status: isKnown ? 304 : 200, headers });
    // Cloudflare rewrites the header itself, and says here what the browser takes.
    const takes = request.cf?.clientAcceptEncoding ?? request.headers.get('accept-encoding') ?? '';
    if (!small || !takes.split(',').some(way => way.trim() === 'br')) return new Response(body, { headers });
    return new Response(small, { headers: { ...headers, 'content-encoding': 'br', vary: 'accept-encoding' }, encodeBody: 'manual' });
  },
};
export default { ...worker, fetch: (request, env, context) => worker.fetch(request, { ...env, ASSETS }, context) };
`);

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
delete config.assets;
delete config.$schema;
config.main = 'index.js';
config.rules = [{ type: 'Data', globs: ['**/*.asset'], fallthrough: true }];
for (const database of config.d1_databases) database.migrations_dir = '../../migrations';
writeFileSync(`${out}/wrangler.json`, JSON.stringify(config, null, 2));

const run = command =>
  spawnSync('node_modules/.bin/wrangler', [...command, '--config', `${out}/wrangler.json`], { stdio: 'inherit' }).status;
const wrangler = (...command) => {
  const status = run(command);
  if (status !== 0) process.exit(status ?? 1);
};
const migrate = ['d1', 'migrations', 'apply', 'chalk', '--remote'], isReal = !args.includes('--dry-run');
if (args.includes('--dev')) wrangler('dev', ...args.filter(a => a !== '--dev'));
else {
  // The new version may need its tables. The very first deploy is what makes the database, so there this one fails.
  if (isReal) run(migrate);
  wrangler('deploy', ...args);
  if (isReal) wrangler(...migrate);
}
