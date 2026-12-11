// Public website enquiry endpoint: lets your website's contact form create leads directly.
// Enable by setting LEAD_FORM_KEY in the environment; the form must send it in the X-Lead-Key header.
import express from 'express';
import crypto from 'node:crypto';
import { one } from '../db.js';
import { ah, clean, HttpError } from '../util.js';
import { checkService } from './leads.js';

const router = express.Router();
const hits = new Map();

// CORS for browser forms. LEAD_FORM_ORIGINS="https://sprintofy.com,https://www.sprintofy.com"
router.use((req, res, next) => {
  const allowed = String(process.env.LEAD_FORM_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  if (origin && allowed.includes(origin)) {
    res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type, X-Lead-Key', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' });
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
});

router.post('/leads', ah(async (req, res) => {
  const key = process.env.LEAD_FORM_KEY || '';
  const given = String(req.headers['x-lead-key'] || '');
  if (!key || given.length !== key.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key))) throw new HttpError(401, 'Invalid key.');
  // 30 enquiries per IP per hour
  const now = Date.now(), h = hits.get(req.ip) || [];
  const recent = h.filter((t) => now - t < 3600e3);
  if (recent.length >= 30) throw new HttpError(429, 'Too many enquiries. Please try later.');
  recent.push(now); hits.set(req.ip, recent);
  if (hits.size > 5000) hits.clear();

  const d = clean(req.body, {
    name: { type: 'string', required: true, max: 120 },
    company: { type: 'string', max: 200 },
    phone: { type: 'string', max: 40 },
    email: { type: 'email' },
    city: { type: 'string', max: 80 },
    service: { type: 'string', max: 80 },
    requirement: { type: 'text', max: 3000 },
    source: { type: 'string', max: 80 },
  });
  if (!d.phone && !d.email) throw new HttpError(400, 'Phone or email is required.');
  try { await checkService(d); } catch { d.service = ''; } // unknown service from a web form: keep the lead, drop the service
  const r = await one(
    `INSERT INTO leads (name, company, phone, email, city, service, requirement, source, next_follow_up)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,current_date) RETURNING id`,
    [d.name, d.company || '', d.phone || '', d.email || '', d.city || '', d.service || '', d.requirement || '', d.source || 'Website']);
  await one(`INSERT INTO activities (entity_type, entity_id, kind, body) VALUES ('lead',$1,'Note','Enquiry received from the website form') RETURNING id`, [r.id]);
  res.status(201).json({ ok: true });
}));

export default router;
