# Popup presentation tests

Run from this directory with Node.js 20+:

```sh
npm ci
npx playwright-core install chromium
npm test
```

To use an existing Chromium executable, set `CHROME_BIN` to its path instead of installing one.

The suite loads the real popup markup and stylesheet in a fresh browser context with a synthetic status and menu callback. It does not install the extension, load its background or popup controller, or access profile data. Check both themes, three viewport sizes, keyboard navigation, focus and replacement/expiry of messages here; these tests do not cover the extension's data operations.
