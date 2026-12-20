// Switches prisma/schema.prisma between SQLite (local development) and SQL Server (production),
// then generates the Prisma client. Usage:
//   node scripts/use-sqlserver.mjs sqlserver
//   node scripts/use-sqlserver.mjs sqlite
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const target = process.argv[2] === 'sqlserver' ? 'sqlserver' : 'sqlite';
const file = new URL('../prisma/schema.prisma', import.meta.url);
const source = readFileSync(file, 'utf8');
const updated = source.replace(/provider = "(sqlite|sqlserver)"/, `provider = "${target}"`);
writeFileSync(file, updated);
console.log(`Prisma provider cambiado a: ${target}`);
if (target === 'sqlserver') {
  console.log('Recuerde definir DATABASE_URL con la cadena de SQL Server y ejecutar `npx prisma migrate deploy` o `npx prisma db push` dentro de server/.');
}
execSync('npx prisma generate', { stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') });
