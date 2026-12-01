import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { REGION_LABEL, ROLE_LABEL } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
import { PageHeader, Tag } from "@/components/server-ui";
import { MfaReset, OneTimePasswordButton, PasswordReset, UserActiveToggle, UserCreate, UserEdit, UserUnlock } from "@/components/admin/UserForms";
import UserBulkCreate from "@/components/admin/UserBulkCreate";
import PartnerUserBulkCreate from "@/components/admin/PartnerUserBulkCreate";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const me = await requireAdmin();
  // 代理商帳號不在此列表管理（代理商詳情 → 入口帳號；此頁提供批次建立入口）
  const users = await prisma.user.findMany({
    where: { role: { not: "DISTRIBUTOR" } },
    orderBy: [{ role: "asc" }, { name: "asc" }],
    select: {
      id: true,
      email: true,
      name: true,
      nameZh: true,
      erpCode: true,
      role: true,
      region: true,
      isActive: true,
      isDivisionHead: true,
      mfaEnabled: true,
      mustChangePassword: true,
      lockedUntil: true,
      createdAt: true,
      _count: { select: { ownedDistributors: true } },
    },
  });
  const now = new Date();
  return (
    <div>
      <PageHeader
        title="使用者"
        subtitle="管理者帳號請最小化並與日常帳號分開；代理商入口帳號可批次建立或至代理商詳情頁管理"
        actions={
          <>
            <UserBulkCreate />
            <PartnerUserBulkCreate />
            <UserCreate />
          </>
        }
      />
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr>
              <th className="th">姓名</th>
              <th className="th">中文名</th>
              <th className="th">Email</th>
              <th className="th">角色</th>
              <th className="th">區域</th>
              <th className="th text-right">負責代理商數</th>
              <th className="th">MFA</th>
              <th className="th">狀態</th>
              <th className="th">建立</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.map((u) => {
              const locked = !!u.lockedUntil && u.lockedUntil > now;
              const isSelf = u.id === me.userId;
              return (
                <tr key={u.id} className={u.isActive ? "" : "bg-slate-50 text-slate-400"}>
                  <td className="td font-medium">{u.name}{isSelf && <span className="ml-1 text-xs text-slate-400">（我）</span>}</td>
                  <td className="td">{u.nameZh ?? "—"}</td>
                  <td className="td">{u.email}</td>
                  <td className="td whitespace-nowrap">{ROLE_LABEL[u.role] ?? u.role}{u.isDivisionHead && <span className="ml-1"><Tag tone="purple">處長</Tag></span>}</td>
                  <td className="td">{REGION_LABEL[u.region]}</td>
                  <td className="td text-right tabular-nums">{u._count.ownedDistributors}</td>
                  <td className="td whitespace-nowrap">{u.mfaEnabled ? <Tag tone="green">已綁定</Tag> : <Tag tone="amber">未綁定</Tag>}</td>
                  <td className="td whitespace-nowrap">
                    <div className="flex flex-wrap items-center gap-1">
                      {u.isActive ? (locked ? <Tag tone="red">鎖定中</Tag> : <Tag tone="green">啟用</Tag>) : <Tag>停用</Tag>}
                      {u.mustChangePassword && <Tag tone="amber">需改密碼</Tag>}
                    </div>
                  </td>
                  <td className="td whitespace-nowrap">{formatDateTime(u.createdAt)}</td>
                  <td className="td whitespace-nowrap">
                    <UserEdit d={{ id: u.id, email: u.email, name: u.name, nameZh: u.nameZh, erpCode: u.erpCode, role: u.role, region: u.region, isDivisionHead: u.isDivisionHead, isActive: u.isActive }} />
                    <PasswordReset id={u.id} name={u.name} />
                    {!isSelf && <OneTimePasswordButton id={u.id} name={u.name} role={u.role} />}
                    {locked && <UserUnlock id={u.id} name={u.name} />}
                    {!isSelf && <UserActiveToggle id={u.id} name={u.name} isActive={u.isActive} />}
                    {u.mfaEnabled && <MfaReset id={u.id} name={u.name} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
