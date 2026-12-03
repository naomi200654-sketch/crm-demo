import "server-only";
import { prisma } from "@/lib/prisma";
import { calcLineTotal, parseDateInput, toDateInput } from "@/lib/format";
import { loadForecastRows, sumForecast } from "@/lib/forecast";
import { scope, seesAll, type SessionUser } from "@/lib/scope";
import type { RegionFilter } from "@/lib/constants";

/** 今天（台北）00:00 */
export function todayStart(now = new Date()): Date {
  return parseDateInput(toDateInput(now))!;
}

/**
 * 總覽資料。全處數字（Forecast、漏斗、區域、排行、代理商客戶數）只回傳「彙總數字」，
 * 不回傳任何他人的客戶/商機明細；待辦明細一律經 scope.visit。
 */
export async function loadDashboard(s: SessionUser, f: RegionFilter, year: number) {
  const today = todayStart();
  const in7 = new Date(today.getTime() + 8 * 86400000); // due < 今天+8 日 = 7 天內（含今天）
  const allRows = await loadForecastRows({}); // 僅用於彙總
  const rows = f === "ALL" ? allRows : allRows.filter((r) => r.region === f);
  const stages = await prisma.pipelineStage.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, color: true, isWon: true, isLost: true } });

  const yearRows = rows.filter((r) => r.closeMonth.startsWith(`${year}-`));
  const target = await prisma.annualTarget.findUnique({ where: { year } });
  const orders = await prisma.quoteOrder.findMany({
    where: {
      type: "ORDER", status: { not: "CANCELLED" },
      date: { gte: new Date(`${year}-01-01T00:00:00+08:00`), lt: new Date(`${year + 1}-01-01T00:00:00+08:00`) },
      ...(f === "ALL" ? {} : { customer: { region: f } }),
    },
    select: { qty: true, price: true },
  });
  const orderActual = orders.reduce((a, o) => a + calcLineTotal(o.price, o.qty), 0);
  const forecastYear = sumForecast(yearRows);

  const funnel = stages.map((st) => {
    const rs = rows.filter((r) => r.stageId === st.id);
    return { name: st.name, color: st.color, count: rs.length, value: rs.reduce((a, r) => a + calcLineTotal(r.price, r.qty), 0), forecast: sumForecast(rs) };
  });

  const regions = (["TW", "CN"] as const).map((rg) => {
    const rs = allRows.filter((r) => r.region === rg);
    const open = rs.filter((r) => { const st = stages.find((x) => x.id === r.stageId); return st && !st.isWon && !st.isLost; });
    return { name: rg === "TW" ? "台灣" : "中國大陸", forecast: sumForecast(rs), pipeline: open.reduce((a, r) => a + calcLineTotal(r.price, r.qty), 0) };
  });

  // 業務排行：主管/管理者看姓名；業務只看自己 + 其他合計
  const byOwner = new Map<string, { name: string; forecast: number; count: number }>();
  for (const r of rows) {
    const o = byOwner.get(r.ownerId) ?? { name: r.ownerName, forecast: 0, count: 0 };
    o.forecast += r.forecast; o.count += 1; byOwner.set(r.ownerId, o);
  }
  let ranking: { name: string; forecast: number; count: number; me?: boolean }[];
  if (seesAll(s)) ranking = [...byOwner.values()].sort((a, b) => b.forecast - a.forecast).slice(0, 10);
  else {
    const mine = byOwner.get(s.userId) ?? { name: s.name, forecast: 0, count: 0 };
    let oth = 0, othN = 0;
    for (const [id, v] of byOwner) if (id !== s.userId) { oth += v.forecast; othN += v.count; }
    ranking = [{ ...mine, me: true }, { name: "其他業務合計", forecast: oth, count: othN }];
  }

  const grp = await prisma.customer.groupBy({ by: ["distributorId"], _count: { _all: true }, where: f === "ALL" ? {} : { region: f } });
  const dists = await prisma.distributor.findMany({ select: { id: true, name: true } });
  const distCounts = grp
    .map((g) => ({ name: g.distributorId ? dists.find((d) => d.id === g.distributorId)?.name ?? "—" : "直銷", count: g._count._all }))
    .sort((a, b) => b.count - a.count);

  const todos = await prisma.visit.findMany({
    where: { AND: [scope.visit(s, f), { done: false, due: { not: null, lt: in7 } }] },
    orderBy: { due: "asc" }, take: 30,
    select: { id: true, followUp: true, summary: true, due: true, customerId: true, customer: { select: { name: true } }, owner: { select: { name: true } } },
  });
  const overdueCount = await prisma.visit.count({ where: { AND: [scope.visit(s, f), { done: false, due: { lt: today } }] } });

  // BP vs 滾動預估（未來 7 個月，含本月；BP 以年度目標 ÷ 12 平均分攤）
  const ym0 = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
  const rollMonths: string[] = [];
  { let [yy, mm] = ym0.split("-").map(Number); for (let i = 0; i < 7; i++) { rollMonths.push(`${yy}-${String(mm).padStart(2, "0")}`); mm++; if (mm > 12) { mm = 1; yy++; } } }
  const bpYears = [...new Set(rollMonths.map((m) => Number(m.slice(0, 4))))];
  const bpTargets = await prisma.annualTarget.findMany({ where: { year: { in: bpYears } }, select: { year: true, amount: true, isPlaceholder: true } });
  const rolling = rollMonths.map((m) => {
    const bt = bpTargets.find((x) => x.year === Number(m.slice(0, 4)));
    return { month: m, bp: bt ? Math.round((bt.amount / 12) * 100) / 100 : null, forecast: sumForecast(rows.filter((r) => r.closeMonth === m)), placeholder: bt?.isPlaceholder ?? false };
  });

  return {
    rolling,
    year, target, orderActual, forecastYear, forecastTotal: sumForecast(rows), oppCount: rows.length,
    funnel, regions, ranking, distCounts, overdueCount,
    todos: todos.map((t) => ({ id: t.id, customerId: t.customerId, customer: t.customer.name, owner: t.owner.name, text: t.followUp || t.summary, due: t.due!, overdue: t.due! < today })),
  };
}
