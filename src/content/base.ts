/**
 * Base content script functionality shared across all platforms
 */

import { Router, getRouter } from './router.js';
import type { BlockDecision, ExtensionMessage, ExtensionResponse, PlatformId, SelectorConfig, StorageSchema } from '../shared/types.js';
import { havePlatformSettingsChanged } from '../shared/platform-settings.js';
import { buildRedirectUrl } from '../shared/rules.js';

/**
 * Send a message to the background script
 */
export async function sendMessage<T>(message: ExtensionMessage): Promise<ExtensionResponse<T>> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response: ExtensionResponse<T>) => {
      if (chrome.runtime.lastError) {
        resolve({ success: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(response || { success: false, error: 'No response' });
    });
  });
}

/**
 * Check if current URL should be blocked
 */
export async function checkCurrentUrl(): Promise<BlockDecision> {
  const response = await sendMessage<BlockDecision>({
    type: 'CHECK_URL',
    payload: window.location.href,
  });

  if (response.success && response.data) {
    return response.data;
  }

  return { shouldBlock: false, mode: 'allow' };
}

/**
 * Hide all elements matching a selector config
 */
export function hideAllElements(selectorConfig: SelectorConfig): number {
  let hiddenCount = 0;

  // Try primary selector
  const primaries = document.querySelectorAll(selectorConfig.primary);
  primaries.forEach((el) => {
    (el as HTMLElement).style.display = 'none';
    hiddenCount++;
  });

  if (hiddenCount > 0) {
    return hiddenCount;
  }

  // Try fallback selectors
  for (const fallback of selectorConfig.fallbacks) {
    const elements = document.querySelectorAll(fallback);
    elements.forEach((el) => {
      (el as HTMLElement).style.display = 'none';
      hiddenCount++;
    });

    if (hiddenCount > 0) {
      console.log(`[IntentionalBrowsing] Used fallback selector for ${selectorConfig.description}`);
      return hiddenCount;
    }
  }

  return hiddenCount;
}

/**
 * Set up a MutationObserver to continuously hide elements with debouncing
 */
export function observeAndHide(
  selectorConfigs: SelectorConfig[],
  container: Element = document.body
): MutationObserver {
  let scheduled = false;

  const hideElements = () => {
    scheduled = false;
    for (const config of selectorConfigs) {
      hideAllElements(config);
    }
  };

  const observer = new MutationObserver(() => {
    // Debounce using requestAnimationFrame
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(hideElements);
    }
  });

  observer.observe(container, {
    childList: true,
    subtree: true,
  });

  // Initial pass
  for (const config of selectorConfigs) {
    hideAllElements(config);
  }

  return observer;
}

/**
 * Base class for platform content scripts
 */
export abstract class PlatformContentScript {
  protected router: Router;
  protected observer: MutationObserver | null = null;
  protected platformId: PlatformId;
  private settingsRevision = 0;
  private destroyed = false;

  constructor(platformId: PlatformId) {
    this.platformId = platformId;
    this.router = getRouter();
    chrome.storage.onChanged.addListener(this.handleStorageChange);
  }

  private handleStorageChange = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void => {
    const configChange = changes.config;
    if (areaName !== 'local' || !configChange) {
      return;
    }

    const previousConfig = configChange.oldValue as StorageSchema | undefined;
    const nextConfig = configChange.newValue as StorageSchema | undefined;
    if (havePlatformSettingsChanged(this.platformId, previousConfig, nextConfig)) {
      const revision = ++this.settingsRevision;
      void sendMessage({ type: 'SYNC_CONFIG' }).then((response) => {
        if (this.destroyed || revision !== this.settingsRevision) return;
        if (response.success) {
          window.location.reload();
        } else {
          console.error('[IntentionalBrowsing] Settings synchronization failed:', response.error);
        }
      }).catch(console.error);
    }
  };

  /**
   * Initialize the content script
   */
  async init(): Promise<void> {
    console.log(`[IntentionalBrowsing] Initializing ${this.platformId} content script`);

    // Initialize router
    this.router.init();

    // In-page navigation makes no request, so request rules never see it.
    // Listen before the first check, or a click made during that check is missed.
    this.router.onLocationChange(() => void this.applyCurrentDecision());

    // Request rules also miss pages that a site's own service worker serves,
    // and pages that load before the background script is ready.
    if (await this.applyCurrentDecision(true)) return;

    // Set up continuous soft blocking with MutationObserver
    this.setupObserver();
  }

  /**
   * Check the current address and apply its block. Returns whether a redirect started.
   */
  private async applyCurrentDecision(isPageLoad = false): Promise<boolean> {
    const url = window.location.href;
    const decision = await checkCurrentUrl();
    if (window.location.href !== url) return false; // A later navigation has its own check.
    if (this.redirectHardBlock(decision, isPageLoad)) return true;
    if (decision.shouldBlock && decision.mode === 'soft') this.applySoftBlocks();
    return false;
  }

  /**
   * Leave a hard-blocked page. Returns whether a redirect started.
   */
  private redirectHardBlock(decision: BlockDecision, isPageLoad: boolean): boolean {
    if (!decision.shouldBlock || decision.mode !== 'hard' || !decision.redirectUrl) return false;
    // The Firefox (MV2) background already redirects in-page navigation.
    if (!isPageLoad && chrome.runtime.getManifest().manifest_version !== 3) return false;
    this.router.redirect(buildRedirectUrl(window.location.href, decision.redirectUrl));
    return true;
  }

  /**
   * Apply soft blocks (DOM hiding)
   */
  protected abstract applySoftBlocks(): void;

  /**
   * Set up MutationObserver for continuous soft blocking
   */
  protected abstract setupObserver(): void;

  /**
   * Clean up
   */
  destroy(): void {
    this.destroyed = true;
    this.router.destroy();
    chrome.storage.onChanged.removeListener(this.handleStorageChange);
    if (this.observer) {
      this.observer.disconnect();
    }
  }
}
