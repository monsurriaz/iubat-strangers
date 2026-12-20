import pg from 'pg';
import { config, type AppConfig } from '../config.js';
import { logger } from '../logger.js';

const { Pool } = pg;

export function createPool(cfg: AppConfig = config): pg.Pool {
  const pool = new Pool({
    connectionString: cfg.databaseUrl,
    max: cfg.databasePoolMax,
    ssl: cfg.databaseSsl ? { rejectUnauthorized: false } : undefined,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  pool.on('error', (err) => {
    logger.error('db.pool_error', { error: err.message });
  });

  return pool;
}

export const pool = createPool();

export async function checkDbHealth(db: pg.Pool = pool): Promise<boolean> {
  try {
    await db.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

export async function closePool(db: pg.Pool = pool): Promise<void> {
  await db.end();
}
