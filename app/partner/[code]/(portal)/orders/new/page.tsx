import { requirePartner } from "@/lib/partner/tenant";
import { listOrderCustomers, listOrderableProducts } from "@/lib/partner/orders";
import { safeColor } from "@/lib/partner/brand";
import OrderForm from "@/components/partner/OrderForm";
import { parsePartnerTabularAction, quoteOrderAction, submitOrderAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function NewOrder({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const [products, customers] = await Promise.all([listOrderableProducts(p), listOrderCustomers(p)]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-800">新增訂單</h1>
      <section className="card p-3 sm:p-4">
        {products.length === 0 ? <p className="text-sm text-slate-500">目前沒有可下單的料號（Price Book 尚未啟用），請聯絡原廠業務。</p> : (
          <OrderForm products={products} customers={customers} accent={safeColor(p.distributor.brandColor)} base={`/partner/${code}`}
            quote={quoteOrderAction.bind(null, code)} submit={submitOrderAction.bind(null, code)}
            parseFileAction={parsePartnerTabularAction.bind(null, code)} />
        )}
      </section>
    </div>
  );
}
