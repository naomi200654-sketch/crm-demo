import { requirePartner } from "@/lib/partner/tenant";
import { listNotifications } from "@/lib/notify";
import NotificationList from "@/components/notify/NotificationList";
import { partnerMarkAllReadAction } from "../actions";

export const dynamic = "force-dynamic";

/** 代理商通知：只查 userId = 自己（session）的通知 */
export default async function PartnerNotifications({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const p = await requirePartner(code);
  const rows = await listNotifications(p.userId);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-800">通知</h1>
      <p className="text-sm text-slate-500">報備核准／駁回、訂單待主管核准、原廠確認或駁回時，會在這裡通知您。</p>
      <NotificationList rows={rows} markAll={partnerMarkAllReadAction.bind(null, code)} />
    </div>
  );
}
