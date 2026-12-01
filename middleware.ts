import { NextResponse, type NextRequest } from "next/server";
import { COOKIES, verifySession } from "@/lib/auth";
import { isSameOrigin } from "@/lib/security/origin";

/** CSP：只允許本機資源（無外部來源）。script 用 nonce；style 因 React/Recharts 的 style 屬性需 'unsafe-inline'。 */
function csp(nonce: string): string {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(process.env.COOKIE_SECURE === "true" ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

function secure(res: NextResponse, policy: string): NextResponse {
  res.headers.set("Content-Security-Policy", policy);
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  if (process.env.COOKIE_SECURE === "true") res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return res;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const nonce = btoa(crypto.randomUUID());
  const policy = csp(nonce);
  const reqHeaders = new Headers(req.headers);
  reqHeaders.set("x-nonce", nonce);
  reqHeaders.set("Content-Security-Policy", policy);
  const next = () => secure(NextResponse.next({ request: { headers: reqHeaders } }), policy);
  const redirect = (to: string) => secure(NextResponse.redirect(new URL(to, req.url)), policy);

  // CSRF：API route 的寫入類請求必須同源（server action 由 Next 內建 Origin 檢查）
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && pathname.includes("/api/") && !isSameOrigin(req)) {
    return secure(NextResponse.json({ error: "Forbidden" }, { status: 403 }), policy);
  }

  // ---- 代理商入口：/partner/[code]/...（獨立 cookie；內部 cookie 在此無效）----
  if (pathname === "/partner" || pathname.startsWith("/partner/")) {
    const m = /^\/partner\/([^/]+)(\/.*)?$/.exec(pathname);
    if (!m) return next(); // /partner 本身由頁面處理（已登入導向自己的入口，否則 404）
    const rest = (m[2] ?? "").replace(/\/+$/, "");
    if (rest === "/login") return next();
    const s = await verifySession(req.cookies.get(COOKIES.PARTNER.session)?.value, "PARTNER");
    if (!s) return redirect(`/partner/${encodeURIComponent(m[1])}/login`);
    return next();
  }

  // ---- 公開操作手冊（純靜態、不讀資料庫）----
  if (pathname === "/guide") return next(); // 只放行這一頁；/guide/*.webp 圖片已由 matcher 排除

  // ---- 內部入口 ----
  if (pathname === "/login") return next();
  const s = await verifySession(req.cookies.get(COOKIES.INTERNAL.session)?.value, "INTERNAL");
  if (!s) {
    // API（含前端 ping）未登入回 401，讓前端能判斷並登出；頁面則導向登入
    if (pathname.startsWith("/api/")) return secure(NextResponse.json({ error: "Unauthorized" }, { status: 401 }), policy);
    const url = new URL("/login", req.url);
    if (pathname !== "/") url.searchParams.set("from", pathname + req.nextUrl.search);
    return secure(NextResponse.redirect(url), policy);
  }
  return next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|gif|webp|ico)$).*)"],
};
