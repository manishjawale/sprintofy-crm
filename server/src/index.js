import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config.js';
import { pool } from './db.js';
import { requireAuth } from './auth.js';
import { HttpError } from './util.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import teamRoutes from './routes/teams.js';
import dealRoutes from './routes/deals.js';
import performanceRoutes from './routes/performance.js';
import projectRoutes from './routes/projects.js';
import taskRoutes from './routes/tasks.js';
import dashboardRoutes from './routes/dashboard.js';
import leadRoutes from './routes/leads.js';
import customerRoutes from './routes/customers.js';
import packageRoutes from './routes/packages.js';
import invoiceRoutes from './routes/invoices.js';
import quoteRoutes from './routes/quotes.js';
import callRoutes from './routes/calls.js';
import meetingRoutes from './routes/meetings.js';
import settingsRoutes from './routes/settings.js';
import portalRoutes from './routes/portal.js';
import publicRoutes from './routes/public.js';
import roleRoutes from './routes/roles.js';
import lookupRoutes from './routes/lookups.js';
import expenseRoutes from './routes/expenses.js';
import analyticsRoutes from './routes/analytics.js';
import insightRoutes from './routes/insights.js';
import searchRoutes from './routes/search.js';
import deliveryRoutes from './routes/delivery.js';
import workRoutes from './routes/work.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // behind Caddy / Nginx

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
  });
  next();
});
// CORS for the Android app (Capacitor serves the app from https://localhost) and any extra origins in APP_ORIGINS.
const appOrigins = new Set(['https://localhost', 'capacitor://localhost', 'http://localhost',
  ...String(process.env.APP_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean)]);
app.use('/api', (req, res, next) => {
  if (req.path.startsWith('/public')) return next();
  const origin = req.headers.origin;
  if (origin && appOrigins.has(origin)) {
    res.set({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
    });
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});
app.use(express.json({ limit: '200kb' }));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/users', requireAuth, userRoutes);
app.use('/api/teams', requireAuth, teamRoutes);
app.use('/api/deals', requireAuth, dealRoutes);
app.use('/api/performance', requireAuth, performanceRoutes);
app.use('/api/projects', requireAuth, projectRoutes);
app.use('/api/tasks', requireAuth, taskRoutes);
app.use('/api/dashboard', requireAuth, dashboardRoutes);
app.use('/api/leads', requireAuth, leadRoutes);
app.use('/api/customers', requireAuth, customerRoutes);
app.use('/api/packages', requireAuth, packageRoutes);
app.use('/api/invoices', requireAuth, invoiceRoutes);
app.use('/api/quotes', requireAuth, quoteRoutes);
app.use('/api/calls', requireAuth, callRoutes);
app.use('/api/meetings', requireAuth, meetingRoutes);
app.use('/api/settings', requireAuth, settingsRoutes);
app.use('/api/portal', requireAuth, portalRoutes);
app.use('/api/roles', requireAuth, roleRoutes);
app.use('/api/lookups', requireAuth, lookupRoutes);
app.use('/api/expenses', requireAuth, expenseRoutes);
app.use('/api/analytics', requireAuth, analyticsRoutes);
app.use('/api/insights', requireAuth, insightRoutes);
app.use('/api/search', requireAuth, searchRoutes);
app.use('/api/delivery', requireAuth, deliveryRoutes);
app.use('/api/work', requireAuth, workRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Optional: serve the built React app from the same process (PM2 / no-Docker setups).
if (config.clientDist && fs.existsSync(config.clientDist)) {
  const dist = path.resolve(config.clientDist);
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  if (err?.code === '23505') return res.status(409).json({ error: 'That record already exists.' });
  if (err?.code === '23503') return res.status(400).json({ error: 'A linked record does not exist.' });
  if (err?.code === '23514' || err?.code === '22P02') return res.status(400).json({ error: 'Some values are not allowed.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

if (config.isProd && config.otpEnabled && !config.smtp.host) {
  console.warn('WARNING: SMTP_HOST is not set, so sign-in codes cannot be sent and nobody can sign in.');
}

app.listen(config.port, () => console.log(`Sprintofy CRM API listening on :${config.port}`));
