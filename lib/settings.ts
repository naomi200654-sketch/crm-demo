import { prisma } from "@/lib/prisma";
import { BUDGET_FX_TWD } from "@/lib/constants";

export const FX_KEY = "fx.twd_usd";
/** TWD→USD 預算匯率（Setting 表；未設定時用規格預設 28.51） */
export async function getFxRate(): Promise<number> {
  const r = await prisma.setting.findUnique({ where: { key: FX_KEY } });
  const n = Number(r?.value);
  return Number.isFinite(n) && n > 0 ? n : BUDGET_FX_TWD;
}
