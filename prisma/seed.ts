/**
 * 範例資料種子（規格 v0.4）。所有公司、代理商、客戶名稱皆為虛構並標示「（範例）」；產品型號為虛構（ZQ 系列），非真實型號。
 * 固定亂數種子（mulberry32）；日期以執行當天（Asia/Taipei）為基準，同一天重跑結果一致。
 * 清除舊資料時會先移除 AuditLog 的 trigger（僅限 seed reset），完成後重新安裝。
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ensureStageAliases } from "../lib/import/stage-alias";
import { roundUnitPrice } from "../lib/format";
import { dropAuditTriggers, installAuditTriggers } from "./triggers";

const prisma = new PrismaClient();

function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261118);
const rint = (min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min;
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)];
const chance = (p: number) => rnd() < p;
const r2 = (v: number) => roundUnitPrice(v); // 單價一律兩位小數（USD，與全站相同捨入規則）
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- 日期（Asia/Taipei） ----------
const fmtTP = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" });
const TODAY_STR = fmtTP.format(new Date()); // YYYY-MM-DD
const TODAY = new Date(`${TODAY_STR}T00:00:00+08:00`);
const DAY = 86400000;
/** 台北時區 today + n 天的 00:00 */
const dayOff = (n: number) => new Date(TODAY.getTime() + n * DAY);
/** 台北 today + n 天的某小時 */
const atHour = (n: number, h: number) => new Date(TODAY.getTime() + n * DAY + h * 3600000);
const [TY, TM] = TODAY_STR.split("-").map(Number);
function monthStr(offset: number) {
  const d = new Date(Date.UTC(TY, TM - 1 + offset, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
const ymCompact = (d: Date) => fmtTP.format(d).slice(0, 7).replace("-", "");

async function clearAll() {
  await dropAuditTriggers(prisma); // 僅 seed reset 允許
  await prisma.auditLog.deleteMany();
  await prisma.distributorOrderLine.deleteMany();
  await prisma.distributorOrder.deleteMany();
  await prisma.specialPrice.deleteMany();
  await prisma.priceBookEntry.deleteMany();
  await prisma.priceBook.deleteMany();
  await prisma.session.deleteMany();
  await prisma.backupCode.deleteMany();
  await prisma.distributorDocument.deleteMany();
  await prisma.openingChangeRequest.deleteMany();
  await prisma.customerRegistration.deleteMany();
  await prisma.stageChange.deleteMany();
  await prisma.quoteOrder.deleteMany({ where: { quoteId: { not: null } } });
  await prisma.quoteOrder.deleteMany();
  await prisma.visit.deleteMany();
  await prisma.opportunity.deleteMany();
  await prisma.posSale.deleteMany();
  await prisma.shipment.deleteMany();
  await prisma.inventoryOpening.deleteMany();
  await prisma.contact.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.distributorContact.deleteMany();
  await prisma.user.deleteMany();
  await prisma.distributor.deleteMany();
  await prisma.product.deleteMany();
  await prisma.stageAlias.deleteMany();
  await prisma.pipelineStage.deleteMany();
  await prisma.annualTarget.deleteMany();
}

async function main() {
  await clearAll();
  const pw = await bcrypt.hash("demo1234", 10);

  // ---------- 階段 ----------
  const stageDefs = [
    ["NBO", 10, "#94a3b8", false, false], ["Pending", 20, "#60a5fa", false, false], ["EVB", 40, "#38bdf8", false, false],
    ["DI", 60, "#a78bfa", false, false], ["DW", 70, "#c084fc", false, false], ["PR", 80, "#f59e0b", false, false], ["MP", 100, "#10b981", true, false], ["Fail", 0, "#ef4444", false, true],
  ] as const;
  const stages = [];
  for (const [i, [name, probability, color, isWon, isLost]] of stageDefs.entries())
    { const st = await prisma.pipelineStage.create({ data: { name, probability, sortOrder: i + 1, color, isWon, isLost } }); if (name !== "DW") stages.push(st); } // 示範商機沿用原 7 階段索引
  await ensureStageAliases(prisma);

  // ---------- 代理商（兩岸各 3） ----------
  const mkUser = (email: string, name: string, role: string, region: string, extra: object = {}) =>
    prisma.user.create({ data: { email, name, role, region, passwordHash: pw, ...extra } });
  const admin = await mkUser("admin@demo.tw", "處長（管理者）", "ADMIN", "TW", { isDivisionHead: true });
  const mgr = await mkUser("manager@demo.tw", "王經理", "MANAGER", "TW", { isDivisionHead: true });
  const mgr2 = await mkUser("manager2@demo.tw", "張經理", "MANAGER", "CN");
  const repTw1 = await mkUser("rep.tw1@demo.tw", "林志強", "REP", "TW");
  const repTw2 = await mkUser("rep.tw2@demo.tw", "蔡雅惠", "REP", "TW");
  const repCn1 = await mkUser("rep.cn1@demo.tw", "陳偉", "REP", "CN");
  const repCn2 = await mkUser("rep.cn2@demo.tw", "劉芳", "REP", "CN");
  const reps = { TW: [repTw1, repTw2], CN: [repCn1, repCn2] };

  const distDefs = [
    ["（範例）宏碩電子股份有限公司", "D-HS-TW", "TW", repTw1], ["（範例）聯鑫科技股份有限公司", "D-LX-TW", "TW", repTw2], ["（範例）大統通路有限公司", "D-DT-TW", "TW", repTw1],
    ["（範例）深圳南航電子有限公司", "D-NH-CN", "CN", repCn1], ["（範例）上海銳通科技有限公司", "D-RT-CN", "CN", repCn2], ["（範例）北京華拓電子有限公司", "D-HT-CN", "CN", repCn1],
  ] as const;
  const dists = [];
  for (const [i, [name, code, region, owner]] of distDefs.entries()) {
    dists.push(await prisma.distributor.create({
      data: {
        name, code, region, ownerId: owner.id, note: "（範例）虛構代理商資料",
        portalSlug: code, brandColor: ["#2563eb", "#0d9488", "#9333ea", "#dc2626", "#d97706", "#0891b2"][i],
        contractStart: dayOff(-300 - i * 20), contractEnd: dayOff(400 - i * 30), paymentTerms: pick(["Net 30", "Net 45", "Net 60", "OA 90"]),
        creditLimit: pick([300000, 500000, 800000, 1000000]), rebateRate: pick([0, 0.02, 0.03, 0.05]),
        contacts: { create: [{ name: `${name.slice(4, 6)}業務窗口（範例）`, title: "Sales Director", email: `sales${i + 1}@example.invalid`, phone: "02-0000-000" + i, isPrimary: true }, { name: `${name.slice(4, 6)}技術窗口（範例）`, title: "FAE", email: `fae${i + 1}@example.invalid` }] },
      },
    }));
  }
  // 代理商入口帳號：以 username 登入 /partner/<入口代碼>/login；密碼符合代理商政策（≥12 碼、三類字元、不含帳號）；一律強制 MFA（首次登入綁定）
  const partnerPw = await bcrypt.hash("Partner#Demo2026", 10);
  await prisma.user.create({ data: { email: "dist.tw@demo.tw", username: "demo.hs", name: "台灣代理商帳號", role: "DISTRIBUTOR", region: "TW", passwordHash: partnerPw, distributorId: dists[0].id } });
  await prisma.user.create({ data: { email: "dist.cn@demo.tw", username: "demo.nh", name: "大陸代理商帳號", role: "DISTRIBUTOR", region: "CN", passwordHash: partnerPw, distributorId: dists[3].id } });

  // ---------- 產品（虛構型號） ----------
  const prodDefs: [string, string, number][] = [
    ["ZQ1101", "Codec", 0.85], ["ZQ1105", "Codec", 1.2], ["ZQ2200", "DSP", 2.4], ["ZQ2210", "DSP", 3.1], ["ZQ3300", "Amplifier", 0.65],
    ["ZQ3310", "Amplifier", 0.92], ["ZQ3350", "Amplifier", 1.45], ["ZQ4100", "ADC", 0.78], ["ZQ4120", "ADC", 1.05], ["ZQ5100", "DAC", 0.88],
    ["ZQ5150", "DAC", 1.6], ["ZQ6100", "USB Audio", 0.55], ["ZQ6200", "USB Audio", 0.95], ["ZQ7100", "Audio SoC", 2.8], ["ZQ7200", "Audio SoC", 3.5],
  ];
  const products = [];
  for (const [model, family, asp] of prodDefs)
    products.push(await prisma.product.create({ data: { model, family, asp, floorPrice: r2(asp * 0.82), specLink: `https://example.invalid/spec/${model}` } }));

  // 示範 Price Book（虛構數字，非真實價格）：Disty Cost = ASP×0.7；<1Ku/1–10Ku/11–30Ku 為對終端參考價
  const demoBook = await prisma.priceBook.create({ data: { name: "示範 Price Book（虛構）", kind: "EXTERNAL", effectiveDate: new Date("2025-01-01T00:00:00+08:00"), status: "CURRENT", source: "DEMO", note: "示範資料，非真實價格" } });
  for (const [i, [, , asp]] of prodDefs.entries())
    await prisma.priceBookEntry.create({ data: { priceBookId: demoBook.id, productId: products[i].id, distyCost: r2(asp * 0.7), priceLt1k: r2(asp * 1.1), price1to10k: r2(asp), price11to30k: r2(asp * 0.92) } });

  // ---------- 客戶（約 60） ----------
  const stems: [string, string][] = [
    ["Aurora", "極光"], ["Boreal", "北辰"], ["Cobalt", "鈷藍"], ["Delta Wave", "三角洲"], ["Evergreen Audio", "長青音響"], ["Fjord", "峽灣"], ["Garnet", "石榴"], ["Horizon", "地平"],
    ["Ivory", "象牙"], ["Jasper", "碧玉"], ["Kestrel", "紅隼"], ["Lumen", "流明"], ["Meridian", "子午"], ["Nimbus", "雨雲"], ["Opal", "歐泊"], ["Polaris", "北極星"],
    ["Quartz", "石英"], ["Radiant", "輝映"], ["Sierra", "山脊"], ["Tidal", "潮汐"], ["Umbra", "暗影"], ["Vertex", "頂點"], ["Willow", "柳岸"], ["Xenon", "氙光"],
    ["Yonder", "遠方"], ["Zephyr", "西風"], ["Amber", "琥珀"], ["Breeze", "微風"], ["Crest", "巔峰"], ["Dune", "沙丘"], ["Echo", "迴聲"], ["Flint", "燧石"],
    ["Glacier", "冰川"], ["Harbor", "港灣"], ["Iris", "鳶尾"], ["Juno", "朱諾"], ["Kite", "風箏"], ["Lotus", "蓮華"], ["Mosaic", "拼貼"], ["Nova", "新星"],
    ["Orbit", "軌道"], ["Prism", "稜鏡"], ["Quest", "探索"], ["Ripple", "漣漪"], ["Summit", "峰會"], ["Torch", "火炬"], ["Unity", "合一"], ["Vista", "遠景"],
    ["Wave", "波動"], ["Xylo", "木琴"], ["Yarrow", "蓍草"], ["Zenith", "天頂"], ["Argon", "氬光"], ["Beacon", "燈塔"], ["Cinder", "餘燼"], ["Drift", "漂流"],
    ["Ember", "星火"], ["Flare", "耀斑"], ["Grove", "林間"], ["Haven", "避風"],
  ];
  const statuses = ["REGISTERED", "DEVELOPING", "DEVELOPING", "ACTIVE", "ACTIVE", "ACTIVE", "PAUSED"] as const;
  const tiers = ["A", "A", "B", "B", "B", "C", "C", "C", "C", "C"] as const;
  const customers: { id: string; region: "TW" | "CN"; ownerId: string; distributorId: string | null }[] = [];
  const shuffledStems = shuffle(stems);
  for (let i = 0; i < 60; i++) {
    const region: "TW" | "CN" = i < 30 ? "TW" : "CN";
    const [en, zh] = shuffledStems[i];
    const viaDist = chance(0.6);
    const d = viaDist ? pick(dists.filter((x) => x.region === region)) : null;
    const owner = d ? d.ownerId! : pick(reps[region]).id;
    const tw = region === "TW";
    const c = await prisma.customer.create({
      data: {
        name: `（範例）${en} ${tw ? "Electronics Co., Ltd." : "Technology Co., Ltd."}`,
        nameZh: `（範例）${zh}${tw ? "電子股份有限公司" : "科技有限公司"}`,
        region, distributorId: d?.id ?? null, ownerId: owner, tier: pick(tiers), status: pick(statuses),
        contact: `${pick(["陳", "林", "黃", "張", "李", "王", "吳", "劉"])}${pick(["經理", "副理", "工程師", "採購"])}（範例）`,
        note: chance(0.3) ? "（範例）備註：依週會紀錄補入，細節待業務確認。" : null,
        contacts: chance(0.5) ? { create: [{ name: `聯絡人${i + 1}（範例）`, title: pick(["PM", "FAE", "採購", "Sales Director"]), email: `contact${i + 1}@example.invalid`, phone: `0900-000-${String(100 + i)}` }] } : undefined,
      },
    });
    customers.push({ id: c.id, region, ownerId: owner, distributorId: d?.id ?? null });
  }

  // ---------- 商機 40 + 階段異動 ----------
  const apps = ["TWS 耳機", "智慧音箱", "Soundbar", "車用音響", "筆電", "電競耳機", "會議系統", "專業音響", "USB 周邊"];
  const stagePlan = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6];
  const lostReasons = ["價格競爭力不足，客戶改用競品方案", "客戶專案取消", "規格不符（缺少必要功能）", "客戶改採 SoC 整合方案"];
  const opps: { id: string; customerId: string; productId: string; price: number; qty: number; ownerId: string; stageIdx: number }[] = [];
  for (let i = 0; i < 40; i++) {
    const cust = customers[(i * 7 + 3) % customers.length];
    const prod = pick(products);
    const si = stagePlan[i];
    const stage = stages[si];
    const qty = pick([20000, 50000, 80000, 120000, 200000, 350000, 500000, 800000, 1200000]);
    const price = r2(prod.asp * (0.92 + rnd() * 0.16));
    // 預計量產月：量產者在過去/本月；其他 +1~+14 月
    const closeMonth = si === 5 ? monthStr(-rint(0, 2)) : si === 6 ? monthStr(rint(1, 8)) : monthStr(rint(1, 14));
    const o = await prisma.opportunity.create({
      data: {
        customerId: cust.id, productId: prod.id, application: pick(apps), stageId: stage.id, qty, price, closeMonth, ownerId: cust.ownerId,
        nextStep: si === 5 ? "追蹤首批訂單與出貨" : si === 6 ? null : pick(["安排工程樣品送測", "與客戶 PM 確認規格", "報價並確認量產時程", "安排 FAE 現場支援", "追蹤客戶 layout 進度", "確認試產良率"]),
        lostReason: si === 6 ? pick(lostReasons) : null,
        competitor: chance(0.5) ? pick(["Realtek", "TI", "Cirrus Logic", "ESS", "Qualcomm"]) : null,
        createdAt: dayOff(-rint(40, 150)),
      },
    });
    opps.push({ id: o.id, customerId: cust.id, productId: prod.id, price, qty, ownerId: cust.ownerId, stageIdx: si });
    // 階段異動：Lead → … → 目前；失敗者為 Lead→…→失敗。最後一筆時間分散（前 14 筆在本週內）
    const path = si === 6 ? [0, 1, 6] : Array.from({ length: si + 1 }, (_, k) => k);
    let t = i < 14 ? -rint(0, 2) : -rint(3, 25);
    const times: number[] = [];
    for (let k = path.length - 1; k >= 0; k--) { times[k] = t; t -= rint(8, 25); }
    for (let k = 0; k < path.length; k++) {
      await prisma.stageChange.create({
        data: {
          opportunityId: o.id, fromStageId: k === 0 ? null : stages[path[k - 1]].id, toStageId: stages[path[k]].id, userId: cust.ownerId,
          reason: k === 0 ? "建立商機" : path[k] === 6 ? o.lostReason : pick(["客戶確認進入下一階段", "樣品測試通過", "規格定案", "客戶提供 layout 時程", null as unknown as string]),
          createdAt: atHour(times[k], 2 + rint(0, 8)),
        },
      });
    }
  }

  // ---------- 報價 / 訂單 ----------
  const live = opps.filter((o) => o.stageIdx >= 2 && o.stageIdx <= 5);
  let qSeq = 0;
  const numbers: Record<string, number> = {};
  const nextNo = (prefix: string, d: Date) => { const k = `${prefix}-${ymCompact(d)}`; numbers[k] = (numbers[k] ?? 0) + 1; return `${k}-${String(numbers[k]).padStart(4, "0")}`; };
  const quoteStatuses = ["PENDING", "PENDING", "PENDING", "CONFIRMED", "CONFIRMED", "CONFIRMED", "CONFIRMED", "CONFIRMED", "CANCELLED", "PENDING_APPROVAL", "PENDING_APPROVAL", "REJECTED", "PENDING", "CONFIRMED", "PENDING", "CANCELLED"];
  const confirmedQuotes: { id: string; o: (typeof opps)[number] }[] = [];
  for (const status of quoteStatuses) {
    const o = live[qSeq++ % live.length];
    const prod = products.find((p) => p.id === o.productId)!;
    const date = dayOff(-rint(2, 70));
    const belowFloor = status === "PENDING_APPROVAL" || status === "REJECTED";
    const price = belowFloor ? r2(prod.floorPrice * 0.93) : r2(Math.max(prod.floorPrice, o.price) * (1 + rnd() * 0.05));
    const approved = status !== "PENDING_APPROVAL" && status !== "REJECTED" ? false : false;
    const q = await prisma.quoteOrder.create({
      data: {
        number: nextNo("Q", date), type: "QUOTE", customerId: o.customerId, opportunityId: o.id, productId: o.productId, qty: Math.round(o.qty / 4), price, status, date, ownerId: o.ownerId,
        floorAtQuote: belowFloor ? prod.floorPrice : null,
        approvedById: status === "REJECTED" ? mgr.id : null, approvedAt: status === "REJECTED" ? atHour(-1, 3) : null, approvalNote: status === "REJECTED" ? "（範例）低於底價幅度過大，請重新評估" : null,
        note: chance(0.3) ? "（範例）含 MOQ 與交期說明" : null,
      },
    });
    void approved;
    if (status === "CONFIRMED") confirmedQuotes.push({ id: q.id, o });
  }
  // 4 份確認報價轉訂單，另 2 筆直接訂單
  for (const [i, cq] of confirmedQuotes.slice(0, 4).entries()) {
    const q = await prisma.quoteOrder.findUniqueOrThrow({ where: { id: cq.id } });
    const date = dayOff(-rint(1, 25));
    await prisma.quoteOrder.create({
      data: { number: nextNo("SO", date), type: "ORDER", customerId: q.customerId, opportunityId: q.opportunityId, productId: q.productId, qty: q.qty, price: q.price, status: i % 2 ? "SHIPPED" : "CONFIRMED", date, ownerId: q.ownerId, quoteId: q.id },
    });
  }
  for (let i = 0; i < 2; i++) {
    const o = opps.filter((x) => x.stageIdx === 5)[i];
    const date = dayOff(-rint(3, 40));
    await prisma.quoteOrder.create({
      data: { number: nextNo("SO", date), type: "ORDER", customerId: o.customerId, opportunityId: o.id, productId: o.productId, qty: Math.round(o.qty / 6), price: o.price, status: i ? "SHIPPED" : "CONFIRMED", date, ownerId: o.ownerId, note: "（範例）ERP 帶入訂單" },
    });
  }

  // ---------- 拜訪待辦（含逾期） ----------
  const kinds = ["VISIT", "PHONE", "VIDEO", "EMAIL", "EXPO"];
  const summaries = ["討論 Design-in 時程與樣品規格", "確認客戶新專案需求與預估量", "協助排除樣品測試問題", "拜訪客戶工程團隊，介紹新產品線", "跟進報價與交期", "與代理商共同拜訪終端客戶", "確認試產排程與良率目標"];
  const decisions = ["同意於下週提供工程樣品", "客戶將於月底決定方案", "雙方確認以 ZQ 系列進入評估", "價格需再與處長討論", "等待客戶 layout 回覆"];
  const followUps = ["寄出報價單與規格書", "安排 FAE 到客戶端支援", "確認樣品出貨", "追蹤客戶測試結果", "更新商機階段並回報主管", "與代理商確認庫存與備貨"];
  let overdueMade = 0;
  for (let i = 0; i < 56; i++) {
    const cust = customers[(i * 5 + 1) % customers.length];
    const hasFollow = chance(0.75);
    let dateOff = -rint(0, 34); if (i < 12) dateOff = -rint(0, 2); // 本週內有紀錄
    let due: Date | null = null, done = false;
    if (hasFollow) {
      if (overdueMade < 9 && i % 5 === 0) { due = dayOff(-rint(1, 12)); done = false; overdueMade++; }
      else if (i % 4 === 1) { due = dayOff(rint(0, 6)); done = false; }
      else if (i % 4 === 2) { due = dayOff(rint(7, 21)); done = false; }
      else { due = dayOff(dateOff + rint(3, 10)); done = true; }
      if (done && due > TODAY) due = dayOff(-1);
    }
    await prisma.visit.create({
      data: {
        date: dayOff(dateOff), customerId: cust.id, ownerId: cust.ownerId, kind: pick(kinds), summary: `（範例）${pick(summaries)}`,
        decision: chance(0.7) ? `（範例）${pick(decisions)}` : null, followUp: hasFollow ? `（範例）${pick(followUps)}` : null, due, done, doneAt: done ? due : null,
      },
    });
  }

  // ---------- 期初庫存 / 出貨 / POS ----------
  // 範例：代理商報備（待審）、期初庫存修改申請
  await prisma.customerRegistration.create({ data: { distributorId: dists[0].id, nameEn: "Zephyr Audio Co., Ltd.", nameZh: "（範例）西風音響", contactName: "（範例）王小姐", contactInfo: "demo@example.invalid", application: "電競耳機", estQty: 120000, submittedById: (await prisma.user.findUniqueOrThrow({ where: { email: "dist.tw@demo.tw" } })).id } });
  const userByEmail = async (e: string) => (await prisma.user.findUniqueOrThrow({ where: { email: e } })).id;
  const distUserId: Record<number, string> = { 0: await userByEmail("dist.tw@demo.tw"), 3: await userByEmail("dist.cn@demo.tw") };
  for (const [di, d] of dists.entries()) {
    const picks = shuffle(products).slice(0, 6);
    const filler = distUserId[di] ?? d.ownerId!;
    const custs = customers.filter((c) => c.distributorId === d.id);
    for (const p of picks) {
      await prisma.inventoryOpening.create({ data: { distributorId: d.id, productId: p.id, qty: rint(4, 20) * 1000, filledAt: dayOff(-200), filledById: filler } });
      for (let m = 6; m >= 0; m--) {
        // 每月出貨一次；POS 約出貨量的 70~95%（當月資料不計入庫存推算）
        const shipQty = rint(3, 15) * 1000;
        const shipDate = dayOff(-m * 30 - rint(0, 8));
        if (m > 0 || chance(0.5)) await prisma.shipment.create({ data: { distributorId: d.id, productId: p.id, qty: shipQty, shipDate } });
        if (custs.length) {
          const pos = Math.round(shipQty * (0.7 + rnd() * 0.25));
          const half = Math.round(pos / 2);
          for (const q of [half, pos - half])
            await prisma.posSale.create({ data: { distributorId: d.id, customerId: pick(custs).id, productId: p.id, qty: q, saleDate: dayOff(-m * 30 - rint(0, 25)), submittedById: filler } });
        }
      }
    }
  }

  // ---------- 年度目標（對照 2027 BP；佔位值） ----------
  // 示範 SPO：台灣代理商 ZQ1101 特價（已核准，核准量 50,000）
  await prisma.specialPrice.create({ data: { distributorId: dists[0].id, productId: products[0].id, newCost: r2(0.85 * 0.6), validFrom: new Date("2025-01-01T00:00:00+08:00"), validTo: null, approvedQty: 50000, projectName: "（範例）專案", status: "APPROVED", requestedById: mgr.id, approvedById: admin.id, approvedAt: new Date(), note: "示範特價", source: "DEMO" } });
  await prisma.annualTarget.create({ data: { year: 2027, amount: 1_000_000, isPlaceholder: true, updatedById: admin.id } });

  // ---------- 範例稽核紀錄 ----------
  const logs = [
    [admin.id, "LOGIN", "User", admin.id], [mgr.id, "LOGIN", "User", mgr.id], [repTw1.id, "LOGIN", "User", repTw1.id],
    [mgr.id, "EXPORT", "Report", "pipeline"], [admin.id, "UPDATE", "AnnualTarget", "2027"], [mgr.id, "APPROVE", "QuoteOrder", "demo"],
    [repTw1.id, "VIEW", "Customer", customers[0].id], [repCn1.id, "CREATE", "Visit", "demo"], [mgr2.id, "VIEW", "Distributor", dists[3].id],
  ] as const;
  for (const [i, [userId, action, tableName, recordId]] of logs.entries())
    await prisma.auditLog.create({ data: { userId, action, tableName, recordId, time: atHour(-i, 1 + i), detail: JSON.stringify({ note: "（範例）種子稽核紀錄" }) } });

  await installAuditTriggers(prisma); // 重新安裝：AuditLog 只增不改

  // 稽核告警示範：一筆大量匯出（> 1000 列）
  await prisma.auditLog.create({ data: { userId: admin.id, action: "EXPORT", tableName: "Report", recordId: "pipeline", time: atHour(-1, 11), detail: JSON.stringify({ rows: 5200, note: "（範例）大量匯出告警" }) } });
  const counts = {
    users: await prisma.user.count(), distributors: await prisma.distributor.count(), customers: await prisma.customer.count(),
    products: await prisma.product.count(), opportunities: await prisma.opportunity.count(), stageChanges: await prisma.stageChange.count(),
    quoteOrders: await prisma.quoteOrder.count(), visits: await prisma.visit.count(), overdueVisits: await prisma.visit.count({ where: { done: false, due: { lt: TODAY } } }),
    openings: await prisma.inventoryOpening.count(), shipments: await prisma.shipment.count(), pos: await prisma.posSale.count(),
  };
  console.log("Seed 完成：", counts);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
