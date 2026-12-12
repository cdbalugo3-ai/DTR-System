import { getPool, runMigrations } from '../src/db/pool';
runMigrations(getPool()).then(() => { console.log('Migrations applied.'); process.exit(0); }).catch(e => { console.error(e); process.exit(1); });
