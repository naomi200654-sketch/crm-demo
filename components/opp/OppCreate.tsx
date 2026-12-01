"use client";

import { useEffect } from "react";
import { FormModal } from "@/components/ui";
import { createOpportunity } from "@/app/actions/opportunities";
import { OppFields, type OppDefaults, type OptCustomer, type OptProduct, type OptStage, type OptUser } from "./OppFields";

export default function OppCreate(props: {
  customers: OptCustomer[]; products: OptProduct[]; stages: OptStage[]; users: OptUser[];
  canPickOwner: boolean; defaultOpen?: boolean; defaults?: OppDefaults; trigger?: string; title?: string;
}) {
  useEffect(() => {
    if (!props.defaultOpen || typeof window === "undefined") return;
    const u = new URL(window.location.href);
    if (u.searchParams.get("new") === "1" || u.searchParams.get("copy")) {
      u.searchParams.delete("new");
      u.searchParams.delete("copy");
      const q = u.searchParams.toString();
      window.history.replaceState({}, "", u.pathname + (q ? `?${q}` : "") + u.hash);
    }
  }, [props.defaultOpen]);

  return (
    <FormModal trigger={props.trigger ?? "＋ 新增商機"} title={props.title ?? "新增商機"} action={createOpportunity} triggerClassName="btn-primary" wide defaultOpen={props.defaultOpen} key={JSON.stringify(props.defaults ?? {})}>
      <OppFields customers={props.customers} products={props.products} stages={props.stages} users={props.users} defaults={props.defaults} withStage withOwner={props.canPickOwner} />
    </FormModal>
  );
}
