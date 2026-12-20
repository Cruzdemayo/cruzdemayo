import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
    globalSetup: ['./tests/global-setup.ts'],
    // Dedicated test database; never touch the development database.
    env: {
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
    },
  },
});
