import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_STORAGE } from '../../src/shared/config.js';

type Redirect = { redirectUrl: string } | undefined;
let beforeRequest: ((details: { url: string }) => Redirect | Promise<Redirect>) | undefined;
let historyUpdated: ((details: { tabId: number; frameId: number; url: string }) => Promise<void>) | undefined;
let finishLoading: () => void;
const update = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  beforeRequest = historyUpdated = undefined;
  update.mockReset();
  const event = () => ({ addListener: vi.fn() });
  const loaded = new Promise<void>(resolve => { finishLoading = resolve; });
  vi.stubGlobal('chrome', {
    runtime: { id: 'test', getURL: (path: string) => `extension://test/${path}`, onMessage: event() },
    storage: {
      local: { get: async () => { await loaded; return { config: structuredClone(DEFAULT_STORAGE) }; }, set: async () => {} },
      onChanged: event(),
    },
    webRequest: { onBeforeRequest: { addListener: (handler: typeof beforeRequest) => { beforeRequest = handler; } } },
    webNavigation: { onHistoryStateUpdated: { addListener: (handler: typeof historyUpdated) => { historyUpdated = handler; } } },
    tabs: { update },
  });
  await import('../../src/mv2/background.js');
});

afterEach(() => vi.unstubAllGlobals());

it('holds and blocks a feed request that arrives before settings have loaded', async () => {
  expect(beforeRequest).toBeDefined();
  const result = beforeRequest!({ url: 'https://x.com/home' });
  finishLoading();
  expect((await result)?.redirectUrl).toContain('ui/blocked.html');
  expect((await beforeRequest!({ url: 'https://x.com/messages' }))).toBeUndefined();
});

it('replaces the feed in the tab history after an in-page navigation', async () => {
  finishLoading();
  await vi.waitFor(() => expect(historyUpdated).toBeDefined());
  await historyUpdated!({ tabId: 7, frameId: 0, url: 'https://x.com/home' });
  expect(update).toHaveBeenCalledWith(7, { url: expect.stringContaining('ui/blocked.html'), loadReplace: true });
});
