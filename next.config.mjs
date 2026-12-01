const secure = process.env.COOKIE_SECURE === "true";

/** 靜態資源與未經 middleware 的回應也帶基本安全標頭（CSP 由 middleware 依 nonce 產生） */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  ...(secure ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: { ignoreDuringBuilds: true },
  poweredByHeader: false,
  // 檔案上傳（文件 20MB）走 server action，需放寬預設 1MB 上限；實際大小在伺服器端另行檢查
  experimental: { serverActions: { bodySizeLimit: "22mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default nextConfig;
