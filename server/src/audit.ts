import { prisma } from './db.js';

export async function audit(
  user: { id: number; email: string; name?: string; role?: string } | null | undefined,
  action: string,
  entity: string,
  entityId: string | number | null,
  detail?: unknown,
) {
  await prisma.auditLog.create({
    data: {
      userId: user?.id ?? null,
      userEmail: user?.email ?? null,
      action,
      entity,
      entityId: entityId === null ? null : String(entityId),
      detail: detail === undefined ? null : JSON.stringify(detail),
    },
  });
}
