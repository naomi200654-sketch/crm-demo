# 示範站映像（僅虛構資料；啟動時由 prisma/seed.ts 產生）
FROM node:24-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 CHECKPOINT_DISABLE=1 TZ=Asia/Taipei
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# 手冊示意圖以 base64 文字檔存放（GitHub 連接器只能推文字檔），建置時還原為 .webp
RUN for f in public/guide/*.webp.b64; do [ -f "$f" ] && base64 -d "$f" > "${f%.b64}" && rm "$f"; done; ls public/guide
# build 時 COOKIE_SECURE=true：讓 next.config 的 HSTS 標頭編進路由設定（Render 一律 HTTPS）
# build 階段只需要一個假 DATABASE_URL 讓 Prisma/Next 能編譯，不會建立或讀取任何資料
RUN DATABASE_URL="file:/tmp/build.db" npx prisma generate \
 && DATABASE_URL="file:/tmp/build.db" COOKIE_SECURE=true npm run build \
 && rm -f /tmp/build.db
ENV NODE_ENV=production \
    DEMO_MODE=true \
    SHOW_DEMO_ACCOUNTS=true \
    MFA_REQUIRED=false \
    DATABASE_URL=file:/app/data/demo.db
RUN mkdir -p /app/data && chown -R node:node /app/data /app/.next
USER node
EXPOSE 10000
CMD ["sh", "scripts/demo-start.sh"]
