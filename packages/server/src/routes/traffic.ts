import { Router } from 'express';
import type { Cache } from '../lib/cache.js';
import type { Db } from '../db/index.js';
import { loadTrafficIncidents } from '../db/reads.js';
import { trafficSecondsLeft, type TrafficIncident } from '../cron/ingest-traffic.js';
import { getCityConfig } from '../config/index.js';
import { createLogger } from '../lib/logger.js';
import { CK } from '../lib/cache-keys.js';

const log = createLogger('route:traffic');

export function createTrafficRouter(cache: Cache, db: Db | null = null) {
  const router = Router();

  router.get('/:city/traffic', async (req, res) => {
    const city = getCityConfig(req.params.city);
    if (!city) {
      res.status(404).json({ error: 'City not found' });
      return;
    }

    const cached = cache.getWithMeta<TrafficIncident[]>(CK.trafficIncidents(city.id));
    if (cached) {
      res.json(cached);
      return;
    }

    if (db) {
      try {
        const result = await loadTrafficIncidents(db, city.id);
        if (result) {
          // Past the max age the incidents are not current: answer with none, and remember that
          // for 5 minutes so the next requests skip the database
          const left = trafficSecondsLeft(result.fetchedAt);
          const data = left > 0 ? result.data : [];
          cache.set(CK.trafficIncidents(city.id), data, left > 0 ? Math.min(left, 300) : 300, result.fetchedAt);
          res.json({ data, fetchedAt: result.fetchedAt.toISOString() });
          return;
        }
      } catch (err) {
        log.error(`${city.id} DB read failed`, err);
      }
    }

    res.json({ data: [], fetchedAt: null });
  });

  return router;
}
