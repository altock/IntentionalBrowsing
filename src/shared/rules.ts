import type { BlockDecision, BlockMode, PlatformId, StorageSchema } from './types.js';
import { PLATFORM_RULES, DEFAULT_STORAGE } from './config.js';

declare const browser: typeof chrome | undefined;

/**
 * Match a URL path against a pattern, ignoring letter case
 * Supports:
 * - Exact matches: /home
 * - Single segment wildcards: /user/* matches /user/john but not /user/john/posts
 * - Segment prefixes: /@* matches /@john but not /john
 * - Multi-segment wildcards: /explore/** matches /explore, /explore/tabs, /explore/tabs/for-you
 */
export function matchPattern(pattern: string, path: string): boolean {
  // Normalize paths - remove trailing slashes and extract path without query string
  const normalizedPath = path.split('?')[0].replace(/\/+$/, '').toLowerCase() || '/';
  const normalizedPattern = pattern.replace(/\/+$/, '').toLowerCase() || '/';

  // Split into segments
  const pathSegments = normalizedPath.split('/').filter(s => s !== '');
  const patternSegments = normalizedPattern.split('/').filter(s => s !== '');

  // Handle root path special case
  if (patternSegments.length === 0 && pathSegments.length === 0) {
    return true;
  }

  return matchSegments(patternSegments, pathSegments);
}

function matchSegments(pattern: string[], path: string[]): boolean {
  let pi = 0; // pattern index
  let si = 0; // path segment index

  while (pi < pattern.length) {
    const patternSeg = pattern[pi];

    if (patternSeg === '**') {
      // ** matches zero or more segments
      // If this is the last pattern segment, it matches everything remaining
      if (pi === pattern.length - 1) {
        return true;
      }

      // Try matching the rest of the pattern at each position
      for (let i = si; i <= path.length; i++) {
        if (matchSegments(pattern.slice(pi + 1), path.slice(i))) {
          return true;
        }
      }
      return false;
    }

    // No more path segments but pattern expects more (and it's not **)
    if (si >= path.length) {
      return false;
    }

    if (patternSeg === '*') {
      // * matches exactly one segment
      pi++;
      si++;
    } else {
      // A trailing * matches the rest of the segment; otherwise match exactly
      const prefix = patternSeg.endsWith('*') ? patternSeg.slice(0, -1) : null;
      const matches = prefix === null
        ? patternSeg === path[si]
        : path[si].startsWith(prefix) && path[si].length > prefix.length;
      if (!matches) {
        return false;
      }
      pi++;
      si++;
    }
  }

  // Pattern exhausted - check if path is also exhausted
  return si >= path.length;
}

/**
 * Determine which platform (if any) a URL belongs to
 */
export function getPlatformFromUrl(url: string): PlatformId | null {
  let hostname: string;

  try {
    const parsed = new URL(url);
    hostname = parsed.hostname.toLowerCase();
  } catch {
    return null;
  }

  // Check each platform's hosts
  for (const [platformId, rules] of Object.entries(PLATFORM_RULES)) {
    for (const host of rules.hosts) {
      // Handle wildcard hosts (*.example.com)
      if (host.startsWith('*.')) {
        const domain = host.slice(2);
        if (hostname === domain || hostname.endsWith('.' + domain)) {
          return platformId as PlatformId;
        }
      } else {
        if (hostname === host) {
          return platformId as PlatformId;
        }
      }
    }
  }

  return null;
}

/**
 * Check a URL against platform rules (without considering config)
 */
export function checkUrl(url: string): BlockDecision {
  const platformId = getPlatformFromUrl(url);

  if (!platformId) {
    return {
      shouldBlock: false,
      mode: 'allow',
      reason: 'Unknown platform',
    };
  }

  const rules = PLATFORM_RULES[platformId];
  let pathname: string;

  try {
    const parsed = new URL(url);
    pathname = parsed.pathname;
  } catch {
    return {
      shouldBlock: false,
      mode: 'allow',
      reason: 'Invalid URL',
    };
  }

  // Find the first matching pattern
  for (const pattern of rules.patterns) {
    if (matchPattern(pattern.pattern, pathname)) {
      const shouldBlock = pattern.mode !== 'allow';
      return {
        shouldBlock,
        mode: pattern.mode,
        redirectUrl: shouldBlock ? (pattern.redirect || rules.defaultRedirect) : undefined,
        reason: pattern.description,
      };
    }
  }

  // No pattern matched - allow by default
  return {
    shouldBlock: false,
    mode: 'allow',
    reason: 'No matching pattern',
  };
}

/** Validate an alternative destination and reject blocked feeds to prevent loops. */
export function normalizeAlternativeUrl(input: unknown): string | null {
  if (typeof input !== 'string' || !input.trim()) return null;
  try {
    const url = new URL(input.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    const normalized = new URL(url.href);
    normalized.pathname = normalized.pathname.toLowerCase();
    if (checkUrl(normalized.href).shouldBlock) return null;
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Get the block decision considering config, pause state, and platform settings
 */
export function getBlockDecision(url: string, config: StorageSchema): BlockDecision {
  // Check if globally disabled
  if (!config.globalEnabled) {
    return {
      shouldBlock: false,
      mode: 'allow',
      reason: 'Extension is globally disabled',
    };
  }

  const platformId = getPlatformFromUrl(url);

  if (!platformId) {
    return {
      shouldBlock: false,
      mode: 'allow',
      reason: 'Unknown platform',
    };
  }

  const platformConfig = config.platforms[platformId];

  // Check if platform is disabled
  if (!platformConfig.enabled) {
    return {
      shouldBlock: false,
      mode: 'allow',
      reason: `${platformId} is disabled`,
    };
  }

  // Get the base block decision from rules
  const baseDecision = checkUrl(url);

  if (!baseDecision.shouldBlock) {
    return baseDecision;
  }

  // Check if this specific block is disabled in config
  const rules = PLATFORM_RULES[platformId];
  let pathname: string;

  try {
    const parsed = new URL(url);
    pathname = parsed.pathname;
  } catch {
    return baseDecision;
  }

  const openPaths = rules.openPaths?.[platformConfig.redirectTarget] ?? [];
  if (openPaths.some((pattern) => matchPattern(pattern, pathname))) {
    return {
      shouldBlock: false,
      mode: 'allow',
      reason: `Needed by redirect '${platformConfig.redirectTarget}'`,
    };
  }

  // Find the matching pattern to determine which hard block setting applies
  for (const pattern of rules.patterns) {
    if (matchPattern(pattern.pattern, pathname) && pattern.mode !== 'allow') {
      // Determine which hard block setting this corresponds to
      const blockSetting = getHardBlockSetting(platformId, pathname);
      if (blockSetting && platformConfig.hardBlocks[blockSetting] === false) {
        return {
          shouldBlock: false,
          mode: 'allow',
          reason: `Hard block '${blockSetting}' is disabled`,
        };
      }
      break;
    }
  }

  if (platformConfig.redirectTarget === 'custom') {
    return {
      ...baseDecision,
      mode: 'hard',
      redirectUrl: normalizeAlternativeUrl(platformConfig.customSettings?.alternativeUrl) ?? 'blocked',
    };
  }

  // Check if user's redirect target is a navigation-level redirect
  const redirectTarget = platformConfig.redirectTarget;
  const isNavigationRedirect = redirectTarget === 'blocked' || redirectTarget.startsWith('/');

  if (!isNavigationRedirect) {
    const isContentScriptRedirect =
      baseDecision.mode === 'soft' ||
      (platformId === 'twitter' && redirectTarget === 'following-tab');

    if (isContentScriptRedirect) {
      return {
        shouldBlock: false,
        mode: 'allow',
        reason: `Redirect '${redirectTarget}' handled by content script`,
      };
    }

    return baseDecision;
  }

  // Apply user's redirect target for navigation-level redirects
  return {
    ...baseDecision,
    mode: 'hard',
    redirectUrl: redirectTarget,
  };
}

/**
 * Map a pathname to its corresponding hard block setting name
 */
export function getHardBlockSetting(platformId: PlatformId, pathname: string): string | null {
  const normalizedPath = pathname.replace(/\/+$/, '').toLowerCase() || '/';

  switch (platformId) {
    case 'twitter':
      if (normalizedPath === '/' || normalizedPath === '/home') {
        return 'home';
      }
      if (normalizedPath.startsWith('/explore')) {
        return 'explore';
      }
      break;

    case 'reddit':
      if (normalizedPath === '/' || normalizedPath === '/home' || normalizedPath.startsWith('/home/')) {
        return 'home';
      }
      if (normalizedPath === '/popular' || normalizedPath.startsWith('/popular/') ||
          normalizedPath === '/r/popular' || normalizedPath.startsWith('/r/popular/')) {
        return 'popular';
      }
      if (normalizedPath === '/all' || normalizedPath.startsWith('/all/') || normalizedPath === '/r/all' ||
          normalizedPath.startsWith('/r/all/')) {
        return 'all';
      }
      break;

    case 'youtube':
      if (normalizedPath === '/') {
        return 'home';
      }
      if (normalizedPath === '/shorts' || normalizedPath.startsWith('/shorts/')) {
        return 'shorts';
      }
      if (normalizedPath === '/feed/trending') {
        return 'trending';
      }
      if (normalizedPath === '/feed/explore') {
        return 'explore';
      }
      break;

    case 'instagram':
      if (normalizedPath === '/') {
        return 'home';
      }
      if (normalizedPath.startsWith('/explore')) {
        return 'explore';
      }
      if (normalizedPath.startsWith('/reels')) {
        return 'reels';
      }
      break;

    case 'facebook':
      if (normalizedPath.startsWith('/watch')) {
        return 'watch';
      }
      if (normalizedPath.startsWith('/reels')) {
        return 'reels';
      }
      break;

    case 'tiktok':
      return 'all';
  }

  return null;
}

/**
 * Build the redirect URL for a blocked page
 */
export function buildRedirectUrl(
  originalUrl: string,
  redirectTarget: string,
  _extensionId?: string
): string {
  // Special case: redirect to blocked page
  if (redirectTarget === 'blocked') {
    // Use runtime.getURL for correct extension URL in both Chrome and Firefox
    const api = typeof browser !== 'undefined' ? browser : chrome;
    const blockedPage = api.runtime.getURL('ui/blocked.html');
    const params = new URLSearchParams({ url: originalUrl });
    return `${blockedPage}?${params.toString()}`;
  }

  // Special case: YouTube shorts redirect
  if (redirectTarget === 'shorts-redirect') {
    try {
      const url = new URL(originalUrl);
      const shortId = url.pathname.split('/shorts/')[1]?.split('/')[0];
      if (shortId) {
        return `${url.origin}/watch?v=${shortId}`;
      }
    } catch {
      // Fall through to default redirect
    }
    // Fallback if we can't extract short ID
    return buildRedirectUrl(originalUrl, '/feed/subscriptions', _extensionId);
  }

  const alternativeUrl = normalizeAlternativeUrl(redirectTarget);
  if (alternativeUrl) return alternativeUrl;

  // Relative redirect on same domain
  try {
    const url = new URL(originalUrl);
    return `${url.origin}${redirectTarget}`;
  } catch {
    return redirectTarget;
  }
}
