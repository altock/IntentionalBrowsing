# Project Notes

- `npm run lint` uses `eslint.config.js` (ESLint 9) and covers the source, the tests, and the build scripts.

- `playwright-webextext` asks for Playwright 1.26 exactly. Without the `overrides` entry in `package.json`, `npm install` and `npm ci` fail with `ERESOLVE`. Keep the entry while that package is a dependency.

- `npm run test:e2e` tests what is in `dist/`. Run `npm run build` first. It also replaces the tracked files in `playwright-report/` and `test-results/`; to keep them, pass `--reporter=list --output=<another folder>`.

- The popup renders changes before a save finishes. Do not rebuild unchanged controls when the background confirms the save. This can discard text entered immediately after selecting a redirect option.

- Firefox browser tests can fail during startup on macOS with `sandbox_extension_issue_file_to_process` errors. Do not count a startup failure or fixture timeout as a passed extension test.

- To disable an MV3 surface, override its static redirect with an allow rule. Omitting a custom redirect does not disable lower-priority static rules. Keep shared Reddit patterns aligned with the nested routes in its static rules.

- Content scripts run in an isolated world. Patching `history.pushState` there never sees the page's own calls, so Chrome missed all in-page navigation. `Router` uses the Navigation API for this. Test it with a `history.pushState` call from the page, not from the extension.

- `PLATFORM_RULES` in `src/shared/config.ts` is the only list of blocked pages for Chrome's dynamic rules. If a redirect option points inside a blocked area, add the pages it needs to `openPaths`, or the redirect loops.

- In Firefox, register `webRequest` listeners before any `await` and return a promise while settings load. Otherwise a feed that opens while the extension starts is never blocked. `tabs.update` needs `loadReplace: true`, or Back returns to the block page.

- Browser tests must use stand-in pages (`context.route`), not the live sites. x.com refuses test browsers.
