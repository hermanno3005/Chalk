/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * Writes `sw.js` with the name of every file Chalk needs without a connection, so a change to any of them is
 * a new version. The icons are not among them: only the system reads those, when Chalk is put on the home screen.
 */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const version = createHash('sha256');
      const kept = readdirSync('public').filter(file => !file.startsWith('_')).sort();
      for (const file of kept) version.update(readFileSync(`public/${file}`));
      const template = readFileSync('src/sw.js', 'utf8');
      const files = ['/', ...Object.keys(bundle).filter(f => f !== 'index.html').map(f => `/${f}`), ...kept.filter(f => !f.endsWith('.png')).map(f => `/${f}`)];
      version.update(template).update(readFileSync('index.html')).update(files.join());
      this.emitFile({
        type: 'asset', fileName: 'sw.js',
        source: template.replace('FILES', JSON.stringify(files)).replace('VERSION', version.digest('hex').slice(0, 12)),
      });
    },
  };
}

export default defineConfig({
  plugins: [serviceWorker()],
  build: { target: 'es2022', sourcemap: false },
  test: { environment: 'node', include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'], env: { TZ: 'Europe/Berlin' } },
});
