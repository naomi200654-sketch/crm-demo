import "server-only";
import { prisma } from "@/lib/prisma";
import { scope, seesAll, type SessionUser } from "@/lib/scope";

/** 新增/編輯商機用的選單資料（客戶僅限 scope.customer 範圍；產品僅回傳型號/系列/ASP，不含底價） */
export async function loadOppOptions(s: SessionUser) {
  const [customers, products, stages, users] = await Promise.all([
    prisma.customer.findMany({ where: scope.customer(s), select: { id: true, name: true, nameZh: true }, orderBy: { name: "asc" }, take: 1000 }),
    prisma.product.findMany({ where: { isActive: true }, select: { id: true, model: true, family: true, asp: true }, orderBy: { model: "asc" } }),
    prisma.pipelineStage.findMany({ select: { id: true, name: true, probability: true, isLost: true, isWon: true, color: true }, orderBy: { sortOrder: "asc" } }),
    seesAll(s) ? prisma.user.findMany({ where: scope.user(s), select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
  ]);
  return { customers, products, stages, users };
}
