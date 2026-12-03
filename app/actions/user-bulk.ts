"use server";

import { partnerMaxAccounts } from "@/lib/partner/features";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { logAudit } from "@/lib/audit";
import { assertInternal, assertRole, scope } from "@/lib/scope";
import { fail } from "@/lib/form";
import { generateInitialPassword, generateInitialPasswordFor, hashPassword } from "@/lib/security/password";
import { DEMO_MODE_SECURITY_MSG, demoMode } from "@/lib/security/config";

const MAX_BULK_ROWS = 200;
const HASH_BATCH_SIZE = 8;

async function mapInBatches<T, R>(items: T[], batchSize: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    out.push(...(await Promise.all(chunk.map(fn))));
  }
  return out;
}

export type BulkRowError = { row: number; errors: string[] };

export type BulkInternalCreated = {
  email: string;
  name: string;
  initialPassword: string;
};

export type BulkInternalResult =
  | { ok: true; created: BulkInternalCreated[] }
  | { ok: false; error: string; rowErrors?: BulkRowError[] };

export type BulkPartnerCreated = {
  distributorCode: string;
  distributorName: string;
  portalSlug: string;
  username: string;
  name: string;
  email: string;
  initialPassword: string;
};

export type BulkPartnerResult =
  | { ok: true; created: BulkPartnerCreated[] }
  | { ok: false; error: string; rowErrors?: BulkRowError[] };

const emailSchema = z.string().trim().min(1, "請輸入 Email").max(120, "Email 最多 120 字").email("Email 格式不正確").transform((v) => v.toLowerCase());
const usernameSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,39}$/, "帳號需為 3–40 碼小寫英數字、. _ -");

function parseRole(raw: unknown): "ADMIN" | "MANAGER" | "REP" | null {
  const s = String(raw ?? "").trim();
  const u = s.toUpperCase();
  if (u === "ADMIN" || s === "管理者") return "ADMIN";
  if (u === "MANAGER" || s === "主管") return "MANAGER";
  if (u === "REP" || s === "業務") return "REP";
  return null;
}

function parseRegion(raw: unknown): "TW" | "CN" | null {
  const s = String(raw ?? "").trim();
  const u = s.toUpperCase();
  if (u === "TW" || s === "台灣" || s === "臺灣") return "TW";
  if (u === "CN" || s === "大陸" || s === "中國大陸" || s === "中國") return "CN";
  return null;
}

function parseBoolOpt(raw: unknown): { ok: true; value: boolean } | { ok: false } {
  if (typeof raw === "boolean") return { ok: true, value: raw };
  const s = String(raw ?? "").trim();
  if (!s) return { ok: true, value: false };
  const u = s.toUpperCase();
  if (["是", "Y", "YES", "TRUE", "1"].includes(u)) return { ok: true, value: true };
  if (["否", "N", "NO", "FALSE", "0"].includes(u)) return { ok: true, value: false };
  return { ok: false };
}

function parseDistributorCodes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((x) => String(x ?? "").trim().toUpperCase()).filter(Boolean))];
  }
  const s = String(raw ?? "").trim();
  if (!s) return [];
  return [...new Set(s.split(/[,、;；]/).map((x) => x.trim().toUpperCase()).filter(Boolean))];
}

const rawInternalRowSchema = z.object({
  email: z.unknown().optional(),
  name: z.unknown().optional(),
  nameZh: z.unknown().optional(),
  role: z.unknown().optional(),
  region: z.unknown().optional(),
  erpCode: z.unknown().optional(),
  isDivisionHead: z.unknown().optional(),
  distributorCodes: z.unknown().optional(),
});

const rawPartnerRowSchema = z.object({
  distributorCode: z.unknown().optional(),
  username: z.unknown().optional(),
  name: z.unknown().optional(),
  email: z.unknown().optional(),
});

/**
 * 內部同仁批次建立（ADMIN 限定，全有或全無）：
 * 每人產生 16 碼隨機一次性密碼，mustChangePassword=true、isActive=true；
 * 明碼只回傳這一次，絕不寫入 log 或 AuditLog。
 */
export async function bulkCreateInternalUsers(rows: unknown): Promise<BulkInternalResult> {
  try {
    const s = await requireSession();
    assertRole(s, "ADMIN");
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };

    const parsedList = z.array(rawInternalRowSchema).safeParse(rows);
    if (!parsedList.success) return { ok: false, error: "傳入資料格式不正確" };
    const input = parsedList.data;
    if (input.length === 0) return { ok: false, error: "請至少提供 1 列資料" };
    if (input.length > MAX_BULK_ROWS) return { ok: false, error: `單次最多建立 ${MAX_BULK_ROWS} 列` };

    type ValidRow = {
      rowNum: number;
      email: string;
      name: string;
      nameZh: string | null;
      role: "ADMIN" | "MANAGER" | "REP";
      region: "TW" | "CN";
      erpCode: string | null;
      isDivisionHead: boolean;
      distributorCodes: string[];
    };

    const rowErrMap = new Map<number, string[]>();
    const addErr = (rowNum: number, msg: string) => {
      const list = rowErrMap.get(rowNum) ?? [];
      list.push(msg);
      rowErrMap.set(rowNum, list);
    };

    const parsedRows: ValidRow[] = [];
    const seenEmail = new Map<string, number>();
    const allDistCodes = new Set<string>();

    for (let i = 0; i < input.length; i++) {
      const rowNum = i + 1;
      const r = input[i];

      const em = emailSchema.safeParse(String(r.email ?? ""));
      const email = em.success ? em.data : "";
      if (!em.success) addErr(rowNum, em.error.issues[0]?.message ?? "Email 格式不正確");

      const name = String(r.name ?? "").trim();
      if (!name) addErr(rowNum, "請輸入姓名");
      else if (name.length > 60) addErr(rowNum, "姓名最多 60 字");

      const nameZhRaw = String(r.nameZh ?? "").trim();
      if (nameZhRaw.length > 60) addErr(rowNum, "中文姓名最多 60 字");

      const role = parseRole(r.role);
      if (!role) addErr(rowNum, "角色須為 ADMIN/MANAGER/REP 或 管理者/主管/業務");

      const region = parseRegion(r.region);
      if (!region) addErr(rowNum, "區域須為 TW/CN 或 台灣/中國大陸");

      const erpCodeRaw = String(r.erpCode ?? "").trim();
      if (erpCodeRaw.length > 40) addErr(rowNum, "ERP 業務代號最多 40 字");

      const divHead = parseBoolOpt(r.isDivisionHead);
      if (!divHead.ok) addErr(rowNum, "處長欄位請填 是/否 或 Y/N/true/false");

      const distributorCodes = parseDistributorCodes(r.distributorCodes);
      for (const c of distributorCodes) allDistCodes.add(c.toUpperCase());

      if (email) {
        const prev = seenEmail.get(email);
        if (prev !== undefined) addErr(rowNum, `Email「${email}」與第 ${prev} 列重複`);
        else seenEmail.set(email, rowNum);
      }

      parsedRows.push({
        rowNum,
        email,
        name,
        nameZh: nameZhRaw || null,
        role: role ?? "REP",
        region: region ?? "TW",
        erpCode: erpCodeRaw || null,
        isDivisionHead: role === "MANAGER" && divHead.ok ? divHead.value : false,
        distributorCodes,
      });
    }

    // 查資料庫重複 Email 與代理商代碼存在性
    const emailsToCheck = [...seenEmail.keys()];
    const [existingUsers, distributors] = await Promise.all([
      emailsToCheck.length
        ? prisma.user.findMany({ where: { email: { in: emailsToCheck } }, select: { email: true } })
        : Promise.resolve([]),
      allDistCodes.size
        ? prisma.distributor.findMany({ select: { id: true, code: true } })
        : Promise.resolve([]),
    ]);

    const existingEmailSet = new Set(existingUsers.map((u) => u.email.toLowerCase()));
    const distByCode = new Map(distributors.map((d) => [d.code.toUpperCase(), d]));
    const assignedDist = new Map<string, number>();

    for (const row of parsedRows) {
      if (row.email && existingEmailSet.has(row.email)) {
        addErr(row.rowNum, `Email「${row.email}」已存在於系統`);
      }
      for (const code of row.distributorCodes) {
        const key = code.toUpperCase();
        const d = distByCode.get(key);
        if (!d) {
          addErr(row.rowNum, `找不到代理商代碼「${code}」`);
        } else {
          const prev = assignedDist.get(d.id);
          if (prev !== undefined) addErr(row.rowNum, `代理商代碼「${d.code}」與第 ${prev} 列重複指派`);
          else assignedDist.set(d.id, row.rowNum);
        }
      }
    }

    if (rowErrMap.size > 0) {
      const rowErrors: BulkRowError[] = [...rowErrMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([row, errors]) => ({ row, errors }));
      return { ok: false, error: `共 ${rowErrors.length} 列資料有誤，整批未寫入`, rowErrors };
    }

    // 先產生一次性密碼與 bcrypt hash（每批 8 個並行），縮短 transaction 鎖定時間
    const prepared = await mapInBatches(parsedRows, HASH_BATCH_SIZE, async (row) => {
      const initialPassword = generateInitialPassword();
      const passwordHash = await hashPassword(initialPassword);
      const distIds = row.distributorCodes.map((c) => distByCode.get(c)!.id);
      return { row, initialPassword, passwordHash, distIds };
    });

    const createdUsers = await prisma.$transaction(async (tx) => {
      const out: {
        id: string;
        email: string;
        name: string;
        role: string;
        region: string;
        distributorCodes: string[];
        initialPassword: string;
        transfers: { id: string; from: string | null; to: string }[];
      }[] = [];
      for (const item of prepared) {
        const u = await tx.user.create({
          data: {
            email: item.row.email,
            name: item.row.name,
            nameZh: item.row.nameZh,
            role: item.row.role,
            region: item.row.region,
            erpCode: item.row.erpCode,
            isDivisionHead: item.row.isDivisionHead,
            passwordHash: item.passwordHash,
            mustChangePassword: true,
            isActive: true,
          },
          select: { id: true },
        });
        const transfers: { id: string; from: string | null; to: string }[] = [];
        if (item.distIds.length > 0) {
          const prevDists = await tx.distributor.findMany({
            where: { id: { in: item.distIds } },
            select: { id: true, ownerId: true },
          });
          await tx.distributor.updateMany({
            where: { id: { in: item.distIds } },
            data: { ownerId: u.id },
          });
          for (const d of prevDists) {
            if (d.ownerId !== u.id) {
              transfers.push({ id: d.id, from: d.ownerId, to: u.id });
            }
          }
        }
        out.push({
          id: u.id,
          email: item.row.email,
          name: item.row.name,
          role: item.row.role,
          region: item.row.region,
          distributorCodes: item.row.distributorCodes,
          initialPassword: item.initialPassword,
          transfers,
        });
      }
      return out;
    });

    // 每人一筆 CREATE + 代理商歸屬異動 TRANSFER + 一筆 BULK 摘要（絕不含密碼）
    const transferredDistIds = new Set<string>();
    for (const u of createdUsers) {
      await logAudit(s.userId, "CREATE", "User", u.id, {
        email: u.email,
        name: u.name,
        role: u.role,
        region: u.region,
        distributorCodes: u.distributorCodes,
        bulk: true,
      });
      for (const tr of u.transfers) {
        transferredDistIds.add(tr.id);
        await logAudit(s.userId, "TRANSFER", "Distributor", tr.id, { from: tr.from, to: tr.to, bulk: true }, tr.id);
      }
    }
    await logAudit(s.userId, "BULK", "User", `bulk-internal-${Date.now()}`, {
      kind: "internal_users",
      count: createdUsers.length,
      emails: createdUsers.map((u) => u.email),
    });

    revalidatePath("/admin/users");
    if (allDistCodes.size > 0) {
      revalidatePath("/distributors");
      for (const id of transferredDistIds) revalidatePath(`/distributors/${id}`);
    }

    return {
      ok: true,
      created: createdUsers.map((u) => ({
        email: u.email,
        name: u.name,
        initialPassword: u.initialPassword,
      })),
    };
  } catch (e) {
    return fail(e);
  }
}

/**
 * 代理商入口帳號批次建立（全有或全無）：
 * - ADMIN 可建任何代理商；MANAGER / REP 只能建 scope.distributor(s) 範圍內的代理商。
 * - 代理商必須 isActive 且已設定 portalSlug。
 * - 每人產生一次性密碼（不含帳號名稱）、mustChangePassword=true；明碼只回傳這一次。
 */
export async function bulkCreatePartnerUsers(rows: unknown): Promise<BulkPartnerResult> {
  try {
    const s = await requireSession();
    assertInternal(s);
    if (demoMode()) return { ok: false, error: DEMO_MODE_SECURITY_MSG };

    const parsedList = z.array(rawPartnerRowSchema).safeParse(rows);
    if (!parsedList.success) return { ok: false, error: "傳入資料格式不正確" };
    const input = parsedList.data;
    if (input.length === 0) return { ok: false, error: "請至少提供 1 列資料" };
    if (input.length > MAX_BULK_ROWS) return { ok: false, error: `單次最多建立 ${MAX_BULK_ROWS} 列` };

    // 依 scope.distributor(s) 載入此操作者可存取的代理商（沿用 app/actions/partner-users.ts 的權限邊界）
    const accessibleDists = await prisma.distributor.findMany({
      where: scope.distributor(s),
      select: { id: true, code: true, name: true, region: true, portalSlug: true, isActive: true },
    });
    const distByCode = new Map(accessibleDists.map((d) => [d.code.toUpperCase(), d]));

    type ValidPartnerRow = {
      rowNum: number;
      distributorId: string;
      distributorCode: string;
      distributorName: string;
      portalSlug: string;
      region: "TW" | "CN";
      username: string;
      name: string;
      email: string;
    };

    const rowErrMap = new Map<number, string[]>();
    const addErr = (rowNum: number, msg: string) => {
      const list = rowErrMap.get(rowNum) ?? [];
      list.push(msg);
      rowErrMap.set(rowNum, list);
    };

    const parsedRows: ValidPartnerRow[] = [];
    const seenUsername = new Map<string, number>();
    const seenEmail = new Map<string, number>();

    for (let i = 0; i < input.length; i++) {
      const rowNum = i + 1;
      const r = input[i];

      const codeRaw = String(r.distributorCode ?? "").trim();
      const dist = codeRaw ? distByCode.get(codeRaw.toUpperCase()) : undefined;
      if (!codeRaw) {
        addErr(rowNum, "請輸入代理商代碼");
      } else if (!dist) {
        addErr(rowNum, `找不到代理商代碼「${codeRaw}」或無權操作`);
      } else {
        if (!dist.isActive) addErr(rowNum, `代理商「${dist.code}」已停用`);
        if (!dist.portalSlug) addErr(rowNum, `代理商「${dist.code}」尚未設定入口代碼（portalSlug）`);
      }

      const un = usernameSchema.safeParse(String(r.username ?? ""));
      const username = un.success ? un.data : "";
      if (!un.success) addErr(rowNum, un.error.issues[0]?.message ?? "帳號格式不正確");

      const name = String(r.name ?? "").trim();
      if (!name) addErr(rowNum, "請輸入姓名");
      else if (name.length > 60) addErr(rowNum, "姓名最多 60 字");

      const em = emailSchema.safeParse(String(r.email ?? ""));
      const email = em.success ? em.data : "";
      if (!em.success) addErr(rowNum, em.error.issues[0]?.message ?? "Email 格式不正確");

      if (username) {
        const prev = seenUsername.get(username);
        if (prev !== undefined) addErr(rowNum, `帳號「${username}」與第 ${prev} 列重複`);
        else seenUsername.set(username, rowNum);
      }
      if (email) {
        const prev = seenEmail.get(email);
        if (prev !== undefined) addErr(rowNum, `Email「${email}」與第 ${prev} 列重複`);
        else seenEmail.set(email, rowNum);
      }

      parsedRows.push({
        rowNum,
        distributorId: dist?.id ?? "",
        distributorCode: dist?.code ?? codeRaw,
        distributorName: dist?.name ?? "",
        portalSlug: dist?.portalSlug ?? "",
        region: (dist?.region === "CN" ? "CN" : "TW"),
        username,
        name,
        email,
      });
    }

    const usernames = [...seenUsername.keys()];
    const emails = [...seenEmail.keys()];
    if (usernames.length || emails.length) {
      const existing = await prisma.user.findMany({
        where: {
          OR: [
            ...(usernames.length ? [{ username: { in: usernames } }] : []),
            ...(emails.length ? [{ email: { in: emails } }] : []),
          ],
        },
        select: { username: true, email: true },
      });
      const existingUsernames = new Set(existing.map((u) => u.username?.toLowerCase()).filter(Boolean));
      const existingEmails = new Set(existing.map((u) => u.email.toLowerCase()));
      for (const row of parsedRows) {
        if (row.username && existingUsernames.has(row.username)) {
          addErr(row.rowNum, `帳號「${row.username}」已存在於系統`);
        }
        if (row.email && existingEmails.has(row.email)) {
          addErr(row.rowNum, `Email「${row.email}」已存在於系統`);
        }
      }
    }

    // 每家代理商最多 5 個啟用帳號（含本批）
    {
      const max = partnerMaxAccounts();
      const perDist = new Map<string, number[]>();
      for (const row of parsedRows) if (row.distributorId) perDist.set(row.distributorId, [...(perDist.get(row.distributorId) ?? []), row.rowNum]);
      for (const [did, rowNums] of perDist) {
        const n = await prisma.user.count({ where: { distributorId: did, role: "DISTRIBUTOR", isActive: true } });
        if (n + rowNums.length > max) for (const rn of rowNums.slice(Math.max(0, max - n))) addErr(rn, `此代理商最多 ${max} 個啟用帳號（目前 ${n} 個）`);
      }
    }

    if (rowErrMap.size > 0) {
      const rowErrors: BulkRowError[] = [...rowErrMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([row, errors]) => ({ row, errors }));
      return { ok: false, error: `共 ${rowErrors.length} 列資料有誤，整批未寫入`, rowErrors };
    }

    const prepared = await mapInBatches(parsedRows, HASH_BATCH_SIZE, async (row) => {
      const initialPassword = generateInitialPasswordFor({ role: "DISTRIBUTOR", username: row.username });
      const passwordHash = await hashPassword(initialPassword);
      return { row, initialPassword, passwordHash };
    });

    // 帳號角色：該代理商尚無主管帳號時，本批第一個帳號設為主管，其餘為下單人員
    const hasApprover = new Set((await prisma.user.findMany({ where: { distributorId: { in: [...new Set(parsedRows.map((r) => r.distributorId))] }, role: "DISTRIBUTOR", partnerRole: "APPROVER", isActive: true }, select: { distributorId: true } })).map((u) => u.distributorId));
    const createdUsers = await prisma.$transaction(async (tx) => {
      const out: (BulkPartnerCreated & { id: string; distributorId: string })[] = [];
      for (const item of prepared) {
        const partnerRole = hasApprover.has(item.row.distributorId) ? "KEYER" : "APPROVER";
        hasApprover.add(item.row.distributorId);
        const u = await tx.user.create({
          data: {
            username: item.row.username,
            email: item.row.email,
            name: item.row.name,
            role: "DISTRIBUTOR",
            region: item.row.region,
            distributorId: item.row.distributorId,
            partnerRole,
            passwordHash: item.passwordHash,
            mustChangePassword: true,
            isActive: true,
          },
          select: { id: true },
        });
        out.push({
          id: u.id,
          distributorId: item.row.distributorId,
          distributorCode: item.row.distributorCode,
          distributorName: item.row.distributorName,
          portalSlug: item.row.portalSlug,
          username: item.row.username,
          name: item.row.name,
          email: item.row.email,
          initialPassword: item.initialPassword,
        });
      }
      return out;
    });

    const distIds = [...new Set(createdUsers.map((u) => u.distributorId))];
    for (const u of createdUsers) {
      await logAudit(
        s.userId,
        "CREATE",
        "User",
        u.id,
        { role: "DISTRIBUTOR", username: u.username, email: u.email, distributorId: u.distributorId, distributorCode: u.distributorCode, bulk: true },
        u.distributorId,
      );
    }
    await logAudit(
      s.userId,
      "BULK",
      "User",
      `bulk-partner-${Date.now()}`,
      { kind: "partner_users", count: createdUsers.length, usernames: createdUsers.map((u) => u.username), distributorIds: distIds },
      distIds.length === 1 ? distIds[0] : null,
    );

    revalidatePath("/admin/users");
    for (const id of distIds) revalidatePath(`/distributors/${id}`);

    return {
      ok: true,
      created: createdUsers.map(({ distributorCode, distributorName, portalSlug, username, name, email, initialPassword }) => ({
        distributorCode,
        distributorName,
        portalSlug,
        username,
        name,
        email,
        initialPassword,
      })),
    };
  } catch (e) {
    return fail(e);
  }
}
