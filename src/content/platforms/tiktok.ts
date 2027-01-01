/**
 * TikTok Content Script
 *
 * TikTok feeds are hard blocked. Direct links to profiles and videos stay open.
 * This handles SPA navigation detection.
 */

import { PlatformContentScript } from '../base.js';

class TikTokContentScript extends PlatformContentScript {
  constructor() {
    super('tiktok');
  }

  protected applySoftBlocks(): void {
    // TikTok has hard blocks only
  }

  protected setupObserver(): void {
    // No soft blocks to observe
  }
}

const script = new TikTokContentScript();
script.init().catch(console.error);
