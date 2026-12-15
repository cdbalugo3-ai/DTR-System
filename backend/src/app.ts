// MUST be first: Express 4 does not catch errors thrown inside async
// route handlers. Without this, one failed DB query (e.g. GET
// /api/employees returning 500) becomes an unhandled promise rejection
// and kills the whole backend process — that is why the backend kept
// "stopping" after npm start. With it, async errors go to the error
// handler below and the server stays up.
import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import { authRouter } from './routes/auth';
import { employeesRouter } from './routes/employees';
import { attendanceRouter } from './routes/attendance';
import { rosterRouter } from './routes/guard-roster';
import { qrRouter } from './routes/qr';
import { scansRouter } from './routes/scans';
import { dtrRouter } from './routes/dtr';
import { correctionsRouter } from './routes/corrections';
import { reportsRouter, miscRouter } from './routes/reports';
export function createApp() {
  const app = express();
  // Behind Render's proxy, req.ip should be the real client IP (used by
  // the login attempt limit), not the proxy's.
  app.set('trust proxy', 1);
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, system: 'SMC DTR SYSTEM', timeZone: 'Asia/Manila' }));
  app.use('/api/auth', authRouter);
  app.use('/api/employees', employeesRouter);
  app.use('/api/attendance', attendanceRouter);
  app.use('/api/guard-roster', rosterRouter);
  app.use('/api/qr', qrRouter);
  app.use('/api/scans', scansRouter);
  app.use('/api/dtr', dtrRouter);
  app.use('/api/corrections', correctionsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api', miscRouter);
  app.use((err: any, _req: any, res: any, _next: any) => {
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });
  return app;
}
