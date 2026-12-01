import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { forecastAmount } from "@/lib/forecast";
import { scope, seesAll, type SessionUser } from "@/lib/scope";
import { csvCell } from "@/lib/csv";
import { computeInventory } from "@/lib/inventory";
import { calcLineTotal, formatDate, parseDateInput } from "@/lib/format";
import { CUSTOMER_STATUS_LABEL, DOC_TYPE_LABEL, REGION_LABEL, VISIT_KIND_LABEL, docStatusLabel, type RegionFilter } from "@/lib/constants";

export const REPORT_TYPES = [
  ["pipeline", "商機管線明細"], ["forecast", "Forecast（月 × 產品）"], ["orders", "報價/訂單"],
  ["visits", "拜訪/待辦"], ["customers", "客戶清單"], ["inventory", "代理商推算庫存"],
] as const;
export type ReportType = (typeof REPORT_TYPES)[number][0];

export type ReportParams = { type: ReportType; from: string; to: string; region: string; owner: string; distributor: string; stage: string };
export type Cell = string | number;
export type ReportResult = { title: string; headers: string[]; rows: Cell[][] };

const id40 = (v: string) => v.slice(0, 40);
const dateOk = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");

export function parseParams(get: (k: string) => string): ReportParams {
  const t = get("type");
  const type = (REPORT_TYPES.some((x) => x[0] === t) ? t : "pipeline") as ReportType;
  const region = get("region");
  return {
    type, from: dateOk(get("from")), to: dateOk(get("to")), region: region === "TW" || region === "CN" ? region : "",
    owner: id40(get("owner")), distributor: id40(get("distributor")), stage: id40(get("stage")),
  };
}

/** 實際套用的 where 全部經 scope.*：業務只會取得自己的資料；owner 篩選僅對 ADMIN/MANAGER 有效 */
export async function runReport(s: SessionUser, f: RegionFilter, p: ReportParams): Promise<ReportResult> {
  const region: RegionFilter = (p.region as RegionFilter) || f;
  // REP 一律強制為本人（不可由參數覆蓋）；ADMIN/MANAGER 才可指定他人
  const owner = s.role === "REP" ? s.userId : seesAll(s) && p.owner ? p.owner : "";
  const from = parseDateInput(p.from), toExcl = p.to ? new Date(parseDateInput(p.to)!.getTime() + 86400000) : null;
  const monthFrom = p.from.slice(0, 7), monthTo = p.to.slice(0, 7);
  const dateRange = (from || toExcl) ? { ...(from ? { gte: from } : {}), ...(toExcl ? { lt: toExcl } : {}) } : undefined;

  if (p.type === "pipeline" || p.type === "forecast") {
    const where: Prisma.OpportunityWhereInput = {
      AND: [
        scope.opportunity(s, region),
        owner ? { ownerId: owner } : {},
        p.stage ? { stageId: p.stage } : {},
        p.distributor ? { customer: { distributorId: p.distributor } } : {},
        monthFrom || monthTo ? { closeMonth: { ...(monthFrom ? { gte: monthFrom } : {}), ...(monthTo ? { lte: monthTo } : {}) } } : {},
      ],
    };
    const opps = await prisma.opportunity.findMany({
      where, orderBy: [{ closeMonth: "asc" }, { createdAt: "asc" }],
      select: {
        qty: true, price: true, closeMonth: true, application: true, nextStep: true, competitor: true,
        customer: { select: { name: true, region: true, distributor: { select: { name: true } } } },
        product: { select: { model: true } }, owner: { select: { name: true } }, stage: { select: { name: true, probability: true } },
      },
    });
    if (p.type === "pipeline") {
      return {
        title: "商機管線明細",
        headers: ["區域", "客戶", "代理商", "產品型號", "應用", "階段", "機率(%)", "預估總量", "單價(USD)", "預計量產月", "Forecast(USD)", "業務", "下一步"],
        rows: opps.map((o) => [REGION_LABEL[o.customer.region] ?? o.customer.region, o.customer.name, o.customer.distributor?.name ?? "直銷", o.product.model, o.application ?? "", o.stage.name, o.stage.probability, o.qty, o.price, o.closeMonth, forecastAmount(o.qty, o.price, o.stage.probability), o.owner.name, o.nextStep ?? ""]),
      };
    }
    const cells = new Map<string, number>();
    const months = new Set<string>(), models = new Set<string>();
    for (const o of opps) {
      const k = `${o.closeMonth}|${o.product.model}`;
      cells.set(k, Math.round(((cells.get(k) ?? 0) + forecastAmount(o.qty, o.price, o.stage.probability)) * 100) / 100);
      months.add(o.closeMonth); models.add(o.product.model);
    }
    const ms = [...months].sort(), ps = [...models].sort();
    return {
      title: "Forecast（預計量產月 × 產品，USD）",
      headers: ["預計量產月", ...ps, "合計"],
      rows: [
        ...ms.map((m) => [m, ...ps.map((x) => Math.round(cells.get(`${m}|${x}`) ?? 0)), Math.round(ps.reduce((a, x) => a + (cells.get(`${m}|${x}`) ?? 0), 0))] as Cell[]),
        ...(ms.length ? [["合計", ...ps.map((x) => Math.round(ms.reduce((a, m) => a + (cells.get(`${m}|${x}`) ?? 0), 0))), Math.round([...cells.values()].reduce((a, b) => a + b, 0))] as Cell[]] : []),
      ],
    };
  }

  if (p.type === "orders") {
    const rows = await prisma.quoteOrder.findMany({
      where: { AND: [scope.quoteOrder(s, region), owner ? { ownerId: owner } : {}, p.distributor ? { customer: { distributorId: p.distributor } } : {}, dateRange ? { date: dateRange } : {}] },
      orderBy: { date: "desc" },
      select: { number: true, type: true, status: true, date: true, qty: true, price: true, customer: { select: { name: true } }, product: { select: { model: true } }, owner: { select: { name: true } } },
    });
    return {
      title: "報價/訂單",
      headers: ["單號", "類型", "客戶", "產品型號", "數量", "單價(USD)", "金額(USD)", "狀態", "日期", "業務"],
      rows: rows.map((r) => [r.number, DOC_TYPE_LABEL[r.type] ?? r.type, r.customer.name, r.product.model, r.qty, r.price, calcLineTotal(r.price, r.qty), docStatusLabel(r.type, r.status), formatDate(r.date), r.owner.name]),
    };
  }

  if (p.type === "visits") {
    const rows = await prisma.visit.findMany({
      where: { AND: [scope.visit(s, region), owner ? { ownerId: owner } : {}, p.distributor ? { customer: { distributorId: p.distributor } } : {}, dateRange ? { date: dateRange } : {}] },
      orderBy: { date: "desc" },
      select: { date: true, kind: true, summary: true, decision: true, followUp: true, due: true, done: true, customer: { select: { name: true } }, owner: { select: { name: true } } },
    });
    return {
      title: "拜訪/待辦",
      headers: ["日期", "客戶", "方式", "業務", "內容摘要", "決議", "待辦事項", "到期日", "完成"],
      rows: rows.map((r) => [formatDate(r.date), r.customer.name, VISIT_KIND_LABEL[r.kind] ?? r.kind, r.owner.name, r.summary, r.decision ?? "", r.followUp ?? "", r.due ? formatDate(r.due) : "", r.done ? "是" : "否"]),
    };
  }

  if (p.type === "customers") {
    // 不含聯絡窗口與聯絡人 Email/電話（個資）
    const rows = await prisma.customer.findMany({
      where: { AND: [scope.customer(s, region), owner ? { ownerId: owner } : {}, p.distributor ? { distributorId: p.distributor } : {}, dateRange ? { createdAt: dateRange } : {}] },
      orderBy: { name: "asc" },
      select: { name: true, nameZh: true, region: true, tier: true, status: true, distributor: { select: { name: true } }, owner: { select: { name: true } }, createdAt: true },
    });
    return {
      title: "客戶清單",
      headers: ["名稱", "中文名稱", "區域", "代理商", "等級", "狀態", "負責業務", "建立日期"],
      rows: rows.map((r) => [r.name, r.nameZh ?? "", REGION_LABEL[r.region] ?? r.region, r.distributor?.name ?? "直銷", r.tier, CUSTOMER_STATUS_LABEL[r.status] ?? r.status, r.owner.name, formatDate(r.createdAt)]),
    };
  }

  // inventory：scope.distributor（業務只有自己負責的代理商）
  const dists = await prisma.distributor.findMany({
    where: { AND: [scope.distributor(s, region), p.distributor ? { id: p.distributor } : {}, owner ? { ownerId: owner } : {}] },
    orderBy: { name: "asc" }, select: { id: true, name: true },
  });
  const rows: Cell[][] = [];
  let cutoffLabel = "";
  for (const d of dists) {
    const inv = await computeInventory(d.id);
    cutoffLabel = formatDate(new Date(inv.cutoff.getTime() - 86400000));
    for (const r of inv.rows) rows.push([d.name, r.model, r.family, r.opening, r.shipped, r.pos, r.stock]);
  }
  return {
    title: `代理商推算庫存（截至上月底${cutoffLabel ? ` ${cutoffLabel}` : ""}；期初 + 出貨 − POS）`,
    headers: ["代理商", "產品型號", "系列", "期初庫存", "原廠出貨累計", "POS 銷售累計", "推算庫存"],
    rows,
  };
}

export function toCsv(r: ReportResult): string {
  return "﻿" + [r.headers, ...r.rows].map((row) => row.map((c) => csvCell(c)).join(",")).join("\r\n") + "\r\n";
}
