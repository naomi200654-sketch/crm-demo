/** AuditLog 只能新增：以 SQLite trigger 阻擋 UPDATE / DELETE（db push 不會建立 trigger，故 setup 時以 raw SQL 安裝） */
import type { PrismaClient } from "@prisma/client";

export async function dropAuditTriggers(p: PrismaClient) {
  await p.$executeRawUnsafe(`DROP TRIGGER IF EXISTS audit_no_update`);
  await p.$executeRawUnsafe(`DROP TRIGGER IF EXISTS audit_no_delete`);
}

export async function installAuditTriggers(p: PrismaClient) {
  await p.$executeRawUnsafe(
    `CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON AuditLog BEGIN SELECT RAISE(ABORT, 'AuditLog 為只增不改'); END`,
  );
  await p.$executeRawUnsafe(
    `CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON AuditLog BEGIN SELECT RAISE(ABORT, 'AuditLog 不可刪除'); END`,
  );
}
