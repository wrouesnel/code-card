Use README.md to understand the program's intent and structure.

The product is a single self-contained HTML page. `src/index.html` and `src/codecard.js` are the
source; `npm run build` inlines and minifies them into `dist/`. Keep it that way: no frameworks,
no runtime dependencies, no network requests from the page, and keep `src/index.html` openable
directly from `file://`.

Keep the dependency list short. esbuild (for minifying) is the only dependency; tests use Node's
built-in `node:test`. Don't add a package for something a few lines of code can do.

## Build commands

Run from the repository root, with the Node.js version in `.nvmrc`.

* `npm ci` - install the dependencies.
* `npm test` - run the tests.
* `npm run build` - build `dist/code-card.html`, `dist/code-card.unminified.html` and
  `dist/site/index.html` (the GitHub Pages demo, with the banner from `src/hosted-banner.html`).

CI runs `npm test` and `npm run build`, which must pass.

## Compatibility

Encoded card tables must stay identical to those of the original Python implementation, which is
why `codecard.js` reproduces CPython's Mersenne Twister. Don't change how `semiRandomTable`
consumes random numbers. `test/testdata/vectors.json` holds the Python implementation's output,
made by `test/testdata/generate_vectors.py`; never edit it by hand or regenerate it from
`codecard.js`.
