/** 記憶體內 token bucket（單一行程；多實例部署需改用共用儲存） */
type Bucket = { tokens: number; ts: number };
const buckets = new Map<string, Bucket>();

export type Limit = { capacity: number; refillPerSec: number };
/** 登入：每個 IP+帳號 最多連續 10 次，之後約每分鐘恢復 1 次 */
export const LOGIN_LIMIT: Limit = { capacity: 10, refillPerSec: 1 / 60 };
/** 一般頁面/API/server action：每位使用者突發 240、持續 4 次/秒 */
export const API_LIMIT: Limit = { capacity: 240, refillPerSec: 4 };

export class RateLimitError extends Error {
  constructor(message = "請求過於頻繁，請稍後再試") {
    super(message);
    this.name = "RateLimitError";
  }
}

/** 取一枚 token；回傳 false 表示超限 */
export function takeToken(key: string, limit: Limit, now = Date.now()): boolean {
  if (buckets.size > 20000) {
    for (const [k, b] of buckets) if (now - b.ts > 3600_000) buckets.delete(k);
  }
  const b = buckets.get(key) ?? { tokens: limit.capacity, ts: now };
  b.tokens = Math.min(limit.capacity, b.tokens + ((now - b.ts) / 1000) * limit.refillPerSec);
  b.ts = now;
  const ok = b.tokens >= 1;
  if (ok) b.tokens -= 1;
  buckets.set(key, b);
  return ok;
}

export function resetRateLimits() {
  buckets.clear();
}
