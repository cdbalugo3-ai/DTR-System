import dotenv from 'dotenv';
import { Pool } from 'pg';
import fs from 'fs'; import path from 'path';
// Load backend/.env explicitly, not only from the current working
// directory: `npm start` is run from backend/, but if the server is
// started from the repo root (or another folder) dotenv's default
// lookup misses backend/.env entirely — and the pool then silently
// falls back to localhost:5432, which is exactly the ECONNREFUSED
// in the reported error. Try every plausible location; the first
// file that exists wins. (dotenv does not overwrite variables that
// are already set in the real environment.)
for (const p of [
  path.join(process.cwd(), '.env'),
  path.join(__dirname, '..', '..', '..', '.env'), // dist/src/db -> backend/.env
  path.join(__dirname, '..', '..', '.env'),       // src/db (tsx) -> backend/.env
  path.join(__dirname, '..', '..', '..', '..', '.env'), // dist/src/db -> repo-root .env
  path.join(__dirname, '..', '..', '..', '.env'),       // src/db (tsx) -> repo-root .env
]) { if (fs.existsSync(p)) { dotenv.config({ path: p }); break; } }
dotenv.config();
// Pool is created lazily so tests / pg-mem can inject their own pool.
let pool: Pool | null = null;
export function getPool(): Pool {
  if (!pool) {
    // Log ONLY which database target is being used — never the password
    // or the full connection string. This line is what tells you in the
    // backend terminal whether DATABASE_URL was actually seen.
    if (process.env.DATABASE_URL) {
      try { const u = new URL(process.env.DATABASE_URL); console.log(`Database: Neon via DATABASE_URL (host ${u.hostname}, db ${u.pathname.replace('/', '') || 'neondb'})`); }
      catch { console.log('Database: Neon via DATABASE_URL'); }
    } else {
      console.log(`Database: NO DATABASE_URL found — falling back to localhost:${process.env.PGPORT || 5432} (check backend/.env exists and the backend was restarted after creating it)`);
    }
    // Neon (or any hosted Postgres) via a single connection string.
    // Set DATABASE_URL in backend/.env — e.g. a Neon postgresql:// URL
    // with ?sslmode=require. That takes priority over the PGHOST/PGUSER
    // fields below, which remain for a local PostgreSQL install.
    const databaseUrl = process.env.DATABASE_URL;
    if (databaseUrl) {
      // Let node-postgres parse the URL itself: ?sslmode=require turns
      // TLS on and ?channel_binding=require is honoured by pg. Do NOT
      // override `ssl` here — an ssl object would replace the URL's
      // sslmode/channel-binding handling and can break the Neon handshake.
      pool = new Pool({ connectionString: databaseUrl, max: 10 });
    } else {
      const useSsl = (process.env.PGSSLMODE || '').toLowerCase() === 'require';
      pool = new Pool({
        host: process.env.PGHOST || 'localhost',
        port: +(process.env.PGPORT || 5432),
        user: process.env.PGUSER || 'smc_dtr',
        password: process.env.PGPASSWORD || 'smc_dtr',
        database: process.env.PGDATABASE || 'smc_dtr',
        ssl: useSsl ? { rejectUnauthorized: false } : undefined,
        max: 10,
      });
    }
    // An idle-client error on the pool used to be an unhandled 'error'
    // event and crashed the process. Log it and keep the server up;
    // the pool replaces the bad client on its own.
    pool.on('error', (err) => console.error('Database pool error (server kept running):', err.message));
  }
  return pool;
}
export function setPool(p: Pool | any): void { pool = p as Pool; }
export async function runMigrations(p: Pool | any = getPool()): Promise<void> {
  // Migrations live in backend/db/migrations in source. After `tsc`, code
  // runs from dist/src/db, so the same relative path points at
  // dist/db/migrations (which does not exist). Try both locations, plus
  // the tsx/source layout, and use the first one that exists.
  const candidates = [
    path.join(__dirname, '..', '..', 'db', 'migrations'),
    path.join(__dirname, '..', '..', '..', 'db', 'migrations'),
    path.join(process.cwd(), 'db', 'migrations'),
  ];
  const dir = candidates.find(d => fs.existsSync(d));
  if (!dir) throw new Error(`Migrations directory not found. Tried: ${candidates.join(', ')}`);
  // Run each migration ONCE, tracked in schema_migrations. Before this,
  // every `npm start` re-ran all migrations — slow, and a hiccup in any
  // one of them (or a Neon permission quirk on CREATE EXTENSION) killed
  // the startup before the server could listen.
  await p.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const applied = new Set((await p.query('SELECT filename FROM schema_migrations')).rows.map((r: any) => r.filename));
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (applied.has(f)) continue;
    console.log(`Applying migration ${f}...`);
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    await p.query(sql);
    await p.query('INSERT INTO schema_migrations(filename) VALUES($1) ON CONFLICT (filename) DO NOTHING', [f]);
    console.log(`Migration ${f} applied.`);
  }
}
export type Db = Pool | any;
