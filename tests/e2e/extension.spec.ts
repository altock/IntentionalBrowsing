import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * E2E tests for the Intentional Browsing Chrome extension.
 *
 * These tests verify:
 * - Extension loads successfully in Chrome
 * - Blocked URLs (twitter.com) redirect to the extension's blocked page
 * - Allowed URLs (twitter.com/messages) work without interference
 * - Extension popup opens and displays correctly
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const extensionPath = path.resolve(__dirname, '../../dist/chrome');

// Helper to get extension ID from the service worker
async function getExtensionId(context: BrowserContext): Promise<string> {
  // Wait a moment for extension to initialize
  await new Promise(resolve => setTimeout(resolve, 1000));

  // Check existing service workers
  let workers = context.serviceWorkers();

  // If no workers yet, wait for one to appear
  if (workers.length === 0) {
    // Create a page to trigger extension activation
    const page = await context.newPage();
    await page.goto('about:blank');
    await page.waitForTimeout(1000);
    await page.close();

    workers = context.serviceWorkers();
  }

  // Still no workers, wait for the event
  if (workers.length === 0) {
    try {
      const worker = await context.waitForEvent('serviceworker', { timeout: 10000 });
      workers = [worker];
    } catch {
      // Fallback: workers might not be detectable, but extension could still work
      console.log('No service workers detected, continuing with tests...');
    }
  }

  // Extract extension ID from service worker URL
  for (const worker of workers) {
    const url = worker.url();
    const match = url.match(/chrome-extension:\/\/([a-z]+)/);
    if (match) {
      return match[1];
    }
  }

  // If we can't find the extension ID, return empty string
  // Tests will handle this gracefully
  return '';
}

// Create a persistent browser context with the extension loaded
async function createExtensionContext(): Promise<BrowserContext> {
  // Chrome extensions require a persistent context (not incognito)
  // and must be run in headed mode (not headless)
  const context = await chromium.launchPersistentContext('', {
    headless: false,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      // Disable various Chrome features that may interfere with testing
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-default-apps',
      '--disable-popup-blocking',
      '--disable-translate',
      '--disable-sync',
      '--disable-background-timer-throttling',
      // Allow running without sandbox in CI environments
      ...(process.env.CI ? ['--no-sandbox', '--disable-setuid-sandbox'] : []),
    ],
    viewport: { width: 1280, height: 720 },
  });

  return context;
}

/**
 * Navigate to a URL with retry logic for flaky network connections.
 * Twitter/X sometimes aborts connections or closes pages unexpectedly.
 */
async function safeNavigate(page: Page, url: string): Promise<void> {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  } catch {
    // If navigation was aborted (common with Twitter), wait and continue
    // The page might still be usable
    await page.waitForTimeout(2000);
  }
}

/**
 * Check whether a URL is this extension's blocked page.
 */
function isBlockedExtensionPage(url: string, extensionId: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'chrome-extension:' &&
      parsed.host === extensionId &&
      parsed.pathname === '/ui/blocked.html';
  } catch {
    return false;
  }
}

test.describe('Intentional Browsing Extension', () => {
  let context: BrowserContext;
  let extensionId: string;

  test.beforeAll(async () => {
    context = await createExtensionContext();
    extensionId = await getExtensionId(context);

    if (extensionId) {
      console.log(`Extension loaded with ID: ${extensionId}`);
    } else {
      console.log('Extension ID not detected, popup tests may be skipped');
    }
  });

  test.afterAll(async () => {
    if (context) {
      await context.close();
    }
  });

  test('extension loads and redirects work', async () => {
    // This is a combined test to verify extension is working
    // by checking that twitter.com redirects to the blocked page.
    const page = await context.newPage();

    // Navigate to twitter.com (blocked by extension rules)
    // The extension should redirect to its blocked page.
    await safeNavigate(page, 'https://twitter.com/');

    // Wait for potential redirect
    await page.waitForTimeout(3000);

    // Verify we were redirected to the extension's blocked page.
    const url = page.url();
    expect(isBlockedExtensionPage(url, extensionId)).toBe(true);

    await page.close();
  });

  test('twitter.com/home redirects to the blocked page', async () => {
    const page = await context.newPage();

    // Navigate to twitter.com/home (blocked by extension rules)
    await safeNavigate(page, 'https://twitter.com/home');

    // Wait for potential redirect
    await page.waitForTimeout(3000);

    // Verify we were redirected to the extension's blocked page.
    const url = page.url();
    expect(isBlockedExtensionPage(url, extensionId)).toBe(true);

    await page.close();
  });

  test('extension popup opens and displays UI', async () => {
    // Skip if we couldn't detect extension ID
    test.skip(!extensionId, 'Extension ID not available for popup test');

    // Open the extension popup
    const popupUrl = `chrome-extension://${extensionId}/ui/popup.html`;
    const page = await context.newPage();
    await page.goto(popupUrl);

    // Wait for popup content to load
    await page.waitForSelector('.popup', { timeout: 5000 });

    // Verify popup title is present
    const title = await page.locator('.title').textContent();
    expect(title).toBe('Intentional Browsing');

    // Verify global toggle exists (the checkbox may be visually hidden but should exist in DOM)
    const globalToggle = page.locator('#global-enabled');
    await expect(globalToggle).toHaveCount(1);

    // Verify the enabled platform controls render from stored configuration.
    const platformToggles = page.locator('.platform-toggle');
    await expect(platformToggles).toHaveCount(7);

    // Verify platforms section exists
    const platforms = page.locator('#platforms');
    await expect(platforms).toBeVisible();

    await page.close();
  });

  test('extension popup global toggle is functional', async () => {
    // Skip if we couldn't detect extension ID
    test.skip(!extensionId, 'Extension ID not available for popup test');

    const popupUrl = `chrome-extension://${extensionId}/ui/popup.html`;
    const page = await context.newPage();
    await page.goto(popupUrl);

    await page.waitForSelector('.popup', { timeout: 5000 });

    // Get the global toggle (checkbox input)
    const globalToggle = page.locator('#global-enabled');

    // Check initial state (should be checked/enabled by default)
    const initialState = await globalToggle.isChecked();
    expect(initialState).toBe(true);

    // Click on the toggle's label/slider instead of the hidden checkbox
    // The toggle slider is the visible clickable element
    const toggleLabel = page.locator('.global-toggle');
    await toggleLabel.click();
    await page.waitForTimeout(500);

    // Verify it's now unchecked
    const newState = await globalToggle.isChecked();
    expect(newState).toBe(false);

    // Toggle back on for subsequent tests
    await toggleLabel.click();
    await page.waitForTimeout(500);

    // Verify it's back to checked
    const restoredState = await globalToggle.isChecked();
    expect(restoredState).toBe(true);

    await page.close();
  });

  test('popup setting changes update an already-open soft-blocked page', async () => {
    test.skip(!extensionId, 'Extension ID not available for popup test');

    await context.route('https://www.youtube.com/**', async route => {
      await route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html><body>
          <input aria-label="Search">
          <ytd-rich-grid-renderer><div>Recommendation feed</div></ytd-rich-grid-renderer>
        </body></html>`,
      });
    });

    const youtubePage = await context.newPage();
    const popupPage = await context.newPage();

    try {
      await youtubePage.goto('https://www.youtube.com/');
      const feed = youtubePage.locator('ytd-rich-grid-renderer');
      await expect(feed).toBeHidden({ timeout: 5000 });

      await popupPage.goto(`chrome-extension://${extensionId}/ui/popup.html`);
      const youtubeToggle = popupPage.locator(
        '.platform[data-platform="youtube"] input[type="checkbox"]'
      );
      await expect(youtubeToggle).toBeChecked();

      await popupPage.locator(
        '.platform[data-platform="youtube"] .platform-toggle'
      ).click();
      await expect(feed).toBeVisible({ timeout: 5000 });

      await popupPage.locator(
        '.platform[data-platform="youtube"] .platform-toggle'
      ).click();
      await expect(feed).toBeHidden({ timeout: 5000 });
    } finally {
      await popupPage.close();
      await youtubePage.close();
      await context.unroute('https://www.youtube.com/**');
    }
  });
  test('YouTube navigation and delayed rule synchronization preserve blocking', async () => {
    expect(extensionId).toBeTruthy();
    const worker = context.serviceWorkers()[0];
    const popup = await context.newPage();
    const page = await context.newPage();
    await context.route('https://www.youtube.com/**', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body><main></main><aside id="related">Recommendations</aside></body></html>',
    }));
    await popup.goto(`chrome-extension://${extensionId}/ui/popup.html`);
    const originalConfig = await popup.evaluate(async () => {
      const response = await chrome.runtime.sendMessage({ type: 'GET_CONFIG' });
      return response.data;
    });
    try {
      await page.goto('https://www.youtube.com/watch?v=initial');
      // Hidden watch-page recommendations confirm that content-script initialization finished.
      await expect(page.locator('#related')).toBeHidden();
      for (let visit = 0; visit < 2; visit++) {
        await page.evaluate(() => {
          history.pushState({}, '', '/');
          document.dispatchEvent(new Event('yt-navigate-finish'));
        });
        await page.evaluate(() => {
          document.querySelector('main')!.innerHTML = '<ytd-rich-grid-renderer>Home feed</ytd-rich-grid-renderer>';
        });
        await expect(page.locator('ytd-rich-grid-renderer')).toBeHidden();
        await page.evaluate(() => {
          history.pushState({}, '', '/watch?v=next');
          document.dispatchEvent(new Event('yt-navigate-finish'));
          document.querySelector('main')!.innerHTML = '<ytd-rich-grid-renderer>Watch grid</ytd-rich-grid-renderer>';
        });
        // Cross two animation frames to let any stale observer callback run.
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await expect(page.locator('ytd-rich-grid-renderer')).toBeVisible();
      }
      await popup.evaluate(async () => {
        await chrome.runtime.sendMessage({ type: 'UPDATE_CONFIG', payload: {
          kind: 'platform-enabled', platformId: 'youtube', enabled: false,
        } });
        await chrome.runtime.sendMessage({ type: 'UPDATE_CONFIG', payload: {
          kind: 'platform-redirect-target', platformId: 'youtube', redirectTarget: 'blocked',
        } });
      });
      await popup.reload();
      await page.goto('https://www.youtube.com/');
      const timeOrigin = await page.evaluate(() => performance.timeOrigin);
      await worker.evaluate(() => {
        const state = globalThis as any;
        state.originalUpdateRules = chrome.declarativeNetRequest.updateDynamicRules.bind(chrome.declarativeNetRequest);
        chrome.declarativeNetRequest.updateDynamicRules = async options => {
          await new Promise(resolve => { state.releaseRules = resolve; });
          return state.originalUpdateRules(options);
        };
      });
      await popup.locator('.platform[data-platform="youtube"] .platform-toggle').click();
      await expect.poll(() => worker.evaluate(() => typeof (globalThis as any).releaseRules)).toBe('function');
      // Give the content script time to receive storage.onChanged while rule application is held.
      await page.waitForTimeout(200);
      expect(page.url()).toBe('https://www.youtube.com/');
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
      await worker.evaluate(() => {
        const state = globalThis as any;
        chrome.declarativeNetRequest.updateDynamicRules = state.originalUpdateRules;
        state.releaseRules();
        delete state.releaseRules;
      });
      await expect(page).toHaveURL(`chrome-extension://${extensionId}/ui/blocked.html`);
    } finally {
      await worker.evaluate(() => {
        const state = globalThis as any;
        if (state.originalUpdateRules) chrome.declarativeNetRequest.updateDynamicRules = state.originalUpdateRules;
        state.releaseRules?.();
        delete state.originalUpdateRules;
        delete state.releaseRules;
      });
      await page.close();
      await popup.evaluate(async config => {
        const response = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', payload: config });
        if (!response.success) throw new Error(response.error);
      }, originalConfig);
      await popup.close();
      await context.unroute('https://www.youtube.com/**');
    }
  });

  test('alternative redirects respect disabled surfaces and nested Reddit feeds', async () => {
    const popup = await context.newPage();
    const page = await context.newPage();
    const destination = 'https://example.org/intentional-review';
    await context.route('https://example.org/**', route => route.fulfill({
      contentType: 'text/html', body: '<h1>Alternative page</h1>',
    }));
    const sourceFixture = (route: import('@playwright/test').Route) => route.fulfill({
      contentType: 'text/html', body: '<h1>Allowed surface</h1><aside id="related">Recommendations</aside>',
    });
    await context.route('https://www.youtube.com/**', sourceFixture);
    await context.route('https://www.reddit.com/**', sourceFixture);
    await popup.goto(`chrome-extension://${extensionId}/ui/popup.html`);
    const originalConfig = await popup.evaluate(async () => (await chrome.runtime.sendMessage({ type: 'GET_CONFIG' })).data);
    try {
      for (const [platformId, source, setting] of [
        ['youtube', 'https://www.youtube.com/shorts/abc', 'shorts'],
        ['reddit', 'https://www.reddit.com/home/nested?sort=top', 'home'],
        ['reddit', 'https://www.reddit.com/all/nested', 'all'],
      ]) {
        for (const enabled of [true, false, true]) {
          await popup.evaluate(async ({ platformId, setting, enabled, destination }) => {
            const config = (await chrome.runtime.sendMessage({ type: 'GET_CONFIG' })).data;
            config.platforms[platformId].enabled = true;
            config.platforms[platformId].redirectTarget = 'custom';
            config.platforms[platformId].customSettings = { alternativeUrl: destination };
            config.platforms[platformId].hardBlocks[setting] = enabled;
            const response = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', payload: config });
            if (!response.success) throw new Error(response.error);
          }, { platformId, setting, enabled, destination });
          await page.goto(source).catch(error => {
            if (!/ERR_ABORTED|interrupted/.test(String(error))) throw error;
          });
          await expect(page).toHaveURL(enabled ? destination : source);
          await expect(page.locator('h1')).toHaveText(enabled ? 'Alternative page' : 'Allowed surface');
        }
      }
    } finally {
      await page.close();
      await popup.evaluate(async config => {
        const response = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', payload: config });
        if (!response.success) throw new Error(response.error);
      }, originalConfig);
      await popup.close();
      await context.unroute('https://example.org/**');
      await context.unroute('https://www.youtube.com/**', sourceFixture);
      await context.unroute('https://www.reddit.com/**', sourceFixture);
    }
  });

  test.describe('blocking on fixture pages', () => {
    // Stand-in pages, so these tests never depend on the live sites.
    const siteHosts = /^https:\/\/(?:www\.)?(?:twitter|x|reddit|youtube|instagram|facebook|linkedin|tiktok)\.com\//;
    const siteFixture = (route: import('@playwright/test').Route) => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><title>Site</title><h1>Site page</h1>',
    });
    const blockedPage = () => `chrome-extension://${extensionId}/ui/blocked.html`;
    const withoutQuery = (url: string) => url.split('?')[0];
    let popup: Page;
    let originalConfig: unknown;

    async function configure(platformId: string, settings: object): Promise<void> {
      await popup.evaluate(async ({ platformId, settings }) => {
        const config = (await chrome.runtime.sendMessage({ type: 'GET_CONFIG' })).data;
        Object.assign(config.platforms[platformId], settings);
        const response = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', payload: config });
        if (!response.success) throw new Error(response.error);
      }, { platformId, settings });
    }

    async function visit(url: string): Promise<string> {
      const page = await context.newPage();
      try {
        await page.goto(url).catch(error => {
          if (!/ERR_ABORTED|interrupted/.test(String(error))) throw error;
        });
        await page.waitForLoadState();
        return withoutQuery(page.url());
      } finally {
        await page.close();
      }
    }

    test.beforeEach(async () => {
      expect(extensionId).toBeTruthy();
      await context.route(siteHosts, siteFixture);
      popup = await context.newPage();
      await popup.goto(`chrome-extension://${extensionId}/ui/popup.html`);
      originalConfig = await popup.evaluate(async () =>
        (await chrome.runtime.sendMessage({ type: 'GET_CONFIG' })).data);
    });

    test.afterEach(async () => {
      await popup.evaluate(async config => {
        const response = await chrome.runtime.sendMessage({ type: 'SET_CONFIG', payload: config });
        if (!response.success) throw new Error(response.error);
      }, originalConfig);
      await popup.close();
      await context.unroute(siteHosts, siteFixture);
    });

    // The site's own script changes the address, so no new page request is made.
    for (const [start, feed, destination] of [
      ['https://x.com/messages', '/home', 'blocked'],
      ['https://www.reddit.com/r/test/', '/r/popular/', 'blocked'],
      ['https://www.reddit.com/r/test/', '/', 'blocked'],
      ['https://www.reddit.com/r/test/', '/r/Popular/', 'blocked'],
      ['https://www.instagram.com/direct/inbox/', '/explore/', 'https://www.instagram.com/direct/inbox/'],
      ['https://www.instagram.com/p/abc/', '/', 'https://www.instagram.com/direct/inbox/'],
      ['https://www.youtube.com/watch?v=first', '/shorts/abc', 'https://www.youtube.com/watch'],
      ['https://www.youtube.com/watch?v=first', '/feed/trending', 'https://www.youtube.com/feed/subscriptions'],
    ]) {
      test(`in-page navigation from ${start} to ${feed} is blocked`, async () => {
        const page = await context.newPage();
        try {
          await page.goto(start);
          await page.evaluate(path => history.pushState({}, '', path), feed);
          await expect.poll(() => withoutQuery(page.url()))
            .toBe(destination === 'blocked' ? blockedPage() : destination);
        } finally {
          await page.close();
        }
      });
    }

    test('Back returns to the page before a blocked in-page navigation', async () => {
      const page = await context.newPage();
      try {
        await page.goto('https://x.com/messages');
        await page.evaluate(() => history.pushState({}, '', '/home'));
        await expect.poll(() => withoutQuery(page.url())).toBe(blockedPage());
        await page.goBack();
        await expect(page).toHaveURL('https://x.com/messages');
      } finally {
        await page.close();
      }
    });

    test('in-page navigation is left alone on allowed pages and disabled sites', async () => {
      const page = await context.newPage();
      try {
        await page.goto('https://x.com/messages');
        await page.evaluate(() => history.pushState({}, '', '/notifications'));
        await page.waitForTimeout(500);
        expect(page.url()).toBe('https://x.com/notifications');

        await configure('reddit', { enabled: false });
        await page.goto('https://www.reddit.com/r/test/');
        await page.evaluate(() => history.pushState({}, '', '/r/popular/'));
        await page.waitForTimeout(500);
        expect(page.url()).toBe('https://www.reddit.com/r/popular/');
      } finally {
        await page.close();
      }
    });

    for (const [platformId, url] of [
      ['instagram', 'https://www.instagram.com/explore/'],
      ['instagram', 'https://www.instagram.com/reels/abc/'],
      ['facebook', 'https://www.facebook.com/watch'],
      ['facebook', 'https://www.facebook.com/reels/'],
      ['youtube', 'https://www.youtube.com/shorts/abc'],
      ['youtube', 'https://www.youtube.com/feed/trending'],
    ]) {
      test(`Block page is used for ${url}`, async () => {
        await configure(platformId, { enabled: true, redirectTarget: 'blocked' });
        expect(await visit(url)).toBe(blockedPage());
      });
    }

    for (const [url, destination] of [
      ['https://www.tiktok.com/', 'blocked'],
      ['https://www.tiktok.com/foryou', 'blocked'],
      ['https://www.tiktok.com/following', 'blocked'],
      ['https://www.tiktok.com/tag/cats', 'blocked'],
      ['https://www.youtube.com/feed/trending', 'https://www.youtube.com/feed/subscriptions'],
      ['https://www.youtube.com/feed/explore', 'https://www.youtube.com/feed/subscriptions'],
    ]) {
      test(`default settings block ${url}`, async () => {
        expect(await visit(url)).toBe(destination === 'blocked' ? blockedPage() : destination);
      });
    }

    /** Open an address and return the full address it ends on, query included. */
    async function finalUrl(url: string): Promise<string> {
      const page = await context.newPage();
      try {
        await page.goto(url).catch(error => {
          if (!/ERR_ABORTED|interrupted/.test(String(error))) throw error;
        });
        await page.waitForLoadState();
        return page.url();
      } finally {
        await page.close();
      }
    }

    // Video IDs are case-sensitive, so these use capitals, digits, and both symbols.
    const shortLinks = [
      ['https://www.youtube.com/shorts/aB3_x-Yz9Qk', 'https://www.youtube.com/watch?v=aB3_x-Yz9Qk'],
      ['https://www.youtube.com/shorts/aB3_x-Yz9Qk/', 'https://www.youtube.com/watch?v=aB3_x-Yz9Qk'],
      ['https://www.youtube.com/shorts/aB3_x-Yz9Qk?si=share&feature=x', 'https://www.youtube.com/watch?v=aB3_x-Yz9Qk'],
      ['https://youtube.com/shorts/aB3_x-Yz9Qk', 'https://youtube.com/watch?v=aB3_x-Yz9Qk'],
      ['https://www.youtube.com/shorts', 'https://www.youtube.com/feed/subscriptions'],
      ['https://www.youtube.com/shorts/', 'https://www.youtube.com/feed/subscriptions'],
    ];

    test('direct links to Shorts open in the video player', async () => {
      for (const [url, destination] of shortLinks) {
        expect(await finalUrl(url), url).toBe(destination);
      }
    });

    test('direct links to Shorts open before the settings have loaded', async () => {
      // Only the packaged rules apply until the service worker adds the dynamic ones.
      await popup.evaluate(async () => {
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: rules.map(rule => rule.id) });
      });
      try {
        for (const [url, destination] of shortLinks) {
          expect(await finalUrl(url), url).toBe(destination);
        }
      } finally {
        // A changed setting makes the service worker write the dynamic rules again.
        await configure('reddit', { enabled: false });
      }
    });

    test('direct links to Shorts follow the redirect option the user picked', async () => {
      const short = 'https://www.youtube.com/shorts/aB3_x-Yz9Qk';
      await configure('youtube', { redirectTarget: '/feed/subscriptions' });
      expect(await visit(short)).toBe('https://www.youtube.com/feed/subscriptions');
      await configure('youtube', { redirectTarget: 'blocked' });
      expect(await visit(short)).toBe(blockedPage());
    });

    for (const redirectTarget of ['blocked', '/inbox', 'custom']) {
      test(`TikTok direct links open with the ${redirectTarget} option`, async () => {
        await configure('tiktok', {
          enabled: true, redirectTarget, customSettings: { alternativeUrl: 'https://example.com/read' },
        });
        for (const path of ['/@someone', '/@someone/video/1', '/@someone/photo/1', '/t/ZTabc123/']) {
          const url = `https://www.tiktok.com${path}`;
          expect(await visit(url)).toBe(url);
        }
      });
    }

    test('leaving a TikTok video for the feed in-page is blocked', async () => {
      const page = await context.newPage();
      try {
        await page.goto('https://www.tiktok.com/@someone/video/1');
        await page.evaluate(() => history.pushState({}, '', '/foryou'));
        await expect.poll(() => withoutQuery(page.url())).toBe(blockedPage());
      } finally {
        await page.close();
      }
    });

    test('YouTube home shows the message that replaces the feed', async () => {
      const page = await context.newPage();
      const home = (route: import('@playwright/test').Route) => route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><main><ytd-rich-grid-renderer><div id="contents" class="ytd-rich-grid-renderer">Feed</div></ytd-rich-grid-renderer></main>',
      });
      await context.route('https://www.youtube.com/', home);
      try {
        await page.goto('https://www.youtube.com/');
        await expect(page.locator('ytd-rich-grid-renderer')).toBeHidden();
        await expect(page.getByText('Homepage recommendations hidden.')).toBeVisible();
      } finally {
        await page.close();
        await context.unroute('https://www.youtube.com/', home);
      }
    });

    for (const path of ['/explore', '/messages', '/someone', '/someone/status/1']) {
      test(`twitter.com${path} stays open`, async () => {
        const url = `https://twitter.com${path}`;
        expect(await visit(url)).toBe(url);
      });
    }

    test.describe('LinkedIn', () => {
      const site = 'https://www.linkedin.com';
      const alternativeUrl = 'https://example.com/read';
      const openPaths = [
        '/feed/update/urn:li:activity:123/', '/posts/someone_topic-activity-123', '/in/someone/', '/messaging/thread/abc/',
        '/jobs/', '/notifications/', '/search/results/all/', '/company/example/', '/login',
      ];
      const openFeedInPage = async (page: Page) => {
        await page.goto(`${site}/jobs/`);
        await page.evaluate(() => history.pushState({}, '', '/feed/'));
      };

      test.beforeEach(() => context.route('https://example.com/**', siteFixture));
      test.afterEach(() => context.unroute('https://example.com/**', siteFixture));

      test('is off by default', async () => {
        expect(await visit(`${site}/feed/`)).toBe(`${site}/feed/`);
      });

      for (const [redirectTarget, destination] of [
        ['blocked', 'blocked'], ['/messaging/', `${site}/messaging/`], ['custom', alternativeUrl],
      ]) {
        test(`the ${redirectTarget} option blocks the feed and nothing else`, async () => {
          await configure('linkedin', { enabled: true, redirectTarget, customSettings: { alternativeUrl } });
          const expected = destination === 'blocked' ? blockedPage() : destination;
          for (const path of ['/', '/feed/', '/feed/foryou/']) {
            expect(await visit(site + path), path).toBe(expected);
          }
          for (const path of openPaths) {
            expect(await visit(site + path), path).toBe(site + path);
          }
          const page = await context.newPage();
          try {
            await openFeedInPage(page);
            await expect.poll(() => withoutQuery(page.url())).toBe(expected);
          } finally {
            await page.close();
          }
        });
      }

      test('the popup switch applies to a feed that is already open', async () => {
        const page = await context.newPage();
        const row = popup.locator('.platform[data-platform="linkedin"]');
        try {
          await openFeedInPage(page);
          await expect(row.locator('input[type="checkbox"]')).not.toBeChecked();
          await page.waitForTimeout(500);
          expect(page.url()).toBe(`${site}/feed/`);
          await row.locator('.platform-toggle').click();
          await expect(page).toHaveURL(`${site}/messaging/`);
        } finally {
          await page.close();
        }
      });
    });

    test('the TikTok Messages option reaches messages and sign-in but blocks the rest', async () => {
      await configure('tiktok', { enabled: true, redirectTarget: '/inbox' });
      expect(await visit('https://www.tiktok.com/foryou')).toBe('https://www.tiktok.com/inbox');
      for (const allowed of ['https://www.tiktok.com/inbox', 'https://www.tiktok.com/messages', 'https://www.tiktok.com/login/phone']) {
        expect(await visit(allowed)).toBe(allowed);
      }
    });
  });

});
