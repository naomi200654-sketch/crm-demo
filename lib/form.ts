import "server-only";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { z } from "zod";

/** FormData → 物件（空字串視為 undefined 由 schema 決定）→ zod 驗證；失敗丟出第一則中文訊息 */
export function parseForm<T extends z.ZodTypeAny>(schema: T, fd: FormData): z.infer<T> {
  const obj: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") obj[k] = v.trim();
  const r = schema.safeParse(obj);
  if (!r.success) throw new Error(r.error.issues[0]?.message ?? "輸入資料不正確");
  return r.data;
}

export function fail(e: unknown): { ok: false; error: string } {
  if (isRedirectError(e)) throw e;
  // 不洩漏內部（Prisma 等）錯誤細節，僅顯示我們主動丟出的訊息
  if (e instanceof Error && !e.name.startsWith("Prisma") && !/Invalid `prisma/.test(e.message)) return { ok: false, error: e.message };
  console.error(e);
  return { ok: false, error: "發生未知錯誤，請稍後再試" };
}

// ---- 共用 zod 片段 ----
export const zId = (label: string) => z.string({ error: `請選擇${label}` }).min(1, `請選擇${label}`).max(40);
export const zText = (label: string, max = 200) => z.string().max(max, `${label}最多 ${max} 字`);
export const zReq = (label: string, max = 200) => z.string({ error: `請輸入${label}` }).min(1, `請輸入${label}`).max(max, `${label}最多 ${max} 字`);
export const zOpt = (label: string, max = 500) => z.string().max(max, `${label}最多 ${max} 字`).optional().transform((v) => v || null);
export const zInt = (label: string, min = 0, max = 2_000_000_000) =>
  z.coerce.number({ error: `${label}必須是數字` }).int(`${label}必須是整數`).min(min, `${label}不可小於 ${min}`).max(max, `${label}過大`);
export const zNum = (label: string, min = 0, max = 1e12) =>
  z.coerce.number({ error: `${label}必須是數字` }).min(min, `${label}不可小於 ${min}`).max(max, `${label}過大`);
export const zRegion = z.enum(["TW", "CN"], { error: "區域不正確" });
export const zMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "預計量產月格式需為 YYYY-MM");
export const zDate = (label: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${label}格式不正確`);
export const zUrlOpt = z.string().max(300).optional().transform((v) => v || null).refine((v) => !v || /^https?:\/\//i.test(v), "連結需以 http(s):// 開頭");
export const zEmailOpt = z.string().max(120).optional().transform((v) => v || null).refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Email 格式不正確");

export const r2 = (n: number) => Math.round(n * 100) / 100;

/** 依序號產生單號 PREFIX-YYYYMM-XXXX（以台北時區年月） */
export function nextNumber(prefix: string, existing: string[], ym: string) {
  const head = `${prefix}-${ym}-`;
  const max = existing.filter((n) => n.startsWith(head)).reduce((m, n) => Math.max(m, Number(n.slice(head.length)) || 0), 0);
  return `${head}${String(max + 1).padStart(4, "0")}`;
}
