import 'dotenv/config';

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export const env = {
  port: num('PORT', 4000) > 0 ? num('PORT', 4000) : 4000,
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  ingestApiKey: process.env.INGEST_API_KEY || '',
  dbProvider: process.env.DB_PROVIDER || (process.env.DATABASE_URL?.startsWith('sqlserver') ? 'sqlserver' : 'sqlite'),

  sutran: {
    apiUrl: process.env.SUTRAN_GPS_API_URL || '',
    token: process.env.SUTRAN_GPS_TOKEN || '',
    batchSize: num('SUTRAN_GPS_BATCH_SIZE', 100),
    maxAttempts: num('SUTRAN_GPS_MAX_ATTEMPTS', 5),
    timeoutMs: num('SUTRAN_GPS_TIMEOUT_MS', 15000),
    workerEnabled: process.env.SUTRAN_WORKER_ENABLED === 'true',
    workerIntervalMs: num('SUTRAN_WORKER_INTERVAL_MS', 15000),
  },

  gps: {
    signalLossMinutes: num('GPS_SIGNAL_LOSS_MINUTES', 5),
  },

  mtc: {
    hreUrl: process.env.MTC_HRE_API_URL || '',
    hreToken: process.env.MTC_HRE_TOKEN || '',
    manifestUrl: process.env.MTC_MANIFEST_API_URL || '',
    manifestToken: process.env.MTC_MANIFEST_TOKEN || '',
    timeoutMs: num('MTC_TIMEOUT_MS', 15000),
  },
};
