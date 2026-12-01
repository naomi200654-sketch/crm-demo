import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";

const cost = () => Math.min(14, Math.max(4, Number(process.env.BCRYPT_COST) || 12));
export const hashPassword = (pw: string) => bcrypt.hash(pw, cost());
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);
/** 登入時帳號不存在也比對一次（同樣成本的真實雜湊），避免時間差洩漏帳號是否存在 */
let dummy: Promise<string> | undefined;
export const dummyHash = () => (dummy ??= hashPassword("not-a-real-password"));

export type PasswordSubject = { role: string; username?: string | null; email?: string | null };

/**
 * 密碼政策：
 * - 內部帳號：至少 10 碼，含英文字母與數字。
 * - 代理商帳號：至少 12 碼，大小寫/數字/符號至少三類，不可含帳號名稱。
 * 回傳 null 表示通過，否則為中文錯誤訊息。
 */
export function checkPasswordPolicy(pw: string, who: PasswordSubject): string | null {
  if (Buffer.byteLength(pw, "utf8") > 72) return "密碼過長（上限 72 位元組）";
  if (who.role === "DISTRIBUTOR") {
    if (pw.length < 12) return "密碼至少 12 碼";
    const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
    if (classes < 3) return "密碼需包含大寫、小寫、數字、符號中至少三類";
    const u = (who.username ?? "").trim().toLowerCase();
    if (u.length >= 2 && pw.toLowerCase().includes(u)) return "密碼不可包含帳號名稱";
    return null;
  }
  if (pw.length < 10) return "密碼至少 10 碼";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "密碼需同時包含英文字母與數字";
  return null;
}

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // 排除 I, O
const LOWER = "abcdefghijkmnpqrstuvwxyz"; // 排除 l, o
const DIGIT = "23456789"; // 排除 0, 1
const SYMBOL = "!@#$%^&*-_+=?";
const ALL_CHARS = UPPER + LOWER + DIGIT + SYMBOL;

/**
 * 產生 16 碼一次性初始密碼（node:crypto randomInt）：
 * 保證含大寫、小寫、數字、符號，排除易混淆字元（0 O o 1 l I），
 * 且首碼保證為英數字（避免 CSV/Excel 誤判為公式）。
 */
export function generateInitialPassword(): string {
  const chars: string[] = [
    UPPER[randomInt(UPPER.length)],
    LOWER[randomInt(LOWER.length)],
    DIGIT[randomInt(DIGIT.length)],
    SYMBOL[randomInt(SYMBOL.length)],
  ];
  for (let i = chars.length; i < 16; i++) {
    chars.push(ALL_CHARS[randomInt(ALL_CHARS.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  if (SYMBOL.includes(chars[0])) {
    const alnumIdx: number[] = [];
    for (let i = 1; i < chars.length; i++) {
      if (!SYMBOL.includes(chars[i])) alnumIdx.push(i);
    }
    const swapIdx = alnumIdx[randomInt(alnumIdx.length)];
    const tmp = chars[0];
    chars[0] = chars[swapIdx];
    chars[swapIdx] = tmp;
  }
  return chars.join("");
}

/** 依密碼對象重試產生（例如代理商密碼不可包含帳號名稱） */
export function generateInitialPasswordFor(who?: PasswordSubject): string {
  for (let i = 0; i < 20; i++) {
    const pw = generateInitialPassword();
    if (!who || checkPasswordPolicy(pw, who) === null) return pw;
  }
  return generateInitialPassword();
}
