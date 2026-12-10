/**
 * Rate limiting utilities using bounded in-memory LRU storage
 * For single-node deployments. Prevents unbounded Map growth under random-IP scans
 * while guaranteeing O(1) amortized eviction at capacity.
 */

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

export const MAX_RATE_LIMIT_ENTRIES = 10_000;
const rateLimitStore = new Map<string, RateLimitEntry>();
let nextCleanupTime = 0;
const CLEANUP_INTERVAL_MS = 60 * 1000;

function cleanupExpiredEntries(now: number): void {
  if (now < nextCleanupTime) return;

  for (const [key, entry] of rateLimitStore) {
    if (now > entry.resetTime) rateLimitStore.delete(key);
  }
  nextCleanupTime = now + CLEANUP_INTERVAL_MS;
}

function storeEntry(key: string, entry: RateLimitEntry, now: number): void {
  if (rateLimitStore.has(key)) {
    rateLimitStore.delete(key);
  } else if (rateLimitStore.size >= MAX_RATE_LIMIT_ENTRIES) {
    cleanupExpiredEntries(now);
    while (rateLimitStore.size >= MAX_RATE_LIMIT_ENTRIES) {
      const oldestKey = rateLimitStore.keys().next().value;
      if (oldestKey === undefined) break;
      rateLimitStore.delete(oldestKey);
    }
  }
  rateLimitStore.set(key, entry);
}

/**
 * Check if a request should be rate limited
 * @param key Unique identifier (IP address, user ID, etc.)
 * @param limit Maximum requests allowed
 * @param windowMs Time window in milliseconds
 * @returns true if rate limit exceeded
 */
export function isRateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  cleanupExpiredEntries(now);
  const entry = rateLimitStore.get(key);

  if (!entry || now > entry.resetTime) {
    storeEntry(
      key,
      {
        count: 1,
        resetTime: now + windowMs,
      },
      now,
    );
    return false;
  }

  rateLimitStore.delete(key);
  rateLimitStore.set(key, entry);

  if (entry.count >= limit) {
    return true;
  }

  entry.count++;
  return false;
}

/**
 * Get remaining requests in current window
 */
export function getRateLimitRemaining(key: string, limit: number): number {
  const entry = rateLimitStore.get(key);
  if (!entry) return limit;
  if (Date.now() > entry.resetTime) return limit;
  return Math.max(0, limit - entry.count);
}

/**
 * Clear rate limit for a key (for testing or admin reset)
 */
export function clearRateLimit(key: string): void {
  rateLimitStore.delete(key);
}

/**
 * Return current entry count (for unit tests verifying memory bounds)
 */
export function getRateLimitStoreSize(): number {
  return rateLimitStore.size;
}

/**
 * Common rate limit configurations
 */
export const RATE_LIMITS = {
  API: { limit: 100, windowMs: 15 * 60 * 1000 },
  LOGIN: { limit: 5, windowMs: 60 * 1000 },
  PASSWORD_RESET: { limit: 3, windowMs: 60 * 60 * 1000 },
  CONTACT_FORM: { limit: 5, windowMs: 24 * 60 * 60 * 1000 },
  BLOG_AGENT: { limit: 30, windowMs: 10 * 60 * 1000 },
};

/**
 * Extract client IP from request headers
 * Works with typical reverse proxy setups, including Nginx.
 */
export function getClientIpFromHeaders(headers: Pick<Headers, "get">): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = headers.get("x-real-ip")?.trim();
  // 生产 Nginx 会覆盖 X-Real-IP；优先使用它，避免信任客户端可追加的 XFF 首项。
  return (realIp || forwarded || "unknown").slice(0, 128);
}

export function getClientIp(request: Request): string {
  return getClientIpFromHeaders(request.headers);
}
