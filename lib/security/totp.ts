import { generateSecret, generateURI, verify } from "otplib";
import QRCode from "qrcode";

export const newTotpSecret = () => generateSecret();

/** 驗證 6 位數碼（容許前後一個時間窗）；afterTimeStep 用於防止同一組數碼重放 */
export async function verifyTotp(secret: string, token: string, afterTimeStep?: number): Promise<{ valid: boolean; timeStep?: number }> {
  if (!/^\d{6}$/.test(token)) return { valid: false };
  const r = await verify({ secret, token, epochTolerance: 30, ...(afterTimeStep ? { afterTimeStep } : {}) });
  return r.valid ? { valid: true, timeStep: (r as { timeStep?: number }).timeStep } : { valid: false };
}

/** 本機產生 QR（data URL），不使用任何外部服務 */
export async function enrollmentQr(label: string, secret: string): Promise<string> {
  const uri = generateURI({ issuer: "業務 CRM 示範站", label, secret });
  return QRCode.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
}
