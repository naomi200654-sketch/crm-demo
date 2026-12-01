import type { PrismaClient } from "@prisma/client";

/** prisma/seed.ts 建立的虛構示範料號清單（ZQ 系列） */
export const SEED_DEMO_PRODUCT_MODELS = [
  "ZQ1101",
  "ZQ1105",
  "ZQ2200",
  "ZQ2210",
  "ZQ3300",
  "ZQ3310",
  "ZQ3350",
  "ZQ4100",
  "ZQ4120",
  "ZQ5100",
  "ZQ5150",
  "ZQ6100",
  "ZQ6200",
  "ZQ7100",
  "ZQ7200",
] as const;

const SEED_DEMO_PRODUCT_SET = new Set<string>(SEED_DEMO_PRODUCT_MODELS);

const DEMO_NAME_RE = /[（(]範例[）)]/;
const DEMO_DIST_CODE_RE = /^D-[A-Z]{2}-(TW|CN)$/i;
const DEMO_EMAIL_SUFFIXES = ["@demo.tw", "@demo.local", "@example.invalid"] as const;

/** 判斷名稱是否含「（範例）」或「(範例)」標記 */
export function isDemoName(name: string | null | undefined): boolean {
  if (!name) return false;
  return DEMO_NAME_RE.test(name);
}

/** 判斷 Email 是否屬範例網域（@demo.tw / @demo.local / @example.invalid） */
export function isDemoEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return DEMO_EMAIL_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

/** 判斷代理商代碼是否為範例格式（D-XX-TW / D-XX-CN） */
export function isDemoDistributorCode(code: string | null | undefined): boolean {
  if (!code) return false;
  return DEMO_DIST_CODE_RE.test(code.trim());
}

/** 判斷型號是否帶有範例標記或位於 seed 虛構型號清單 */
export function isDemoProductModel(model: string | null | undefined): boolean {
  if (!model) return false;
  const trimmed = model.trim();
  return isDemoName(trimmed) || SEED_DEMO_PRODUCT_SET.has(trimmed.toUpperCase());
}

export type DemoCustomerLike = {
  source?: string | null;
  name?: string | null;
  nameZh?: string | null;
};

/** 判斷客戶是否為範例資料（供列表頁與盤點報告共用） */
export function isDemoCustomer(c: DemoCustomerLike): boolean {
  return c.source === "DEMO" || isDemoName(c.name) || isDemoName(c.nameZh);
}

export type DemoOpportunityLike = {
  source?: string | null;
  projectName?: string | null;
  application?: string | null;
  customer?: DemoCustomerLike | null;
};

/** 判斷商機是否為範例資料（供列表頁與盤點報告共用） */
export function isDemoOpportunity(o: DemoOpportunityLike): boolean {
  return (
    o.source === "DEMO" ||
    (o.customer != null && isDemoCustomer(o.customer)) ||
    isDemoName(o.projectName) ||
    isDemoName(o.application)
  );
}

export type DemoTableSummary = {
  table: string;
  label: string;
  demoCount: number;
  totalCount: number;
};

export type DemoBlocker = {
  table: string;
  field: string;
  count: number;
  sampleIds: string[];
  note?: string;
};

export type DemoReport = {
  generatedAt: string;
  tables: DemoTableSummary[];
  blockers: DemoBlocker[];
  notes: string[];
};

export type DemoPurgeStep = {
  order: number;
  table: string;
  label: string;
  demoCount: number;
  note?: string;
};

const MAX_BLOCKER_SAMPLE_IDS = 20;

function addBlocker(
  blockers: DemoBlocker[],
  table: string,
  field: string,
  ids: string[],
  note?: string,
) {
  if (ids.length === 0) return;
  blockers.push({
    table,
    field,
    count: ids.length,
    sampleIds: ids.slice(0, MAX_BLOCKER_SAMPLE_IDS),
    ...(note ? { note } : {}),
  });
}

/**
 * 唯讀乾跑報告：掃描各主要資料表中的範例資料筆數與非範例資料對範例實體的引用阻擋。
 * 絕不刪除或修改任何資料，且阻擋項目僅回傳表名、欄位、筆數與最多 20 筆 ID。
 */
export async function buildDemoReport(prisma: PrismaClient): Promise<DemoReport> {
  const [
    users,
    distributors,
    distributorContacts,
    customers,
    contacts,
    products,
    opportunities,
    stageChanges,
    quoteOrders,
    visits,
    posSales,
    shipments,
    inventoryOpenings,
    customerRegistrations,
    distributorOrders,
    annualTargets,
    specialPrices,
    priceBooks,
    priceBookEntries,
    openingChangeRequests,
    distributorDocuments,
    anomalySignals,
    importBatches,
    ingestItems,
  ] = await Promise.all([
    prisma.user.findMany({ select: { id: true, email: true, name: true, distributorId: true } }),
    prisma.distributor.findMany({ select: { id: true, name: true, code: true, source: true, ownerId: true } }),
    prisma.distributorContact.findMany({ select: { id: true, distributorId: true, name: true, email: true, source: true } }),
    prisma.customer.findMany({ select: { id: true, name: true, nameZh: true, source: true, distributorId: true, ownerId: true } }),
    prisma.contact.findMany({ select: { id: true, customerId: true, name: true, email: true, source: true } }),
    prisma.product.findMany({ select: { id: true, model: true, description: true, source: true } }),
    prisma.opportunity.findMany({
      select: {
        id: true,
        customerId: true,
        productId: true,
        ownerId: true,
        distributorId: true,
        projectName: true,
        application: true,
        source: true,
      },
    }),
    prisma.stageChange.findMany({ select: { id: true, opportunityId: true, userId: true } }),
    prisma.quoteOrder.findMany({
      select: {
        id: true,
        customerId: true,
        opportunityId: true,
        productId: true,
        ownerId: true,
        approvedById: true,
        quoteId: true,
        note: true,
        source: true,
      },
    }),
    prisma.visit.findMany({ select: { id: true, customerId: true, ownerId: true, summary: true, source: true } }),
    prisma.posSale.findMany({
      select: {
        id: true,
        distributorId: true,
        customerId: true,
        productId: true,
        submittedById: true,
        customerRaw: true,
        source: true,
      },
    }),
    prisma.shipment.findMany({ select: { id: true, distributorId: true, productId: true } }),
    prisma.inventoryOpening.findMany({ select: { id: true, distributorId: true, productId: true, filledById: true } }),
    prisma.customerRegistration.findMany({
      select: {
        id: true,
        distributorId: true,
        customerId: true,
        nameEn: true,
        nameZh: true,
        contactName: true,
        contactInfo: true,
        submittedById: true,
        reviewedById: true,
      },
    }),
    prisma.distributorOrder.findMany({
      select: {
        id: true,
        distributorId: true,
        customerId: true,
        submittedById: true,
        reviewedById: true,
        lines: { select: { id: true, productId: true, quoteOrderId: true, spoId: true } },
      },
    }),
    prisma.annualTarget.findMany({ select: { id: true, isPlaceholder: true } }),
    prisma.specialPrice.findMany({
      select: {
        id: true,
        distributorId: true,
        customerId: true,
        customerNameRaw: true,
        productId: true,
        requestedById: true,
        approvedById: true,
        projectName: true,
        source: true,
      },
    }),
    prisma.priceBook.findMany({
      select: { id: true, name: true, source: true },
    }),
    prisma.priceBookEntry.findMany({
      select: { id: true, priceBookId: true, productId: true },
    }),
    prisma.openingChangeRequest.findMany({
      select: { id: true, distributorId: true, productId: true, reason: true, requestedById: true, reviewedById: true },
    }),
    prisma.distributorDocument.findMany({
      select: { id: true, distributorId: true, originalName: true, note: true, uploadedById: true },
    }),
    prisma.anomalySignal.findMany({ select: { id: true, distributorId: true, productId: true } }),
    prisma.importBatch.findMany({ select: { id: true, createdById: true } }),
    prisma.ingestItem.findMany({ select: { id: true, createdById: true, reviewedById: true } }),
  ]);

  // 1. 基礎實體：User / Distributor / Customer（直接特徵判定，不以 ownerId 誤判真實資料）
  const demoUserIds = new Set(
    users.filter((u) => isDemoEmail(u.email) || isDemoName(u.name)).map((u) => u.id),
  );

  const demoDistributorIds = new Set(
    distributors
      .filter((d) => d.source === "DEMO" || isDemoName(d.name) || isDemoDistributorCode(d.code))
      .map((d) => d.id),
  );

  const demoCustomerIds = new Set(customers.filter(isDemoCustomer).map((c) => c.id));

  // 2. 子實體與交易資料：直接特徵命中，或其所屬客戶／代理商為範例
  const demoDistributorContactIds = new Set(
    distributorContacts
      .filter(
        (dc) =>
          dc.source === "DEMO" ||
          isDemoName(dc.name) ||
          isDemoEmail(dc.email) ||
          demoDistributorIds.has(dc.distributorId),
      )
      .map((dc) => dc.id),
  );

  const demoContactIds = new Set(
    contacts
      .filter(
        (ct) =>
          ct.source === "DEMO" ||
          isDemoName(ct.name) ||
          isDemoEmail(ct.email) ||
          demoCustomerIds.has(ct.customerId),
      )
      .map((ct) => ct.id),
  );

  const demoOpportunityIds = new Set(
    opportunities
      .filter((o) => demoCustomerIds.has(o.customerId) || isDemoOpportunity(o))
      .map((o) => o.id),
  );

  const demoStageChangeIds = new Set(
    stageChanges.filter((sc) => demoOpportunityIds.has(sc.opportunityId)).map((sc) => sc.id),
  );

  const demoQuoteOrderIds = new Set(
    quoteOrders
      .filter(
        (q) =>
          q.source === "DEMO" ||
          demoCustomerIds.has(q.customerId) ||
          (q.opportunityId !== null && demoOpportunityIds.has(q.opportunityId)) ||
          isDemoName(q.note),
      )
      .map((q) => q.id),
  );

  const demoVisitIds = new Set(
    visits
      .filter((v) => v.source === "DEMO" || demoCustomerIds.has(v.customerId) || isDemoName(v.summary))
      .map((v) => v.id),
  );

  const demoPosSaleIds = new Set(
    posSales
      .filter(
        (p) =>
          p.source === "DEMO" ||
          demoDistributorIds.has(p.distributorId) ||
          (p.customerId !== null && demoCustomerIds.has(p.customerId)) ||
          isDemoName(p.customerRaw),
      )
      .map((p) => p.id),
  );

  const demoShipmentIds = new Set(
    shipments.filter((sh) => demoDistributorIds.has(sh.distributorId)).map((sh) => sh.id),
  );

  const demoInventoryOpeningIds = new Set(
    inventoryOpenings.filter((io) => demoDistributorIds.has(io.distributorId)).map((io) => io.id),
  );

  const demoCustomerRegistrationIds = new Set(
    customerRegistrations
      .filter(
        (r) =>
          demoDistributorIds.has(r.distributorId) ||
          (r.customerId !== null && demoCustomerIds.has(r.customerId)) ||
          isDemoName(r.nameEn) ||
          isDemoName(r.nameZh) ||
          isDemoName(r.contactName) ||
          isDemoEmail(r.contactInfo),
      )
      .map((r) => r.id),
  );

  const demoDistributorOrderIds = new Set(
    distributorOrders
      .filter(
        (o) =>
          demoDistributorIds.has(o.distributorId) ||
          (o.customerId !== null && demoCustomerIds.has(o.customerId)),
      )
      .map((o) => o.id),
  );

  const demoAnnualTargetIds = new Set(
    annualTargets.filter((t) => t.isPlaceholder).map((t) => t.id),
  );

  // 範例特價／價目表／異動申請／文件／異常訊號
  const demoSpecialPriceIds = new Set(
    specialPrices
      .filter(
        (sp) =>
          sp.source === "DEMO" ||
          demoDistributorIds.has(sp.distributorId) ||
          (sp.customerId !== null && demoCustomerIds.has(sp.customerId)) ||
          isDemoName(sp.projectName) ||
          isDemoName(sp.customerNameRaw),
      )
      .map((sp) => sp.id),
  );

  const demoPriceBookIds = new Set(
    priceBooks
      .filter((pb) => pb.source === "DEMO" || isDemoName(pb.name) || pb.name.includes("示範"))
      .map((pb) => pb.id),
  );

  const demoPriceBookEntryIds = new Set(
    priceBookEntries
      .filter((entry) => demoPriceBookIds.has(entry.priceBookId))
      .map((entry) => entry.id),
  );

  const demoOpeningChangeRequestIds = new Set(
    openingChangeRequests
      .filter((r) => demoDistributorIds.has(r.distributorId) || isDemoName(r.reason))
      .map((r) => r.id),
  );

  const demoDistributorDocumentIds = new Set(
    distributorDocuments
      .filter(
        (d) =>
          (d.distributorId !== null && demoDistributorIds.has(d.distributorId)) ||
          isDemoName(d.originalName) ||
          isDemoName(d.note),
      )
      .map((d) => d.id),
  );

  const demoAnomalySignalIds = new Set(
    anomalySignals
      .filter((a) => a.distributorId !== null && demoDistributorIds.has(a.distributorId))
      .map((a) => a.id),
  );

  // 3. 料號（Product）：僅限帶範例標記或 seed 型號清單，且完全未被任何非範例資料引用者
  const productUsedByNonDemo = new Set<string>();
  for (const o of opportunities) if (!demoOpportunityIds.has(o.id)) productUsedByNonDemo.add(o.productId);
  for (const q of quoteOrders) if (!demoQuoteOrderIds.has(q.id)) productUsedByNonDemo.add(q.productId);
  for (const p of posSales) if (!demoPosSaleIds.has(p.id)) productUsedByNonDemo.add(p.productId);
  for (const sh of shipments) if (!demoShipmentIds.has(sh.id)) productUsedByNonDemo.add(sh.productId);
  for (const io of inventoryOpenings) if (!demoInventoryOpeningIds.has(io.id)) productUsedByNonDemo.add(io.productId);
  for (const r of openingChangeRequests) {
    if (!demoOpeningChangeRequestIds.has(r.id)) productUsedByNonDemo.add(r.productId);
  }
  for (const sp of specialPrices) if (!demoSpecialPriceIds.has(sp.id)) productUsedByNonDemo.add(sp.productId);
  for (const e of priceBookEntries) if (!demoPriceBookEntryIds.has(e.id)) productUsedByNonDemo.add(e.productId);
  for (const o of distributorOrders) {
    if (!demoDistributorOrderIds.has(o.id)) {
      for (const l of o.lines) productUsedByNonDemo.add(l.productId);
    }
  }
  for (const a of anomalySignals) {
    if (a.productId && !demoAnomalySignalIds.has(a.id)) {
      productUsedByNonDemo.add(a.productId);
    }
  }

  const candidateDemoProducts = products.filter(
    (p) => p.source === "DEMO" || isDemoProductModel(p.model) || isDemoName(p.description),
  );
  const skippedDemoProductIds = candidateDemoProducts
    .filter((p) => productUsedByNonDemo.has(p.id))
    .map((p) => p.id);
  const demoProductIds = new Set(
    candidateDemoProducts.filter((p) => !productUsedByNonDemo.has(p.id)).map((p) => p.id),
  );

  // 4. 阻擋項目：非範例資料引用到範例實體（只回傳表名、欄位、筆數與最多 20 個 ID）
  const blockers: DemoBlocker[] = [];

  addBlocker(
    blockers,
    "User",
    "distributorId",
    users.filter((u) => !demoUserIds.has(u.id) && u.distributorId !== null && demoDistributorIds.has(u.distributorId)).map((u) => u.id),
    "非範例使用者綁定於範例代理商",
  );
  addBlocker(
    blockers,
    "Distributor",
    "ownerId",
    distributors.filter((d) => !demoDistributorIds.has(d.id) && d.ownerId !== null && demoUserIds.has(d.ownerId)).map((d) => d.id),
    "非範例代理商的負責業務為範例使用者",
  );
  addBlocker(
    blockers,
    "Customer",
    "distributorId",
    customers.filter((c) => !demoCustomerIds.has(c.id) && c.distributorId !== null && demoDistributorIds.has(c.distributorId)).map((c) => c.id),
    "非範例客戶掛在範例代理商之下",
  );
  addBlocker(
    blockers,
    "Customer",
    "ownerId",
    customers.filter((c) => !demoCustomerIds.has(c.id) && demoUserIds.has(c.ownerId)).map((c) => c.id),
    "非範例客戶的負責業務為範例使用者",
  );
  addBlocker(
    blockers,
    "Opportunity",
    "ownerId",
    opportunities.filter((o) => !demoOpportunityIds.has(o.id) && demoUserIds.has(o.ownerId)).map((o) => o.id),
    "非範例商機的負責業務為範例使用者",
  );
  addBlocker(
    blockers,
    "Opportunity",
    "distributorId",
    opportunities
      .filter((o) => !demoOpportunityIds.has(o.id) && o.distributorId !== null && demoDistributorIds.has(o.distributorId))
      .map((o) => o.id),
    "非範例商機指向範例代理商",
  );
  addBlocker(
    blockers,
    "StageChange",
    "userId",
    stageChanges.filter((sc) => !demoStageChangeIds.has(sc.id) && demoUserIds.has(sc.userId)).map((sc) => sc.id),
    "非範例階段異動由範例使用者操作",
  );
  addBlocker(
    blockers,
    "QuoteOrder",
    "ownerId",
    quoteOrders.filter((q) => !demoQuoteOrderIds.has(q.id) && demoUserIds.has(q.ownerId)).map((q) => q.id),
    "非範例報價／訂單的負責業務為範例使用者",
  );
  addBlocker(
    blockers,
    "QuoteOrder",
    "approvedById",
    quoteOrders
      .filter((q) => !demoQuoteOrderIds.has(q.id) && q.approvedById !== null && demoUserIds.has(q.approvedById))
      .map((q) => q.id),
    "非範例報價／訂單的核准人為範例使用者",
  );
  addBlocker(
    blockers,
    "QuoteOrder",
    "quoteId",
    quoteOrders
      .filter((q) => !demoQuoteOrderIds.has(q.id) && q.quoteId !== null && demoQuoteOrderIds.has(q.quoteId))
      .map((q) => q.id),
    "非範例訂單關聯到範例報價單",
  );
  addBlocker(
    blockers,
    "Visit",
    "ownerId",
    visits.filter((v) => !demoVisitIds.has(v.id) && demoUserIds.has(v.ownerId)).map((v) => v.id),
    "非範例拜訪紀錄的負責業務為範例使用者",
  );
  addBlocker(
    blockers,
    "PosSale",
    "submittedById",
    posSales.filter((p) => !demoPosSaleIds.has(p.id) && demoUserIds.has(p.submittedById)).map((p) => p.id),
    "非範例 POS 紀錄的回報人為範例使用者",
  );
  addBlocker(
    blockers,
    "InventoryOpening",
    "filledById",
    inventoryOpenings.filter((io) => !demoInventoryOpeningIds.has(io.id) && demoUserIds.has(io.filledById)).map((io) => io.id),
    "非範例期初庫存的填寫人為範例使用者",
  );
  addBlocker(
    blockers,
    "CustomerRegistration",
    "submittedById",
    customerRegistrations
      .filter((r) => !demoCustomerRegistrationIds.has(r.id) && demoUserIds.has(r.submittedById))
      .map((r) => r.id),
    "非範例客戶報備的送出人為範例使用者",
  );
  addBlocker(
    blockers,
    "CustomerRegistration",
    "reviewedById",
    customerRegistrations
      .filter((r) => !demoCustomerRegistrationIds.has(r.id) && r.reviewedById !== null && demoUserIds.has(r.reviewedById))
      .map((r) => r.id),
    "非範例客戶報備的審核人為範例使用者",
  );
  addBlocker(
    blockers,
    "DistributorOrder",
    "submittedById",
    distributorOrders
      .filter((o) => !demoDistributorOrderIds.has(o.id) && demoUserIds.has(o.submittedById))
      .map((o) => o.id),
    "非範例代理商訂單的送出人為範例使用者",
  );
  addBlocker(
    blockers,
    "DistributorOrder",
    "reviewedById",
    distributorOrders
      .filter((o) => !demoDistributorOrderIds.has(o.id) && o.reviewedById !== null && demoUserIds.has(o.reviewedById))
      .map((o) => o.id),
    "非範例代理商訂單的審核人為範例使用者",
  );
  const nonDemoOrderLines = distributorOrders
    .filter((o) => !demoDistributorOrderIds.has(o.id))
    .flatMap((o) => o.lines);
  addBlocker(
    blockers,
    "DistributorOrderLine",
    "quoteOrderId",
    nonDemoOrderLines
      .filter((l) => l.quoteOrderId !== null && demoQuoteOrderIds.has(l.quoteOrderId))
      .map((l) => l.id),
    "非範例代理商訂單明細關聯到範例報價／訂單",
  );
  addBlocker(
    blockers,
    "DistributorOrderLine",
    "spoId",
    nonDemoOrderLines
      .filter((l) => l.spoId !== null && demoSpecialPriceIds.has(l.spoId))
      .map((l) => l.id),
    "非範例代理商訂單明細套用到範例特價（SPO）",
  );
  addBlocker(
    blockers,
    "SpecialPrice",
    "requestedById",
    specialPrices
      .filter((sp) => !demoSpecialPriceIds.has(sp.id) && sp.requestedById !== null && demoUserIds.has(sp.requestedById))
      .map((sp) => sp.id),
    "非範例特價（SPO）的申請人為範例使用者",
  );
  addBlocker(
    blockers,
    "SpecialPrice",
    "approvedById",
    specialPrices
      .filter((sp) => !demoSpecialPriceIds.has(sp.id) && sp.approvedById !== null && demoUserIds.has(sp.approvedById))
      .map((sp) => sp.id),
    "非範例特價（SPO）的核准人為範例使用者",
  );
  addBlocker(
    blockers,
    "OpeningChangeRequest",
    "requestedById",
    openingChangeRequests
      .filter((r) => !demoOpeningChangeRequestIds.has(r.id) && demoUserIds.has(r.requestedById))
      .map((r) => r.id),
    "非範例期初異動申請的送出人為範例使用者",
  );
  addBlocker(
    blockers,
    "OpeningChangeRequest",
    "reviewedById",
    openingChangeRequests
      .filter((r) => !demoOpeningChangeRequestIds.has(r.id) && r.reviewedById !== null && demoUserIds.has(r.reviewedById))
      .map((r) => r.id),
    "非範例期初異動申請的審核人為範例使用者",
  );
  addBlocker(
    blockers,
    "DistributorDocument",
    "uploadedById",
    distributorDocuments
      .filter((d) => !demoDistributorDocumentIds.has(d.id) && demoUserIds.has(d.uploadedById))
      .map((d) => d.id),
    "非範例文件的上傳人為範例使用者",
  );
  addBlocker(
    blockers,
    "ImportBatch",
    "createdById",
    importBatches.filter((b) => demoUserIds.has(b.createdById)).map((b) => b.id),
    "匯入批次紀錄由範例使用者建立",
  );
  addBlocker(
    blockers,
    "IngestItem",
    "createdById",
    ingestItems.filter((i) => demoUserIds.has(i.createdById)).map((i) => i.id),
    "待審匯入項目由範例使用者建立",
  );
  addBlocker(
    blockers,
    "IngestItem",
    "reviewedById",
    ingestItems.filter((i) => i.reviewedById !== null && demoUserIds.has(i.reviewedById)).map((i) => i.id),
    "待審匯入項目由範例使用者審核",
  );

  // AuditLog 採計數＋前 20 筆查詢，避免全表載入；且 AuditLog 具防刪 trigger，有稽核紀錄之範例帳號建議改為停用
  if (demoUserIds.size > 0) {
    const demoUserIdList = [...demoUserIds];
    const [auditCount, auditSamples] = await Promise.all([
      prisma.auditLog.count({ where: { userId: { in: demoUserIdList } } }),
      prisma.auditLog.findMany({
        where: { userId: { in: demoUserIdList } },
        select: { id: true },
        orderBy: { time: "desc" },
        take: MAX_BLOCKER_SAMPLE_IDS,
      }),
    ]);
    if (auditCount > 0) {
      blockers.push({
        table: "AuditLog",
        field: "userId",
        count: auditCount,
        sampleIds: auditSamples.map((a) => a.id),
        note: "稽核紀錄具只增不刪限制，關聯的範例帳號建議改為停用（isActive=false）而非實體刪除",
      });
    }
  }

  const tables: DemoTableSummary[] = [
    { table: "Distributor", label: "代理商", demoCount: demoDistributorIds.size, totalCount: distributors.length },
    { table: "Customer", label: "客戶", demoCount: demoCustomerIds.size, totalCount: customers.length },
    { table: "Contact", label: "客戶聯絡人", demoCount: demoContactIds.size, totalCount: contacts.length },
    { table: "DistributorContact", label: "代理商聯絡人", demoCount: demoDistributorContactIds.size, totalCount: distributorContacts.length },
    { table: "Product", label: "產品型號", demoCount: demoProductIds.size, totalCount: products.length },
    { table: "PriceBook", label: "價目表版本", demoCount: demoPriceBookIds.size, totalCount: priceBooks.length },
    { table: "PriceBookEntry", label: "價目表明細", demoCount: demoPriceBookEntryIds.size, totalCount: priceBookEntries.length },
    { table: "SpecialPrice", label: "特價申請（SPO）", demoCount: demoSpecialPriceIds.size, totalCount: specialPrices.length },
    { table: "Opportunity", label: "商機", demoCount: demoOpportunityIds.size, totalCount: opportunities.length },
    { table: "StageChange", label: "階段異動", demoCount: demoStageChangeIds.size, totalCount: stageChanges.length },
    { table: "QuoteOrder", label: "報價與訂單", demoCount: demoQuoteOrderIds.size, totalCount: quoteOrders.length },
    { table: "Visit", label: "客戶拜訪", demoCount: demoVisitIds.size, totalCount: visits.length },
    { table: "PosSale", label: "POS 銷售", demoCount: demoPosSaleIds.size, totalCount: posSales.length },
    { table: "Shipment", label: "ERP 出貨", demoCount: demoShipmentIds.size, totalCount: shipments.length },
    { table: "InventoryOpening", label: "期初庫存", demoCount: demoInventoryOpeningIds.size, totalCount: inventoryOpenings.length },
    { table: "OpeningChangeRequest", label: "期初庫存異動申請", demoCount: demoOpeningChangeRequestIds.size, totalCount: openingChangeRequests.length },
    { table: "CustomerRegistration", label: "客戶報備", demoCount: demoCustomerRegistrationIds.size, totalCount: customerRegistrations.length },
    { table: "DistributorDocument", label: "代理商文件", demoCount: demoDistributorDocumentIds.size, totalCount: distributorDocuments.length },
    { table: "AnomalySignal", label: "異常訊號", demoCount: demoAnomalySignalIds.size, totalCount: anomalySignals.length },
    { table: "DistributorOrder", label: "代理商訂單", demoCount: demoDistributorOrderIds.size, totalCount: distributorOrders.length },
    { table: "AnnualTarget", label: "年度目標（佔位值）", demoCount: demoAnnualTargetIds.size, totalCount: annualTargets.length },
    { table: "User", label: "使用者帳號", demoCount: demoUserIds.size, totalCount: users.length },
  ];

  const notes: string[] = [
    "本報告僅為唯讀乾跑（dry-run），不會修改或刪除任何資料庫內容。",
    "產品型號（Product）僅在符合範例標記／seed 虛構型號清單，且完全未被任何非範例資料引用時才列入清除範圍。",
    "稽核紀錄（AuditLog）設有 SQLite 防竄改觸發器，若範例帳號留有稽核紀錄，實務上應改以停用（isActive=false）取代刪除。",
  ];
  if (skippedDemoProductIds.length > 0) {
    notes.push(`有 ${skippedDemoProductIds.length} 筆具範例特徵的產品型號因仍被非範例資料引用，已自動排除於清除清單之外。`);
  }
  if (blockers.length > 0) {
    notes.push("偵測到非範例資料引用範例實體之阻擋項目，請先改派負責業務或歸屬代理商後再評估清除。");
  }

  return {
    generatedAt: new Date().toISOString(),
    tables,
    blockers,
    notes,
  };
}

const PURGE_ORDER: readonly { table: string; label: string; note?: string }[] = [
  { table: "StageChange", label: "階段異動", note: "外鍵相依於 Opportunity、User" },
  { table: "DistributorOrder", label: "代理商訂單", note: "會連動刪除 DistributorOrderLine（相依於 QuoteOrder、SpecialPrice、Product）" },
  { table: "QuoteOrder", label: "報價與訂單", note: "需先清除 quoteId 非空之訂單，再清除來源報價單" },
  { table: "SpecialPrice", label: "特價申請（SPO）", note: "外鍵相依於 Distributor、Customer、Product、User" },
  { table: "Visit", label: "客戶拜訪", note: "外鍵相依於 Customer、User" },
  { table: "Opportunity", label: "商機", note: "外鍵相依於 Customer、Product、User" },
  { table: "PosSale", label: "POS 銷售", note: "外鍵相依於 Distributor、Customer、Product、User" },
  { table: "Shipment", label: "ERP 出貨", note: "外鍵相依於 Distributor、Product" },
  { table: "InventoryOpening", label: "期初庫存", note: "外鍵相依於 Distributor、Product、User" },
  { table: "OpeningChangeRequest", label: "期初庫存異動申請", note: "外鍵相依於 Distributor、Product、User" },
  { table: "CustomerRegistration", label: "客戶報備", note: "外鍵相依於 Distributor、Customer、User" },
  { table: "DistributorDocument", label: "代理商文件", note: "外鍵相依於 Distributor、User（清除紀錄時須另評估實體檔案清理）" },
  { table: "AnomalySignal", label: "異常訊號", note: "外鍵相依於 Distributor、Product" },
  { table: "PriceBookEntry", label: "價目表明細", note: "外鍵相依於 PriceBook、Product" },
  { table: "PriceBook", label: "價目表版本", note: "會連動刪除所屬 PriceBookEntry；清除完明細後移除範例價目表" },
  { table: "Contact", label: "客戶聯絡人", note: "外鍵相依於 Customer" },
  { table: "Customer", label: "客戶", note: "會連動清除 CustomerAlias；外鍵相依於 Distributor、User" },
  { table: "DistributorContact", label: "代理商聯絡人", note: "外鍵相依於 Distributor" },
  { table: "Product", label: "產品型號", note: "僅含未被非範例資料引用之範例料號" },
  { table: "Distributor", label: "代理商", note: "刪除前須先解除範例代理商帳號之 User.distributorId 關聯" },
  { table: "AnnualTarget", label: "年度目標（佔位值）", note: "僅含 isPlaceholder=true 之佔位目標" },
  { table: "User", label: "使用者帳號", note: "最後處理；若有 AuditLog 或匯入批次關聯，建議改為停用（isActive=false）而非刪除" },
];

/**
 * 依外鍵相依由子到父規劃範例資料清除順序（僅產生計畫，不執行任何刪除）。
 */
export function planDemoPurge(report: DemoReport): DemoPurgeStep[] {
  const byTable = new Map(report.tables.map((t) => [t.table, t]));
  return PURGE_ORDER.map((item, idx) => {
    const summary = byTable.get(item.table);
    return {
      order: idx + 1,
      table: item.table,
      label: summary?.label ?? item.label,
      demoCount: summary?.demoCount ?? 0,
      ...(item.note ? { note: item.note } : {}),
    };
  });
}
