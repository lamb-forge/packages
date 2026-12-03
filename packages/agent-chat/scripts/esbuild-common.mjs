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

export const common = {
  bundle: true,
  target: 'es2020',
  sourcemap: true,
  logLevel: 'warning',
  plugins: [litSubpaths],
  // lit's legacy decorators + class fields (as in gql-fission)
  tsconfigRaw: {
    compilerOptions: { experimentalDecorators: true, useDefineForClassFields: false },
  },
};
