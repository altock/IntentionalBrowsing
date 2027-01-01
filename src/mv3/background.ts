/**
 * Background Service Worker (MV3)
 *
 * Manages declarativeNetRequest rules and handles messages from popup/content scripts.
 */

import { getBlockRules } from './block-rules.js';
import { Storage } from '../shared/storage.js';
import { applyConfigUpdate } from '../shared/config-updates.js';
import { createQueuedConfigSync } from '../shared/rule-sync.js';
import { getBlockDecision } from '../shared/rules.js';
import type { ConfigUpdate, ExtensionMessage, ExtensionResponse, PlatformId, StorageSchema } from '../shared/types.js';

/**
 * Rule IDs for declarativeNetRequest
 */
const RULE_SET_IDS: Record<PlatformId, string> = {
  twitter: 'twitter_rules',
  reddit: 'reddit_rules',
  youtube: 'youtube_rules',
  instagram: 'instagram_rules',
  facebook: 'facebook_rules',
  linkedin: 'linkedin_rules',
  tiktok: 'tiktok_rules',
};

/**
 * Initialize the extension
 */
async function init(): Promise<void> {
  console.log('[IntentionalBrowsing] Initializing...');

  // Load config and sync rule states
  const config = await Storage.load();
  await queueRuleStateSync();

  console.log('[IntentionalBrowsing] Initialized with config:', config.globalEnabled ? 'enabled' : 'disabled');
}

function initializeWithLogging(): void {
  void init().catch((error) => {
    console.error('[IntentionalBrowsing] Initialization failed:', error);
  });
}

/**
 * Sync declarativeNetRequest rule states with config
 */
function getRuleFingerprint(config: StorageSchema): string {
  return JSON.stringify({
    globalEnabled: config.globalEnabled,
    platforms: Object.fromEntries(
      (Object.keys(config.platforms) as PlatformId[]).map((platformId) => [
        platformId,
        {
          enabled: config.platforms[platformId].enabled,
          redirectTarget: config.platforms[platformId].redirectTarget,
          alternativeUrl: config.platforms[platformId].customSettings?.alternativeUrl,
          hardBlocks: config.platforms[platformId].hardBlocks,
        },
      ])
    ),
  });
}

const queueRuleStateSync = createQueuedConfigSync(
  () => Storage.load(),
  getRuleFingerprint,
  applyRuleStates
);

async function applyRuleStates(config: StorageSchema): Promise<void> {
  const enableRulesetIds: string[] = [];
  const disableRulesetIds: string[] = [];

  for (const [platformId, ruleSetId] of Object.entries(RULE_SET_IDS)) {
    const platformConfig = config.platforms[platformId as PlatformId];
    const shouldEnable = config.globalEnabled && platformConfig.enabled;

    if (shouldEnable) {
      enableRulesetIds.push(ruleSetId);
    } else {
      disableRulesetIds.push(ruleSetId);
    }
  }

  try {
    await chrome.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds,
      disableRulesetIds,
    });
    console.log('[IntentionalBrowsing] Rule states synced');
  } catch (error) {
    console.error('[IntentionalBrowsing] Failed to sync rule states:', error);
    throw error;
  }

  await syncDynamicBlockRules(config);
}

/**
 * Replace all dynamic rules with the ones the current settings need
 */
async function syncDynamicBlockRules(config: StorageSchema): Promise<void> {
  const addRules = getBlockRules(config);

  try {
    // Chrome keeps dynamic rules across updates, so remove whatever is there,
    // including rules that earlier versions stored under other IDs.
    const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existingRules.map((rule) => rule.id),
      addRules,
    });
    console.log(`[IntentionalBrowsing] Dynamic rules synced: ${addRules.length} active`);
  } catch (error) {
    console.error('[IntentionalBrowsing] Failed to sync dynamic rules:', error);
    throw error;
  }
}

/**
 * Handle messages from content scripts and popup
 */
chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse: (response: ExtensionResponse) => void) => {
    handleMessage(message)
      .then(sendResponse)
      .catch(error => {
        console.error('[IntentionalBrowsing] Message handler error:', error);
        sendResponse({ success: false, error: error.message });
      });

    // Return true to indicate async response
    return true;
  }
);

async function handleMessage(message: ExtensionMessage): Promise<ExtensionResponse> {
  switch (message.type) {
    case 'SYNC_CONFIG': {
      await queueRuleStateSync();
      return { success: true };
    }

    case 'GET_CONFIG': {
      const config = await Storage.load();
      return { success: true, data: config };
    }

    case 'SET_CONFIG': {
      const config = message.payload as StorageSchema;
      const savedConfig = await Storage.update(() => config);
      await queueRuleStateSync();
      return { success: true, data: savedConfig };
    }

    case 'UPDATE_CONFIG': {
      const update = message.payload as ConfigUpdate;
      const config = await Storage.update((currentConfig) =>
        applyConfigUpdate(currentConfig, update)
      );
      await queueRuleStateSync();
      return { success: true, data: config };
    }

    case 'CHECK_URL': {
      const url = message.payload as string;
      const config = await Storage.load();
      const decision = getBlockDecision(url, config);
      return { success: true, data: decision };
    }

    case 'NAVIGATE': {
      const { tabId, url } = message.payload as { tabId: number; url: string };
      await chrome.tabs.update(tabId, { url });
      return { success: true };
    }

    case 'GET_STATS': {
      const config = await Storage.load();
      return { success: true, data: config.stats };
    }

    case 'INCREMENT_BLOCK_COUNT': {
      await Storage.incrementBlockCount();
      return { success: true };
    }

    default:
      return { success: false, error: `Unknown message type: ${message.type}` };
  }
}

/**
 * Listen for storage changes to sync rule states
 */
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.config) {
    void queueRuleStateSync().catch((error) => {
      console.error('[IntentionalBrowsing] Failed to resync rules after storage change:', error);
    });
  }
});

// Initialize on install/update
chrome.runtime.onInstalled.addListener(initializeWithLogging);

// Initialize on startup
chrome.runtime.onStartup.addListener(initializeWithLogging);

// Also run init immediately for when extension is loaded
initializeWithLogging();
