/**
 * LinkedIn Content Script
 *
 * LinkedIn uses hard blocks handled by background script.
 * This handles SPA navigation detection.
 */

import { PlatformContentScript } from '../base.js';

class LinkedInContentScript extends PlatformContentScript {
  constructor() {
    super('linkedin');
  }

  protected applySoftBlocks(): void {
    // LinkedIn uses hard blocks only
  }

  protected setupObserver(): void {
    // No soft blocks to observe
  }
}

const script = new LinkedInContentScript();
script.init().catch(console.error);
