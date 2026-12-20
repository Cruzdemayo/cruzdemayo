import { prisma } from '../db.js';

/** Persisted operational settings (key/value). */
export async function getSetting(key: string, fallback: string): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key } });
  return row?.value ?? fallback;
}

export async function setSetting(key: string, value: string) {
  return prisma.setting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

export async function salesOpen(): Promise<boolean> {
  return (await getSetting('salesOpen', 'true')) !== 'false';
}
