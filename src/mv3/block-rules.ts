import { PLATFORM_RULES } from '../shared/config.js';
import { getHardBlockSetting, normalizeAlternativeUrl } from '../shared/rules.js';
import type { PlatformConfig, PlatformId, PlatformRules, StorageSchema, UrlPattern } from '../shared/types.js';

type Rule = chrome.declarativeNetRequest.Rule;
type RuleAction = chrome.declarativeNetRequest.RuleAction;

const BLOCKED_PAGE = '/ui/blocked.html';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Match a blocked pattern. Group 1 is the host, and later groups are the `*` segments. */
function buildRegex(hosts: string[], pattern: string): string {
  const hostGroup = hosts.map(escapeRegex).join('|');
  const path = pattern.split('/').filter(Boolean).map(segment =>
    segment === '**' ? '(?:/[^?#]*)?' :
      segment.endsWith('*') ? `/(${escapeRegex(segment.slice(0, -1))}[^/?#]+)` : '/' + escapeRegex(segment)).join('');
  return `^https?://(${hostGroup})(?::[0-9]+)?${path}/*(?:[?#].*)?$`;
}

/** Choose what one blocked pattern does, or null when a content script handles it. */
function getAction(platform: PlatformConfig, rules: PlatformRules, pattern: UrlPattern): RuleAction | null {
  const redirect = (value: chrome.declarativeNetRequest.Redirect): RuleAction => ({
    type: chrome.declarativeNetRequest.RuleActionType.REDIRECT,
    redirect: value,
  });
  const target = platform.redirectTarget;

  if (target === 'custom') {
    const destination = normalizeAlternativeUrl(platform.customSettings?.alternativeUrl);
    return redirect(destination ? { url: destination } : { extensionPath: BLOCKED_PAGE });
  }
  if (target === 'blocked') return redirect({ extensionPath: BLOCKED_PAGE });
  if (target.startsWith('/')) return redirect({ transform: { path: target } });

  // The video ID is the first `*` segment, so it is group 2.
  if (pattern.redirect === 'shorts-redirect') {
    return redirect({ regexSubstitution: 'https://\\1/watch?v=\\2' });
  }

  // Feed-hiding options cover the home feed only. Other blocked pages use their own redirect.
  if (pattern.mode !== 'hard' || !rules.defaultRedirect.startsWith('/')) return null;
  const path = pattern.redirect?.startsWith('/') ? pattern.redirect : rules.defaultRedirect;
  return redirect({ transform: { path } });
}

/**
 * Build every Chrome request rule from PLATFORM_RULES and the user's settings.
 * Priority 2 and above overrides the packaged static rules, which only cover the
 * time before this runs for the first time.
 */
export function getBlockRules(config: StorageSchema): Rule[] {
  const result: Rule[] = [];
  if (!config.globalEnabled) return result;

  Object.entries(PLATFORM_RULES).forEach(([id, rules], platformIndex) => {
    const platformId = id as PlatformId;
    const platform = config.platforms[platformId];
    if (!platform.enabled) return;

    const baseId = 20000 + platformIndex * 100;
    const allow: RuleAction = { type: chrome.declarativeNetRequest.RuleActionType.ALLOW };
    const addRule = (ruleId: number, priority: number, pattern: string, action: RuleAction) => result.push({
      id: ruleId,
      priority,
      action,
      condition: {
        regexFilter: buildRegex(rules.hosts, pattern),
        isUrlFilterCaseSensitive: false,
        resourceTypes: [chrome.declarativeNetRequest.ResourceType.MAIN_FRAME],
      },
    });

    rules.patterns.forEach((pattern, index) => {
      if (pattern.mode === 'allow') {
        // Only an exception to a broader block later in the list needs a rule.
        const isException = rules.patterns.slice(index + 1).some(later => later.mode !== 'allow');
        if (isException) addRule(baseId + index, 3, pattern.pattern, allow);
        return;
      }
      const pathname = pattern.pattern.replace(/\/\*\*?$/, '') || '/';
      const setting = getHardBlockSetting(platformId, pathname);
      const disabled = setting !== null && platform.hardBlocks[setting] === false;
      // A disabled surface needs an allow rule, because the static rule stays active.
      const action = disabled ? allow : getAction(platform, rules, pattern);
      if (action) addRule(baseId + index, 2, pattern.pattern, action);
    });

    (rules.openPaths?.[platform.redirectTarget] ?? []).forEach((pattern, index) => {
      addRule(baseId + 50 + index, 3, pattern, allow);
    });
  });

  return result;
}
