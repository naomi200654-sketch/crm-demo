/** 品牌色只接受 #RRGGBB（避免把任意字串放進 style） */
export const safeColor = (c: string | null | undefined, fallback = "#2563eb") => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : fallback);
/** Logo 只接受本機站內路徑（/logos/xxx.png） */
export const safeLogo = (l: string | null | undefined) => (l && /^\/[A-Za-z0-9_./-]{1,200}$/.test(l) && !l.includes("..") && !l.startsWith("//") ? l : null);
