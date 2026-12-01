"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCompactUsd, formatCurrency } from "@/lib/format";

const PALETTE = ["#2563eb", "#0d9488", "#d97706", "#7c3aed", "#db2777", "#65a30d", "#0891b2", "#64748b", "#94a3b8"];

/** data: [{ month, [model]: amount }]；以月份堆疊、型號為系列 */
export default function ForecastChart({ data, series }: { data: Record<string, string | number>[]; series: string[] }) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 11 }} />
          <YAxis tickFormatter={formatCompactUsd} tick={{ fontSize: 11 }} width={64} />
          <Tooltip formatter={(v) => formatCurrency(Number(v))} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {series.map((m, i) => <Bar key={m} dataKey={m} stackId="a" fill={PALETTE[i % PALETTE.length]} maxBarSize={36} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
