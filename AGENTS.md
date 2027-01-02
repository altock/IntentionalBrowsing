# Project guide

This file is the guide for coding agents. Codex reads it directly, and `CLAUDE.md` imports it for Claude Code.

Intentional Browsing is a browser extension that blocks algorithmic feeds and keeps messages, search, subscriptions, and direct links. It supports Chrome (Manifest V3) and Firefox (Manifest V2).

## Commands

```bash
npm run build             # Build dist/chrome and dist/firefox
npm run build:watch       # Rebuild scripts on change
npm test                  # Unit and integration tests (Vitest)
npm run test:watch        # Vitest in watch mode
npm run test:e2e          # Playwright, Chrome
npm run test:e2e:firefox  # Playwright, Firefox
npm run test:all          # Everything
npm run lint              # ESLint
npm run clean             # Remove dist/
```

To run one test file, use `npx vitest run tests/unit/rules.test.ts`.

## Code layout

```
src/
├── mv3/                    # Chrome
│   ├── background.ts       # Service worker: settings and rule updates
│   ├── block-rules.ts      # Builds Chrome's dynamic rules
│   └── rules/              # Packaged rules, used until the dynamic rules are ready
├── mv2/background.ts       # Firefox: request and navigation listeners
├── content/
│   ├── base.ts             # PlatformContentScript, messaging, hiding helpers
│   ├── router.ts           # Detects in-page navigation
│   └── platforms/          # One content script for each site
├── shared/
│   ├── config.ts           # Defaults, URL rules, selectors, redirect options
│   ├── rules.ts            # URL matching and block decisions
│   ├── config-updates.ts   # Applies one settings change from the popup
│   ├── platform-settings.ts # Setting checks and X list paths
│   ├── rule-sync.ts        # Runs rule updates one at a time
│   ├── storage.ts          # Storage wrapper
│   └── types.ts
└── ui/                     # Popup and block page
```

## How blocking works

- **Hard block:** the page never loads. The background script redirects it to the block page, a page on the same site, or the user's alternative page.
- **Soft block:** the page loads, and a content script hides parts of it. A `MutationObserver` catches content that arrives later.

In Chrome, `block-rules.ts` turns `PLATFORM_RULES` and the user's settings into dynamic `declarativeNetRequest` rules. In Firefox, `webRequest` redirects page loads and `webNavigation` handles in-page navigation. Both use the same rules from `src/shared/config.ts`.

URL patterns in `config.ts`:

- `/home` matches exactly.
- `/user/*` matches one segment: `/user/john`, but not `/user/john/posts`.
- `/explore/**` matches any depth, including `/explore`.

Each site's settings have three parts: `hardBlocks`, `softBlocks`, and `redirectTarget`. A redirect target is `blocked`, `feed-block`, `following-tab`, `custom`, or a path such as `/feed/subscriptions`.

## Add a site

1. In `src/shared/types.ts`, add the site to `PlatformId`.
2. In `src/shared/config.ts`, add its defaults, URL rules, selectors, and redirect options.
3. In `src/content/platforms/`, add a content script, and list it in `esbuild.config.js` for both browsers.
4. In both manifests, add the site's addresses and its content script. In the Chrome manifest, also add its rules file.
5. In `src/mv3/rules/`, add the rules file, and register its ID in `src/mv3/background.ts`.
6. In `src/mv2/background.ts`, add the site to the request patterns and the navigation filter.
7. In `src/ui/popup.ts`, add its name, icon, and position.

## Documentation

- `README.md`: for users and contributors.
- `SOURCE_README.md`: build steps that go into the source package for Mozilla, as its `README.md`.
- `sam.md`: the project's story, design principles, and lessons. Update its changelog with each release.
- `docs/`: the public website and privacy policy. GitHub Pages publishes it from `main`.

## Lessons

- `npm run lint` uses `eslint.config.js` (ESLint 9) and covers the source, the tests, and the build scripts.
- Start one visible test Chrome at a time. Several that start at the same moment can hang at launch on macOS (Playwright 1.66.1, Chrome for Testing 161), and the test then reports a `beforeAll` timeout. Keep `workers: 1`.
- After a Playwright update, run `npx playwright install chromium firefox`. Keep `playwright-webextext` at 0.0.5 or later: 0.0.3 pins Playwright 1.26, and `npm install` and `npm ci` then fail with `ERESOLVE`.
- `npm run test:e2e` tests what is in `dist/`. Run `npm run build` first. It also replaces the tracked files in `playwright-report/` and `test-results/`; to keep them, pass `--reporter=list --output=<another folder>`.
- The popup renders changes before a save finishes. Do not rebuild unchanged controls when the background confirms the save. This can discard text entered immediately after selecting a redirect option.
- Firefox browser tests can fail during startup on macOS with `sandbox_extension_issue_file_to_process` errors. Do not count a startup failure or fixture timeout as a passed extension test.
- To disable an MV3 surface, override its static redirect with an allow rule. Omitting a custom redirect does not disable lower-priority static rules. Keep shared Reddit patterns aligned with the nested routes in its static rules.
- Content scripts run in an isolated world. Patching `history.pushState` there never sees the page's own calls, so Chrome missed all in-page navigation. `Router` uses the Navigation API for this. Test it with a `history.pushState` call from the page, not from the extension.
- `PLATFORM_RULES` in `src/shared/config.ts` is the only list of blocked pages for Chrome's dynamic rules. If a redirect option points inside a blocked area, add the pages it needs to `openPaths`, or the redirect loops.
- In Firefox, register `webRequest` listeners before any `await` and return a promise while settings load. Otherwise a feed that opens while the extension starts is never blocked. `tabs.update` needs `loadReplace: true`, or Back returns to the block page.
- Browser tests must use stand-in pages (`context.route`), not the live sites. x.com refuses test browsers.
- If you remove a redirect option, map its stored value to a new one in `migrateSchema`. Every install saves the defaults, so the old value is in use even where nobody picked it, and the popup would show a different option from the one that applies.
- LinkedIn opens `/feed/` and then moves to `/feed/foryou/` inside the page (seen 2027-01-01). Block `/feed/**`, and keep `/feed/update/**` open before it in the list, because those are single posts.
