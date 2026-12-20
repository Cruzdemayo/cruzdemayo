import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// Single administrator for every area of the ERP, the public website management and all integrations.
const ADMIN = {
  username: (process.env.SEED_ADMIN_USERNAME || 'chipanalimanorte').trim().toLowerCase(),
  email: (process.env.SEED_ADMIN_EMAIL || 'chipanalimanorte@cruzademayo.pe').trim().toLowerCase(),
  name: process.env.SEED_ADMIN_NAME || 'Administrador General',
  role: 'GERENCIA',
  password: process.env.SEED_ADMIN_PASSWORD || 'chipana010203',
};

// Optional extra staff accounts (only when SEED_STAFF=1). The administrator can also create them in the ERP.
const STAFF = [
  { email: 'boleteria@cruzademayo.pe', username: 'boleteria', name: 'Recepcion y Boleteria', role: 'BOLETERIA', password: process.env.SEED_BOLETERIA_PASSWORD || 'Boleteria123!' },
  { email: 'caja@cruzademayo.pe', username: 'caja', name: 'Caja', role: 'CAJA', password: process.env.SEED_CAJA_PASSWORD || 'Caja123!' },
  { email: 'despacho@cruzademayo.pe', username: 'despacho', name: 'Despacho y Centro de Control', role: 'DESPACHO_GPS', password: process.env.SEED_DESPACHO_PASSWORD || 'Despacho123!' },
];

async function upsertUser(u: { username: string; email: string; name: string; role: string; password: string }) {
  const passwordHash = await bcrypt.hash(u.password, 10);
  const existing = await prisma.user.findFirst({ where: { OR: [{ username: u.username }, { email: u.email }] } });
  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: { email: u.email, username: u.username, name: u.name, role: u.role, passwordHash, active: true },
    });
    console.log(`Usuario actualizado: ${u.username} (${u.role})`);
    return;
  }
  await prisma.user.create({
    data: { email: u.email, username: u.username, name: u.name, role: u.role, passwordHash },
  });
  console.log(`Usuario creado: ${u.username} (${u.role})`);
}

async function main() {
  await upsertUser(ADMIN);
  if (process.env.SEED_STAFF === '1') {
    for (const u of STAFF) await upsertUser(u);
  }
  console.log('Seed completado. Un solo administrador gestiona la web, el ERP y las integraciones.');
  console.log('Los destinos, rutas y viajes se administran desde el ERP.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
