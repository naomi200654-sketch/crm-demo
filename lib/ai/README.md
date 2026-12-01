# Phase 2 AI 掛點（目前未實作任何 AI 功能、不呼叫任何 AI）

預計功能與對應資料表／掛點：

| 功能 | 寫入 | 讀取 | 掛點 |
|---|---|---|---|
| (1) 會議紀錄／Email → CRM 紀錄 | `IngestItem`（PENDING → PARSED → 人工審核 APPLIED/REJECTED），套用後寫 Visit/Opportunity（`source=AI_INGEST`、`sourceRef=IngestItem.id`） | 客戶、商機、別名表（Alias/CustomerAlias） | 審核頁（待建） |
| (2) AI 週報與兩岸摘要 | `ReportSnapshot`（kind=WEEKLY，generatedBy=AI） | 週報底稿（lib/weekly.ts）、已存快照 | 週報頁「存成快照」已寫入 USER 版 |
| (3) BP 缺口行動地圖 | `ReportSnapshot`（kind=BP_GAP） | AnnualTarget、Forecast、Shipment | — |
| (4) 代理商異常雷達 | `AnomalySignal`（OPEN/ACK/CLOSED） | PosSale、InventoryOpening、DistributorOrder | `lib/hooks/events.ts`：posUploaded |
| (5) Ask-ENVY 問答與每日晨報 | `ReportSnapshot`（kind=BRIEFING） | 以上全部（需依 RBAC scope 查詢） | — |

原則：
- AI 只產生「提案」（proposedChanges JSON），一律由人審核後才寫入正式資料；所有套用寫 AuditLog。
- 查詢必須沿用 `lib/scope.ts` 的列級權限；代理商資料不得跨租戶。
- 真實資料只留本機；只能使用本機或使用者自有、經核准的 AI 服務。
- 事件：`lib/hooks/events.ts` 的 `emit()` 目前沒有訂閱者；stageChanged、importApplied、opportunitiesAutoClosed 已在對應 action 中發出。
