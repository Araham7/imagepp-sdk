# Contributing

Thanks for helping! Issues and pull requests are welcome.

- **JavaScript only** (ES modules, no TypeScript, no build step). Document public functions with
  JSDoc comments so editors can show hints. Format with `npm run format`.
- No runtime dependencies besides our own packages (`@imagepp/js`); Node built-ins are fine.
- Every change to signing must keep `test-vectors/signing.json` passing. If the server's signing
  changes, regenerate the vectors with `tools/gen-vectors.cc` (see the comment in it) — never edit them by hand.
- Add tests next to the code (`packages/*/test/*.test.js`, `node --test`). Tests that need a server
  read `IMAGEPP_BIN` and `IMAGEPP_FIXTURES` and are skipped without them.
- C++: C++20, `cpp/tests/client.test.cc`.

```bash
npm install && npm test
IMAGEPP_BIN=../imagepp/build/imagepp IMAGEPP_FIXTURES=../imagepp/tests/fixtures npm test
```

Branch from `main` (`feat/…`, `fix/…`), keep commits focused, update CHANGELOG.md under Unreleased.
By contributing you agree your work is released under the MIT license.
