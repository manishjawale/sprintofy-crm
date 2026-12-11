import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { today } from '../config.js';
import { loadLead, loadCustomer } from '../access.js';
import { ah, clean, idParam, bad, forbidden, notFound, STAGES, NOTE_KINDS } from '../util.js';
import { assertLookup, canonical } from '../lookups.js';

const router = express.Router();

const spec = {
  title: { type: 'string', required: true, max: 200, label: 'Deal name' },
  client_name: { type: 'string', required: true, max: 200, label: 'Client' },
  contact_name: { type: 'string', max: 120 },
  contact_phone: { type: 'string', max: 40 },
  contact_email: { type: 'email', label: 'Contact email' },
  service: { type: 'string', required: true, max: 80 },
  source: { type: 'string', max: 80 },
  value: { type: 'number', min: 0, label: 'Deal value' },
  stage: { type: 'enum', values: STAGES },
  expected_close: { type: 'date', label: 'Expected close' },
  closed_on: { type: 'date', label: 'Closed on' },
  lost_reason: { type: 'string', max: 300 },
  notes: { type: 'text' },
  owner_id: { type: 'id', label: 'Owner' },
  customer_id: { type: 'id', label: 'Customer' },
  lead_id: { type: 'id', label: 'Lead' },
};

const SELECT = `SELECT d.*, u.name AS owner_name, c.name AS customer_name FROM deals d JOIN users u ON u.id = d.owner_id LEFT JOIN customers c ON c.id = d.customer_id`;
const canSeeAll = (u) => can(u, 'deals.view.all');

async function load(req, id) {
  const deal = await one(`${SELECT} WHERE d.id = $1`, [id]);
  if (!deal) throw notFound('Deal');
  // Sales users only see their own deals; report "not found" rather than leak existence.
  if (!canSeeAll(req.user) && deal.owner_id !== req.user.id) throw notFound('Deal');
  return deal;
}

router.get('/', requirePerm('deals.view.all', 'deals.view.own'), ah(async (req, res) => {
  const where = [], params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (!canSeeAll(req.user)) add('d.owner_id = ?', req.user.id);
  else if (req.query.owner_id) add('d.owner_id = ?', Number(req.query.owner_id) || 0);
  if (req.query.stage === 'open') where.push(`d.stage NOT IN ('Won','Lost')`);
  else if (STAGES.includes(req.query.stage)) add('d.stage = ?', req.query.stage);
  if (req.query.service) add('d.service = ?', String(req.query.service).slice(0, 80));
  if (req.query.q) add(`(d.title ILIKE ? OR d.client_name ILIKE $${params.length + 1} OR d.contact_name ILIKE $${params.length + 1})`, `%${String(req.query.q).slice(0, 100)}%`);
  const rows = await many(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.updated_at DESC LIMIT 1000`, params);
  res.json(rows);
}));

router.get('/:id', requirePerm('deals.view.all', 'deals.view.own'), ah(async (req, res) => {
  const deal = await load(req, idParam(req));
  deal.activity = await many(
    `SELECT n.id, n.kind, n.body, n.created_at, u.name AS user_name FROM deal_notes n
     LEFT JOIN users u ON u.id = n.user_id WHERE n.deal_id = $1 ORDER BY n.created_at DESC, n.id DESC`,
    [deal.id],
  );
  deal.project = await one('SELECT id, name, status FROM projects WHERE deal_id = $1 ORDER BY id LIMIT 1', [deal.id]);
  res.json(deal);
}));

async function resolveOwner(req, ownerId, current) {
  if (ownerId == null || ownerId === current || (current == null && ownerId === req.user.id)) return current ?? req.user.id;
  if (!can(req.user, 'deals.reassign')) throw forbidden('Only managers can assign deals to someone else.');
  const u = await one('SELECT id FROM users WHERE id = $1 AND is_active', [ownerId]);
  if (!u) throw bad('Owner not found.');
  return ownerId;
}

router.post('/', requirePerm('deals.create'), ah(async (req, res) => {
  const d = clean(req.body, spec);
  await assertLookup('service', d.service);
  d.service = await canonical('service', d.service);
  const owner = await resolveOwner(req, d.owner_id, null);
  if (d.lead_id) await loadLead(req.user, d.lead_id);
  if (d.customer_id) await loadCustomer(req.user, d.customer_id);
  const stage = d.stage || 'Qualified';
  const closed = ['Won', 'Lost'].includes(stage) ? d.closed_on || today() : null;
  const id = await tx(async (c) => {
    const r = await c.query(
      `INSERT INTO deals (title, client_name, contact_name, contact_phone, contact_email, service, source, value, stage,
         expected_close, closed_on, lost_reason, notes, owner_id, created_by, customer_id, lead_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
      [d.title, d.client_name, d.contact_name || '', d.contact_phone || '', d.contact_email || '', d.service, d.source || '',
        d.value || 0, stage, d.expected_close ?? null, closed, d.lost_reason || '', d.notes || '', owner, req.user.id,
        d.customer_id ?? null, d.lead_id ?? null],
    );
    if (d.lead_id) {
      await c.query(`UPDATE leads SET status = 'Converted', deal_id = $1, converted_at = COALESCE(converted_at, now()), updated_at = now() WHERE id = $2`, [r.rows[0].id, d.lead_id]);
    }
    await c.query(`INSERT INTO deal_notes (deal_id, user_id, kind, body) VALUES ($1,$2,'Stage change',$3)`, [r.rows[0].id, req.user.id, `Deal created at stage ${stage}`]);
    return r.rows[0].id;
  });
  res.status(201).json(await one(`${SELECT} WHERE d.id = $1`, [id]));
}));

router.put('/:id', requirePerm('deals.edit.all', 'deals.edit.own'), ah(async (req, res) => {
  const cur = await load(req, idParam(req));
  if (!can(req.user, 'deals.edit.all') && cur.owner_id !== req.user.id) throw forbidden();
  const d = clean(req.body, spec, { partial: true });
  if (d.service) { await assertLookup('service', d.service, cur.service); d.service = await canonical('service', d.service); }
  if ('owner_id' in d) d.owner_id = await resolveOwner(req, d.owner_id, cur.owner_id);
  if (d.customer_id && d.customer_id !== cur.customer_id) await loadCustomer(req.user, d.customer_id);
  if (d.lead_id && d.lead_id !== cur.lead_id) await loadLead(req.user, d.lead_id);
  const stageChanged = d.stage && d.stage !== cur.stage;
  if (stageChanged) {
    if (['Won', 'Lost'].includes(d.stage)) d.closed_on = d.closed_on || today();
    else d.closed_on = null;
  }
  const keys = Object.keys(d);
  if (!keys.length) return res.json(cur);
  await tx(async (c) => {
    const sets = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
    await c.query(`UPDATE deals SET ${sets}, updated_at = now() WHERE id = $${keys.length + 1}`, [...keys.map((k) => d[k]), cur.id]);
    if (stageChanged) {
      await c.query(`INSERT INTO deal_notes (deal_id, user_id, kind, body) VALUES ($1,$2,'Stage change',$3)`,
        [cur.id, req.user.id, `Moved from ${cur.stage} to ${d.stage}${d.stage === 'Lost' && d.lost_reason ? ` — ${d.lost_reason}` : ''}`]);
    }
  });
  res.json(await one(`${SELECT} WHERE d.id = $1`, [cur.id]));
}));

router.delete('/:id', requirePerm('deals.delete'), ah(async (req, res) => {
  const r = await one('DELETE FROM deals WHERE id = $1 RETURNING id', [idParam(req)]);
  if (!r) throw notFound('Deal');
  res.json({ ok: true });
}));

router.post('/:id/notes', requirePerm('deals.view.all', 'deals.view.own'), ah(async (req, res) => {
  const deal = await load(req, idParam(req));
  const d = clean(req.body, { kind: { type: 'enum', values: NOTE_KINDS, required: true }, body: { type: 'text', required: true, max: 3000, label: 'Note' } });
  const n = await one(
    `INSERT INTO deal_notes (deal_id, user_id, kind, body) VALUES ($1,$2,$3,$4) RETURNING id, kind, body, created_at`,
    [deal.id, req.user.id, d.kind, d.body],
  );
  await one('UPDATE deals SET updated_at = now() WHERE id = $1 RETURNING id', [deal.id]);
  res.status(201).json({ ...n, user_name: req.user.name });
}));

export default router;
