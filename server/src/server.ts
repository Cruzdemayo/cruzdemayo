import { createApp } from './app.js';
import { env } from './env.js';
import { processPendingFrames } from './services/sutranGps.js';

const app = createApp();

app.listen(env.port, '127.0.0.1', () => {
  console.log(`Cruz de Mayo ERP API escuchando en http://127.0.0.1:${env.port}`);
  console.log(`SUTRAN GPS configurado: ${Boolean(env.sutran.apiUrl && env.sutran.token)} | MTC HRE: ${Boolean(env.mtc.hreUrl && env.mtc.hreToken)}`);
});

if (env.sutran.workerEnabled) {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const summary = await processPendingFrames();
      if (summary.processed > 0) console.log('[sutran-worker]', JSON.stringify(summary));
    } catch (err) {
      console.error('[sutran-worker] error', err);
    } finally {
      running = false;
    }
  }, env.sutran.workerIntervalMs);
  console.log(`Worker SUTRAN activo cada ${env.sutran.workerIntervalMs} ms`);
}
