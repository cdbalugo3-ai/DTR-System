import { createApp } from './app';
import { config } from './config/env';
import { getPool, runMigrations } from './db/pool';
import { setWorkSchedules } from './services/attendance-rules';

// After startup, a single bad request must never kill the server.
// Log it and keep listening; only a failure to start at all exits.
process.on('unhandledRejection', (e) => console.error('Unhandled rejection (server kept running):', e));
process.on('uncaughtException', (e) => console.error('Uncaught exception (server kept running):', e));

async function main() {
  await runMigrations(getPool());
  try {
    const { rows } = await getPool().query("SELECT value FROM settings WHERE key='work_schedules'");
    if (rows[0]?.value) setWorkSchedules(rows[0].value);
  } catch { /* defaults stand if settings cannot be read yet */ }
  const app = createApp();
  const server = app.listen(config.port, () => console.log(`SMC DTR backend listening on :${config.port} (Asia/Manila)`));
  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${config.port} is already in use — another backend is already running. Stop the old one (Ctrl+C in its terminal) and start again; do not start a second copy.`);
      process.exit(1);
    }
    console.error('Server error:', err);
  });
  // Graceful stop on Ctrl+C.
  process.on('SIGINT', () => { console.log('Stopping backend...'); server.close(() => process.exit(0)); });
}
main().catch(e => {
  console.error('Backend could not start:', e?.message || e);
  console.error('Check backend/.env (DATABASE_URL) and run `npm run migrate` to see the full error, then start again.');
  process.exit(1);
});
