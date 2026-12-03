// @rxdi/lit-html requires lit subpaths without ".js" (lit-html/directive),
// which lit's package "exports" only list with the extension - map them.
export const litSubpaths = {
  name: 'lit-subpaths',
  setup(b) {
    b.onResolve({ filter: /^(lit-html|lit-element|@lit\/reactive-element)\/[^.]+$/ }, (a) =>
      b.resolve(`${a.path}.js`, { resolveDir: a.resolveDir, kind: a.kind }),
    );
  },
};

// CommonJS dependencies (@rxdi/redux-store, @rhtml/renderer) require('rxjs'):
// give them rxjs's ES build too, so the bundle holds ONE rxjs, not the
// CommonJS build next to the ES one.
export const oneRxjs = {
  name: 'one-rxjs',
  setup(b) {
    b.onResolve({ filter: /^rxjs(\/operators)?$/ }, (a) =>
      a.kind === 'require-call' && !a.pluginData
        ? b.resolve(a.path, { resolveDir: a.resolveDir, kind: 'import-statement', pluginData: 1 })
        : undefined,
    );
  },
};

export const common = {
  bundle: true,
  target: 'es2020',
  sourcemap: true,
  logLevel: 'warning',
  plugins: [litSubpaths, oneRxjs],
  // lit's legacy decorators + class fields (as in gql-fission)
  tsconfigRaw: {
    compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false },
  },
};
