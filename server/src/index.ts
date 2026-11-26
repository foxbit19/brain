import { setTimeout as sleep } from 'node:timers/promises';
import { loadConfig } from './config.js';
import { migrate, seedProfile } from './db/migrate.js';
import { createPool } from './db/pool.js';
import { startHttpServer } from './http.js';

const MIGRATE_ATTEMPTS = 10;

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);

  for (let attempt = 1; ; attempt++) {
    try {
      const applied = await migrate(pool);
      if (applied.length) console.error(`Applied migrations: ${applied.join(', ')}`);
      break;
    } catch (err) {
      if (attempt >= MIGRATE_ATTEMPTS) throw err;
      console.error(`Database not ready (attempt ${attempt}/${MIGRATE_ATTEMPTS}): ${(err as Error).message}`);
      await sleep(2000);
    }
  }
  await seedProfile(pool);

  const running = await startHttpServer(pool, { port: config.port });
  console.error(`foxbitbrain MCP listening on :${config.port}`);

  const shutdown = async (signal: string) => {
    console.error(`${signal} received, shutting down`);
    await running.close();
    await pool.end();
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
