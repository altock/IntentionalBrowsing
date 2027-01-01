# Intentional Browsing

**Block the feed. Keep the signal. Visit on purpose.**

A browser extension that blocks algorithmic feeds while preserving the features you actually use—DMs, search, subscriptions, and direct links.

## What it does

| Platform | Blocked | Allowed |
|----------|---------|---------|
| X/Twitter | Home feed, For You | Messages, notifications, profiles, individual tweets |
| Reddit | Home, Popular, r/all | Subreddits, comments, search, user profiles |
| YouTube | Home, Shorts, Trending | Subscriptions, watch pages, search, channels |
| Instagram | Feed, Explore, Reels | DMs, profiles, individual posts |
| Facebook | Feed, Watch, Reels | Messages, groups, events, marketplace |
| LinkedIn | Feed | Messages, jobs, profiles |
| TikTok | For You, Following, Explore, and other feeds | Direct links to profiles, videos, and photos |

## Install

- **Chrome**: [Chrome Web Store](https://chrome.google.com/webstore/detail/intentional-browsing) (pending)
- **Firefox**: Coming soon

Or load unpacked from `dist/chrome` or `dist/firefox` after building.

## Alternative pages

Open the extension popup, choose **Alternative page** in a site's redirect menu, enter a full `https://` or `http://` address, and select **Save page**. Blocked visits to that site go there automatically. Each site can have its own destination.

Choose another redirect option to stop using the alternative page. Destinations cannot be blocked feeds. Until an address is saved, the extension shows its block page.

## Build

```bash
npm install
npm run build        # Build both Chrome and Firefox
npm run build:watch  # Watch mode
```

Output:
- `dist/chrome/` — Manifest V3 (Chrome, Edge)
- `dist/firefox/` — Manifest V2 (Firefox)

## Test

```bash
npm test             # Unit and integration tests (Vitest)
npm run test:e2e     # E2E tests (Playwright); run npm run build first
npm run lint         # ESLint
```

## How it works

**Hard blocks**: Navigation-level blocking via `declarativeNetRequest` (Chrome) or `webNavigation` (Firefox). Redirects to a blocked page or safe destination (e.g., YouTube → Subscriptions).

**Soft blocks**: DOM hiding via content scripts with MutationObserver for dynamic content.

**SPA detection**: Content scripts use the Navigation API to catch in-app route changes in Chrome. Firefox uses `webNavigation`.

## Privacy

No data collection. No analytics. Everything stays local. See [Privacy Policy](https://altock.github.io/IntentionalBrowsing/privacy.html).

## License

MIT
