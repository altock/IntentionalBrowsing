# Intentional Browsing

**Block the feed. Keep the signal. Visit on purpose.**

A browser extension that blocks algorithmic feeds and keeps the parts you use on purpose: messages, search, subscriptions, and direct links.

## Install

- **Chrome**: [Chrome Web Store](https://chromewebstore.google.com/detail/intentional-browsing/dbkagbdbogiggfankjpgknndkkgkplnb)
- **Firefox**: [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/intentional-browsing-ext/)

To run your own build, see [Load a local build](#load-a-local-build).

## What it does

| Site | Blocked | Still open | Blocked visits go to |
|------|---------|------------|----------------------|
| X / Twitter | Home feed | Messages, notifications, Explore, search, lists, profiles, posts | Block page |
| Reddit | Home, Popular, r/all | Subreddits, comments, search, profiles | Block page |
| YouTube | Home feed, Shorts tab, Trending, Explore | Subscriptions, videos, search, channels, playlists | Subscriptions; the home page stays open with its feed hidden |
| Instagram | Home feed, Explore, Reels tab | Messages, profiles, posts, stories | Messages |
| Facebook (off by default) | Home feed, stories, Watch, Reels | Messages, groups, events, Marketplace, profiles | Messages; the home page stays open with its feed hidden |
| LinkedIn (off by default) | Home feed | Messages, notifications, jobs, search, profiles, company pages, posts | Messages |
| TikTok | For You, Following, Explore, and everything else | Direct links to profiles, videos, and photos; sign-in | Block page |

On YouTube, the extension also hides recommendations, end cards, and Shorts shelves, and turns off autoplay. A Short opens in the normal video player, whether you select it inside YouTube or follow a direct link. If you choose another redirect option for YouTube, direct links to Shorts go there instead.

On LinkedIn, the extension blocks the whole feed page instead of hiding the feed inside it. Links to single posts still open.

## Settings

Select the extension icon to open the popup. You can:

- Turn all blocking on or off, or turn it on or off for one site.
- Choose where blocked visits to a site go, such as the block page, your messages, or your subscriptions.
- On X, open the **Following** tab, or a list that you choose, instead of the home feed.

To send blocked visits to a page of your own:

1. In the site's **Redirect to** menu, select **Alternative page**.
2. Enter a full `https://` or `http://` address.
3. Select **Save page**.

Each site can have its own page. The page can't be a blocked feed. Until you save an address, the extension shows the block page. To remove a saved page, clear the address and select **Save page** again.

## Develop

You need Node.js 20 or later.

```bash
npm ci
npm run build        # Build both browsers into dist/
npm run build:watch  # Rebuild scripts when a source file changes
```

- `dist/chrome/`: Manifest V3, for Chrome and Edge
- `dist/firefox/`: Manifest V2, for Firefox 147 or later

### Load a local build

In Chrome:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Turn off the store version, so that only one copy runs.
3. Select **Load unpacked**, and then select `dist/chrome`.

After you rebuild, select the reload icon on the extension's card, and then reload any open tabs.

In Firefox, open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and then select `dist/firefox/manifest.json`. Firefox removes it when you quit.

### Test

```bash
npm test                  # Unit and integration tests
npm run lint              # ESLint
npm run test:e2e          # Chrome browser tests; build first
npm run test:e2e:firefox  # Firefox browser tests; build first
```

Before you run browser tests for the first time, run `npx playwright install chromium firefox`.

## How it works

- **Whole pages** are blocked before they load. Chrome uses `declarativeNetRequest` rules, and Firefox uses `webRequest`.
- **Parts of a page**, such as the YouTube home feed, are hidden by a content script.
- **In-page navigation**, when a site changes the address without loading a page, is caught by the Navigation API in Chrome and `webNavigation` in Firefox.

For the code layout, see [AGENTS.md](AGENTS.md). For the story behind the project, see [sam.md](sam.md).

## Privacy

The extension collects no data and has no analytics. Everything stays on your device. See the [privacy policy](https://altock.github.io/IntentionalBrowsing/privacy.html).

## License

[MIT](LICENSE)
