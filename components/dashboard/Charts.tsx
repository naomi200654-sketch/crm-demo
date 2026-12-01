"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompactUsd, formatCurrency } from "@/lib/format";

const tip = (v: unknown) => formatCurrency(Number(v));
const hgrid = <CartesianGrid strokeDasharray="3 3" stroke="#DFE3E9" horizontal={false} />;

export function FunnelChart({ data }: { data: { name: string; count: number; value: number; color: string }[] }) {
  return (
    <div className="h-64 w-full min-w-0 sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
          {hgrid}
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
          <YAxis type="category" dataKey="name" width={72} tick={{ fontSize: 11 }} />
          <Tooltip formatter={(v, n, p) => [`${v} 件（預估 ${formatCurrency((p.payload as { value: number }).value)}）`, "商機數"]} />
          <Bar dataKey="count" name="商機數" radius={[0, 4, 4, 0]} maxBarSize={26}>
            {data.map((d) => <Cell key={d.name} fill={d.color} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RegionChart({ data }: { data: { name: string; forecast: number; pipeline: number }[] }) {
  return (
    <div className="h-64 w-full min-w-0 sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#DFE3E9" vertical={false} />
          <XAxis dataKey="name" tick={{ fontSize: 12 }} />
          <YAxis tickFormatter={formatCompactUsd} tick={{ fontSize: 11 }} width={58} />
          <Tooltip formatter={tip} />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={(value) => <span className="text-slate-700">{value}</span>} />
          <Bar dataKey="forecast" name="加權預估營收" fill="#004DA0" radius={[4, 4, 0, 0]} maxBarSize={48} />
          <Bar dataKey="pipeline" name="進行中管線（數量×單價）" fill="#C25E00" radius={[4, 4, 0, 0]} maxBarSize={48} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function RankChart({ data }: { data: { name: string; forecast: number }[] }) {
  return (
    <div className="h-64 w-full min-w-0 sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
          {hgrid}
          <XAxis type="number" tickFormatter={formatCompactUsd} tick={{ fontSize: 11 }} />
          <YAxis type="category" dataKey="name" width={84} tick={{ fontSize: 11 }} />
          <Tooltip formatter={tip} />
          <Bar dataKey="forecast" name="加權預估營收" fill="#004DA0" radius={[0, 4, 4, 0]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DistCountChart({ data }: { data: { name: string; count: number }[] }) {
  return (
    <div className="h-64 w-full min-w-0 sm:h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }}>
          {hgrid}
          <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
          <YAxis type="category" dataKey="name" width={104} tick={{ fontSize: 11 }} />
          <Tooltip formatter={(v) => [`${v} 家`, "客戶數"]} />
          <Bar dataKey="count" name="客戶數" fill="#d97706" radius={[0, 4, 4, 0]} maxBarSize={20} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
