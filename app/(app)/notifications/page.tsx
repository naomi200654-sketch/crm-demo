import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { listNotifications, markAllRead } from "@/lib/notify";
import { PageHeader } from "@/components/server-ui";
import NotificationList from "@/components/notify/NotificationList";

export const dynamic = "force-dynamic";

async function markAll() {
  "use server";
  const s = await requireSession();
  await markAllRead(s.userId);
  revalidatePath("/", "layout");
}

export default async function NotificationsPage() {
  const s = await requireSession();
  const rows = await listNotifications(s.userId);
  return (
    <div className="space-y-4">
      <PageHeader title="通知" subtitle="代理商送出註冊、訂單，或代理商主管核准訂單時，會在這裡通知負責業務（未指派業務時通知管理者）。目前只有站內通知，不寄 Email。" />
      <NotificationList rows={rows} markAll={markAll} />
    </div>
  );
}
