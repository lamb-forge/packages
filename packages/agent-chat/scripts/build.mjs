// npm entries (ESM + CJS: the rhtml / lit / store stack bundled in;
// @lambforge/agents and rxjs stay dependencies) and the script-tag build
// (one minified file with everything; registers the element and mounts it
// from the script's data-* attributes).
import { build } from 'esbuild';

import { common } from './esbuild-common.mjs';

const external = ['@lambforge/agents', 'rxjs', 'rxjs/operators'];

await Promise.all([
  build({ ...common, entryPoints: ['src/index.ts'], format: 'esm', outfile: 'dist/index.mjs', external, platform: 'browser' }),
  build({ ...common, entryPoints: ['src/index.ts'], format: 'cjs', outfile: 'dist/index.cjs', external, platform: 'browser' }),
  build({
    ...common,
    entryPoints: ['src/auto.ts'],
    format: 'iife',
    outfile: 'dist/agent-chat.js',
    minify: true,
    platform: 'browser',
    legalComments: 'none',
    // the SDK from source (ES modules), so rxjs is tree-shaken
    alias: { '@lambforge/agents': '../agents/src/index.ts' },
  }),
]);
