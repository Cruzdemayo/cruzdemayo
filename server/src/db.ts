import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

export const prisma = new PrismaClient();

/** Serializable isolation is supported by SQL Server, not by SQLite. */
export function serializableTx() {
  return env.dbProvider === 'sqlserver' ? { isolationLevel: 'Serializable' as const } : {};
}
