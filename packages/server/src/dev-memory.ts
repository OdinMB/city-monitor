/**
 * Dev entry for synthetic data held in memory: the API on the data set
 * `npm run db:seed` would write, generated at startup and put straight into
 * the cache, with no Postgres, no cron jobs, no startup ingestion and no
 * outbound requests. It needs Node only: no Docker, no API keys, no .env.
 * Production starts from index.ts and never loads this file.
 *
 * Usage (from the repo root): npm run dev:memory
 *   npm run dev:memory -- --city hamburg   # another city in config/index.ts
 *   npm run dev:memory -- --seed 7         # another data set, as db:seed -- --seed 7
 *   PORT=3101 npm run dev:memory           # another port (default 3001)
 */

import { createLogger } from './lib/logger.js';
import { blockExternalFetch } from './synthetic/local-guard.js';

const log = createLogger('synthetic');

function argument(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i === -1 ? fallback : String(process.argv[i + 1]);
}
const CITY = argument('--city', 'berlin');
const SEED_ARG = argument('--seed', '1');

process.on('unhandledRejection', (reason) => {
  log.error('unhandled rejection — exiting', reason);
  process.exit(1);
});

try {
  const seed = Number(SEED_ARG);
  if (!Number.isSafeInteger(seed)) throw new Error(`--seed ${SEED_ARG}: not a whole number`);

  // Set here, so neither the shell nor .env can give this mode a database or another city
  delete process.env.DATABASE_URL;
  process.env.ACTIVE_CITIES = CITY;
  blockExternalFetch();

  // Imported only now, so no module of the app sees the environment or fetch from before
  const { getCityConfig } = await import('./config/index.js');
  const city = getCityConfig(CITY);
  if (city?.id !== CITY) throw new Error(`--city ${CITY}: not a city in config/index.ts`);
  const { createApp } = await import('./app.js');
  const { generateSyntheticCityData } = await import('./synthetic/generate.js');
  const { cacheSyntheticData } = await import('./synthetic/memory.js');

  const { app, cache, db } = await createApp({ synthetic: true });
  if (db) throw new Error('a database connection was opened; memory mode must run without one');
  const now = new Date();
  cacheSyntheticData(cache, generateSyntheticCityData({ now, seed, city }), now);

  const port = Number(process.env.PORT) || 3001;
  app.listen(port, () => {
    log.info(`memory mode on port ${port}: ${CITY} (seed ${seed}), no database, no ingestion, outbound requests blocked`);
  });
} catch (err) {
  log.error('startup failed', err);
  process.exit(1);
}
