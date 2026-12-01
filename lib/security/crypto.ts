import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from "node:crypto";
import bcrypt from "bcryptjs";

function key(): Buffer {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET 未設定或過短，請參考 .env.example");
  return createHash("sha256").update(`mfa-secret-key:${s}`).digest();
}

/** AES-256-GCM：TOTP 密鑰不以明文存入資料庫 */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), ct.toString("base64")].join(":");
}
export function decryptSecret(enc: string): string {
  const [v, iv, tag, ct] = enc.split(":");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("密鑰格式不正確");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64")), d.final()]).toString("utf8");
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 去除易混淆字元
export function newBackupCodes(n = 10): string[] {
  return Array.from({ length: n }, () => {
    const c = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
}
export const normalizeBackupCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const hashBackupCode = (code: string) => bcrypt.hash(normalizeBackupCode(code), 10);
export const verifyBackupCode = (code: string, hash: string) => bcrypt.compare(normalizeBackupCode(code), hash);
