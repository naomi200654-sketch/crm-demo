/**
 * 資料範圍（Scope）與寫入權限（規格 v0.4 Table 1）。
 * - ADMIN 管理者：全部。
 * - MANAGER 主管：全業務處（不再依 region 限縮；region 僅作為篩選維度）。
 * - REP 業務：只看 / 編 ownerId 為自己的資料。
 * - DISTRIBUTOR 代理商：內部資料一律不可見（回傳永不成立的條件）；只能用 /partner。
 * 「處長」＝ ADMIN 或 isDivisionHead 的 MANAGER（特價核准、階段機率調整）。
 * 所有伺服器端查詢與寫入都必須經過這裡。
 */
import "server-only";
import type { Prisma } from "@prisma/client";
import type { RegionFilter } from "@/lib/constants";

export interface SessionUser {
  userId: string;
  name: string;
  email: string;
  role: "ADMIN" | "MANAGER" | "REP" | "DISTRIBUTOR";
  region: "TW" | "CN";
  isDivisionHead: boolean;
  distributorId: string | null;
  mfaEnabled: boolean;
  mustChangePassword?: boolean;
}

export class PermissionError extends Error {
  constructor(message = "您沒有權限執行此操作") {
    super(message);
    this.name = "PermissionError";
  }
}

export const isAdmin = (s: SessionUser) => s.role === "ADMIN";
export const isInternal = (s: SessionUser) => s.role !== "DISTRIBUTOR";
/** 處長：ADMIN 或標記 isDivisionHead 的 MANAGER */
export const isHead = (s: SessionUser) => s.role === "ADMIN" || (s.role === "MANAGER" && s.isDivisionHead);
/** 全處可視（ADMIN / MANAGER） */
export const seesAll = (s: SessionUser) => s.role === "ADMIN" || s.role === "MANAGER";

/** 永不成立的條件（代理商或無權者） */
const NONE_ID = "__none__";

/** 區域篩選：只是篩選維度（不是權限邊界） */
function reg(f: RegionFilter) {
  return f === "ALL" ? undefined : f;
}

export const scope = {
  customer(s: SessionUser, f: RegionFilter = "ALL"): Prisma.CustomerWhereInput {
    if (!isInternal(s)) return { id: NONE_ID };
    const region = reg(f);
    return { ...(s.role === "REP" ? { ownerId: s.userId } : {}), ...(region ? { region } : {}) };
  },
  contact(s: SessionUser, f: RegionFilter = "ALL"): Prisma.ContactWhereInput {
    return { customer: scope.customer(s, f) };
  },
  opportunity(s: SessionUser, f: RegionFilter = "ALL"): Prisma.OpportunityWhereInput {
    if (!isInternal(s)) return { id: NONE_ID };
    const region = reg(f);
    return { ...(s.role === "REP" ? { ownerId: s.userId } : {}), ...(region ? { customer: { region } } : {}) };
  },
  quoteOrder(s: SessionUser, f: RegionFilter = "ALL"): Prisma.QuoteOrderWhereInput {
    if (!isInternal(s)) return { id: NONE_ID };
    const region = reg(f);
    return { ...(s.role === "REP" ? { ownerId: s.userId } : {}), ...(region ? { customer: { region } } : {}) };
  },
  visit(s: SessionUser, f: RegionFilter = "ALL"): Prisma.VisitWhereInput {
    if (!isInternal(s)) return { id: NONE_ID };
    const region = reg(f);
    return { ...(s.role === "REP" ? { ownerId: s.userId } : {}), ...(region ? { customer: { region } } : {}) };
  },
  /** 代理商主檔：REP 只看自己負責的；ADMIN/MANAGER 全部 */
  distributor(s: SessionUser, f: RegionFilter = "ALL"): Prisma.DistributorWhereInput {
    if (!isInternal(s)) return { id: NONE_ID };
    const region = reg(f);
    return { ...(s.role === "REP" ? { ownerId: s.userId } : {}), ...(region ? { region } : {}) };
  },
  /** 使用者清單（指派用）：僅內部角色 */
  user(s: SessionUser): Prisma.UserWhereInput {
    if (!isInternal(s)) return { id: NONE_ID };
    return { role: { in: ["ADMIN", "MANAGER", "REP"] }, isActive: true };
  },
};

// ---------------- 寫入權限檢查 ----------------

export function assertInternal(s: SessionUser): true {
  if (!isInternal(s)) throw new PermissionError();
  return true;
}
export function assertRole(s: SessionUser, ...roles: SessionUser["role"][]): true {
  if (!roles.includes(s.role)) throw new PermissionError();
  return true;
}
export function assertHead(s: SessionUser): true {
  if (!isHead(s)) throw new PermissionError("僅處長（管理者或處長主管）可執行此操作");
  return true;
}
/** 業務只能操作自己的資料；ADMIN/MANAGER 可操作全部。無權者一律以「找不到」處理（避免洩漏存在） */
export function canAccessOwned(s: SessionUser, ownerId: string | null | undefined): boolean {
  if (!isInternal(s)) return false;
  return seesAll(s) || (!!ownerId && ownerId === s.userId);
}
export function assertOwned(s: SessionUser, ownerId: string | null | undefined, msg = "找不到資料或無權存取"): true {
  if (!canAccessOwned(s, ownerId)) throw new PermissionError(msg);
  return true;
}
/** 刪除資料：僅 ADMIN 與 MANAGER（業務不可刪除） */
export function assertCanDelete(s: SessionUser): true {
  if (!seesAll(s)) throw new PermissionError("業務不可刪除資料，請洽主管");
  return true;
}
/** 指派／轉移負責業務：ADMIN、MANAGER */
export function assertCanTransfer(s: SessionUser): true {
  if (!seesAll(s)) throw new PermissionError("僅主管或管理者可指派／轉移負責業務");
  return true;
}
/** 代理商主檔異動（新增/編輯/指派業務）：ADMIN、MANAGER */
export function assertCanManageDistributor(s: SessionUser): true {
  if (!seesAll(s)) throw new PermissionError("僅主管或管理者可異動代理商主檔");
  return true;
}
/** 內部單價/底價等欄位：僅內部角色可見 */
export const canSeeInternalPrice = isInternal;
