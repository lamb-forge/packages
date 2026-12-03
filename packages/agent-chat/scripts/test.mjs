// The tests import the element, so they are bundled like the package
// (lit subpaths, decorators) and run with node:test.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { build } from 'esbuild';

import { common } from './esbuild-common.mjs';

const files = readdirSync('test').filter((f) => f.endsWith('.test.ts'));
await build({
  ...common,
  entryPoints: files.map((f) => `test/${f}`),
  outdir: '.test-out',
  format: 'cjs',
  platform: 'node',
  external: ['happy-dom', 'rxjs', 'rxjs/operators', '@lambforge/agents'],
});
const run = spawnSync(
  process.execPath,
  ['--enable-source-maps', '--test', ...files.map((f) => `.test-out/${f.replace(/\.ts$/, '.js')}`)],
  { stdio: 'inherit' },
);
process.exit(run.status ?? 1);
