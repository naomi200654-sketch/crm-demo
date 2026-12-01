# 業務處 CRM 示範站（僅虛構資料）

這是業務處 CRM 的**示範用副本**，給同仁從外部網址試用。

- 所有公司、代理商、客戶、料號（ZQ 系列）與價格皆為**虛構**，由 `prisma/seed.ts` 在每次啟動時重新產生；預設每 24 小時再重置一次（`DEMO_RESET_HOURS`）。
- 不含任何正式資料庫、`.env`、備份、匯入腳本或真實對照表。
- 示範模式（`DEMO_MODE=true`）：登入頁顯示示範帳號一鍵登入、關閉 MFA 與強制改密碼、禁止變更帳號與安全設定、頁面頂端顯示「示範站．虛構資料」。
- 金額一律 USD（`US$`），單價兩位小數。

## 示範帳號
| 帳號 | 角色 | 密碼 |
|---|---|---|
| admin@demo.tw | 處長（管理者） | demo1234 |
| manager@demo.tw / manager2@demo.tw | 經理 | demo1234 |
| rep.tw1@demo.tw、rep.tw2@demo.tw、rep.cn1@demo.tw、rep.cn2@demo.tw | 業務 | demo1234 |
| 代理商入口 `/partner/D-HS-TW/login`：demo.hs | 台灣代理商 | Partner#Demo2026 |
| 代理商入口 `/partner/D-NH-CN/login`：demo.nh | 大陸代理商 | Partner#Demo2026 |

## 部署（Render 免費方案）
- `render.yaml`（Blueprint）＋ `Dockerfile`；`AUTH_SECRET` 由 Render 自動產生。
- 免費方案閒置 15 分鐘會休眠，下次開啟約需 30–60 秒喚醒；喚醒時資料會重新產生（磁碟非永久）。

## 本機模擬
```
npm ci && npx prisma generate && DATABASE_URL=file:/tmp/build.db npm run build
AUTH_SECRET=$(openssl rand -base64 48) PORT=3002 HOST=127.0.0.1 sh scripts/demo-start.sh
```
