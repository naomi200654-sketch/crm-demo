import clsx from "clsx";
import { REGION_LABEL } from "@/lib/constants";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-slate-800">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function RegionBadge({ region }: { region: string }) {
  return (
    <span className={clsx("badge", region === "TW" ? "bg-sky-100 text-sky-700" : "bg-rose-100 text-rose-700")}>
      {REGION_LABEL[region] ?? region}
    </span>
  );
}

const TONES: Record<string, string> = {
  gray: "bg-slate-100 text-slate-600", green: "bg-emerald-100 text-emerald-700", red: "bg-red-100 text-red-700",
  amber: "bg-amber-100 text-amber-700", blue: "bg-blue-100 text-blue-700", purple: "bg-violet-100 text-violet-700",
};
export function Tag({ children, tone = "gray" }: { children: React.ReactNode; tone?: keyof typeof TONES }) {
  return <span className={clsx("badge", TONES[tone])}>{children}</span>;
}

export function ProgressBar({ ratio }: { ratio: number | null }) {
  if (ratio == null) return <span className="text-xs text-slate-400">無目標</span>;
  const pct = Math.min(ratio, 1.5) / 1.5 * 100;
  const color = ratio >= 1 ? "bg-emerald-500" : ratio >= 0.7 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
        <div className={clsx("h-full rounded-full", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs tabular-nums text-slate-600">{(ratio * 100).toFixed(0)}%</span>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-slate-400">{children}</p>;
}
