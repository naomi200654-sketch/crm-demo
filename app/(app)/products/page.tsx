import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/scope";
import { PageHeader, Tag, Empty } from "@/components/server-ui";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/list-ui";
import { sp1, type SP } from "@/lib/query";
import { formatAsp } from "@/lib/format";
import { PRODUCT_FAMILIES } from "@/lib/constants";
import { ProductCreate, ProductRowActions } from "@/components/products/forms";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await requireSession(); // 僅內部角色（代理商被導向 /partner）；底價為內部欄位
  const q = sp1(sp, "q"), family = sp1(sp, "family"), show = sp1(sp, "show");
  // 預設只列啟用中的料號；停用／「先不放」的料號（isActive=false）需選「含停用」才顯示（不刪除，DTS/POS 仍引用）
  const where: Prisma.ProductWhereInput = { ...(q ? { model: { contains: q } } : {}), ...(family ? { family } : {}), ...(show === "all" ? {} : { isActive: true }) };
  const products = await prisma.product.findMany({
    where, orderBy: [{ family: "asc" }, { model: "asc" }],
    select: { id: true, model: true, family: true, specLink: true, floorPrice: true, asp: true, isActive: true, status: true, statusNote: true, description: true, catalogCategory: true, interface: true, package: true, applications: true },
  });
  const admin = isAdmin(s);
  return (
    <div>
      <PageHeader title="產品" subtitle={admin ? undefined : "唯讀（僅管理者可維護產品主檔）"} actions={admin ? <ProductCreate /> : undefined} />
      <FilterBar reset="/products">
        <FilterSearch value={q} placeholder="產品型號" />
        <FilterSelect name="family" label="系列" value={family} options={PRODUCT_FAMILIES.map((f) => ({ value: f, label: f }))} />
        <FilterSelect name="show" label="範圍" all="僅啟用" value={show} options={[{ value: "all", label: "含停用／先不放" }]} />
      </FilterBar>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50">
            <tr><th className="th">型號</th><th className="th">系列</th><th className="th text-right">ASP</th><th className="th text-right">底價（內部）</th><th className="th">規格</th><th className="th">狀態</th>{admin && <th className="th" />}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {products.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td className="td"><div className="font-mono font-medium">{p.model}</div>{p.description && <div className="text-xs text-slate-500">{p.description}</div>}{(p.catalogCategory || p.interface || p.package) && <div className="text-[11px] text-slate-400">{[p.catalogCategory && `型錄：${p.catalogCategory}`, p.interface, p.package].filter(Boolean).join(" · ")}</div>}{p.applications && <div className="text-[11px] text-slate-400">應用：{p.applications}</div>}</td>
                <td className="td">{p.family}</td>
                <td className="td text-right tabular-nums">{p.status === "PENDING_PRICE" ? "—" : formatAsp(p.asp)}</td>
                <td className="td text-right tabular-nums">{p.status === "PENDING_PRICE" ? "—" : formatAsp(p.floorPrice)}</td>
                <td className="td">{p.specLink ? <a href={p.specLink} target="_blank" rel="noopener noreferrer" className="text-brand-700 hover:underline">規格</a> : "—"}</td>
                <td className="td whitespace-nowrap" title={p.statusNote ?? undefined}>
                  {!p.isActive ? <Tag tone="gray">{/先不放/.test(p.statusNote ?? "") ? "先不放" : "停用"}</Tag> : p.status === "PENDING_PRICE" ? <Tag tone="amber">待建價</Tag> : p.status === "PENDING_CONFIRM" ? <Tag tone="amber">待確認</Tag> : p.status === "DISCONTINUED" ? <Tag tone="gray">停售</Tag> : <Tag tone={p.isActive ? "green" : "gray"}>{p.isActive ? "啟用" : "停用"}</Tag>}
                </td>
                {admin && <td className="td"><ProductRowActions p={{ id: p.id, model: p.model, family: p.family, specLink: p.specLink, floorPrice: p.floorPrice, asp: p.asp, isActive: p.isActive }} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
        {products.length === 0 && <Empty>沒有符合條件的產品</Empty>}
      </div>
    </div>
  );
}
