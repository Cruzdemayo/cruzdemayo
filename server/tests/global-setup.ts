import { execSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

/** Creates a fresh SQLite test database and applies the Prisma schema before tests run. */
export default function globalSetup() {
  const serverDir = resolve(__dirname, '..');
  const dbFile = resolve(serverDir, 'prisma', 'test.db');
  for (const f of [dbFile, `${dbFile}-journal`]) {
    if (existsSync(f)) rmSync(f);
  }
  const env = {
    ...process.env,
    DATABASE_URL: 'file:./test.db',
    DB_PROVIDER: 'sqlite',
    JWT_SECRET: 'test-secret',
    INGEST_API_KEY: 'test-ingest-key',
    SUTRAN_GPS_API_URL: '',
    SUTRAN_GPS_TOKEN: '',
    MTC_HRE_API_URL: '',
    MTC_HRE_TOKEN: '',
    MTC_MANIFEST_API_URL: '',
    MTC_MANIFEST_TOKEN: '',
  };
  execSync('npx prisma db push --skip-generate --force-reset', { cwd: serverDir, env, stdio: 'pipe' });
  return () => {
    for (const f of [dbFile, `${dbFile}-journal`]) {
      if (existsSync(f)) rmSync(f);
    }
  };
}
