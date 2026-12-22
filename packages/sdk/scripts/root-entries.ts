import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * After tsc: `auth.js`, `sign-in.js`, ... next to package.json, for bundlers
 * and TypeScript settings that ignore `exports`. Which ones: the `files` of
 * package.json. Made by the build, never committed.
 */
const root = join(__dirname, '..');
const { files } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { files: string[] };

files
  .flatMap((f) => /^([a-z-]+)\.js$/.exec(f)?.[1] ?? [])
  .forEach((name) => {
    writeFileSync(join(root, `${name}.js`), `module.exports = require('./dist/${name}.js');\n`);
    writeFileSync(join(root, `${name}.d.ts`), `export * from './dist/${name}';\n`);
  });
