import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { loadLead } from '../access.js';
import { ah, clean, idParam, bad, forbidden, LEAD_STATUSES, ACTIVITY_KINDS } from '../util.js';
import { assertLookup, canonical } from '../lookups.js';
import { today } from '../config.js';
import { telecallers } from './meetings.js';

const router = express.Router();

export const leadSpec = {
  name: { type: 'string', required: true, max: 120, label: 'Name' },
  company: { type: 'string', max: 200 },
  phone: { type: 'string', max: 40 },
  email: { type: 'email' },
  city: { type: 'string', max: 80 },
  source: { type: 'string', max: 80 },
  service: { type: 'string', max: 80 },
  requirement: { type: 'text' },
  budget: { type: 'number', min: 0 },
  status: { type: 'enum', values: LEAD_STATUSES },
  lost_reason: { type: 'string', max: 300 },
  owner_id: { type: 'id', label: 'Owner' },
  next_follow_up: { type: 'date', label: 'Next follow-up' },
};

const SELECT = `
  SELECT l.*, u.name AS owner_name, tc.name AS telecaller_name, c.name AS customer_name, d.title AS deal_title,
    (SELECT count(*)::int FROM activities a WHERE a.entity_type = 'lead' AND a.entity_id = l.id) AS activity_count
  FROM leads l
  LEFT JOIN users u ON u.id = l.owner_id
  LEFT JOIN users tc ON tc.id = l.telecaller_id
  LEFT JOIN customers c ON c.id = l.customer_id
  LEFT JOIN deals d ON d.id = l.deal_id`;

const viewPerm = requirePerm('leads.view.all', 'leads.view.own');

export const NOT_SURE = 'Multiple / not sure';
export async function checkService(d, current) {
  if (!d.service || d.service === NOT_SURE) return;
  await assertLookup('service', d.service, current);
  d.service = await canonical('service', d.service);
}

router.get('/', viewPerm, ah(async (req, res) => {
  const where = [], params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (!can(req.user, 'leads.view.all')) where.push(`l.owner_id = ${p(req.user.id)}`);
  else if (req.query.owner_id === 'none') where.push('l.owner_id IS NULL');
  else if (req.query.owner_id) where.push(`l.owner_id = ${p(Number(req.query.owner_id) || 0)}`);
  if (req.query.status === 'open') where.push(`l.status NOT IN ('Converted','Lost')`);
  else if (LEAD_STATUSES.includes(req.query.status)) where.push(`l.status = ${p(req.query.status)}`);
  if (req.query.source) where.push(`l.source = ${p(String(req.query.source).slice(0, 80))}`);
  if (req.query.follow === 'today') where.push(`l.next_follow_up = current_date AND l.status NOT IN ('Converted','Lost')`);
  if (req.query.follow === 'overdue') where.push(`l.next_follow_up < current_date AND l.status NOT IN ('Converted','Lost')`);
  if (req.query.follow === 'due') where.push(`l.next_follow_up <= current_date AND l.status NOT IN ('Converted','Lost')`);
  if (req.query.q) {
    const q = p(`%${String(req.query.q).slice(0, 100)}%`);
    where.push(`(l.name ILIKE ${q} OR l.company ILIKE ${q} OR l.phone ILIKE ${q} OR l.email ILIKE ${q})`);
  }
  const rows = await many(
    `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY (l.status IN ('Converted','Lost')), l.next_follow_up NULLS LAST, l.created_at DESC LIMIT 2000`, params);
  res.json(rows);
}));


router.get('/:id', viewPerm, ah(async (req, res) => {
  const l = await loadLead(req.user, idParam(req));
  const lead = await one(`${SELECT} WHERE l.id = $1`, [l.id]);
  lead.activity = await many(
    `SELECT a.id, a.kind, a.body, a.created_at, u.name AS user_name FROM activities a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.entity_type = 'lead' AND a.entity_id = $1 ORDER BY a.created_at DESC, a.id DESC`, [l.id]);
  res.json(lead);
}));

async function resolveOwner(req, ownerId, current) {
  if (ownerId === undefined) return current === undefined ? req.user.id : current;
  if (ownerId === current || (current === undefined && ownerId === req.user.id)) return ownerId;
  if (!can(req.user, 'leads.assign')) throw forbidden('Only managers can assign leads to someone else.');
  if (ownerId === null) return null;
  const u = await one(`SELECT id FROM users WHERE id = $1 AND is_active AND role <> 'customer'`, [ownerId]);
  if (!u) throw bad('Owner not found.');
  return ownerId;
}

/** Managers can give a lead to a telecaller from the lead form. */
async function resolveTelecaller(req, current = null) {
  if (!('telecaller_id' in (req.body || {}))) return undefined;
  const { telecaller_id: t } = clean(req.body, { telecaller_id: { type: 'id', label: 'Telecaller' } });
  if ((t ?? null) === current) return undefined;
  if (!can(req.user, 'leads.assign')) throw forbidden('Only managers can give leads to telecallers.');
  if (t && !(await telecallers()).some((x) => x.id === t)) throw bad('Choose a telecaller.');
  return t ?? null;
}

router.post('/', requirePerm('leads.create'), ah(async (req, res) => {
  const d = clean(req.body, leadSpec);
  await checkService(d);
  const owner = await resolveOwner(req, d.owner_id, undefined);
  const tele = await resolveTelecaller(req);
  const id = await tx(async (c) => {
    const r = await c.query(
      `INSERT INTO leads (name, company, phone, email, city, source, service, requirement, budget, status, lost_reason, owner_id, next_follow_up, created_by, telecaller_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [d.name, d.company || '', d.phone || '', d.email || '', d.city || '', d.source || '', d.service || '', d.requirement || '',
        d.budget || 0, d.status || 'New', d.lost_reason || '', owner, d.next_follow_up ?? today(), req.user.id, tele ?? null]);
    await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`,
      [r.rows[0].id, req.user.id, `Lead added${d.source ? ` from ${d.source}` : ''}`]);
    return r.rows[0].id;
  });
  res.status(201).json(await one(`${SELECT} WHERE l.id = $1`, [id]));
}));

router.put('/:id', requirePerm('leads.edit.all', 'leads.edit.own'), ah(async (req, res) => {
  const cur = await loadLead(req.user, idParam(req));
  if (!can(req.user, 'leads.edit.all') && cur.owner_id !== req.user.id) throw forbidden();
  const d = clean(req.body, leadSpec, { partial: true });
  await checkService(d, cur.service);
  if ('owner_id' in d) d.owner_id = await resolveOwner(req, d.owner_id, cur.owner_id);
  const tele = await resolveTelecaller(req, cur.telecaller_id);
  if (tele !== undefined) d.telecaller_id = tele;
  if (d.status === 'Converted' && cur.status !== 'Converted') d.converted_at = new Date().toISOString();
  const keys = Object.keys(d);
  if (!keys.length) return res.json(await one(`${SELECT} WHERE l.id = $1`, [cur.id]));
  await tx(async (c) => {
    await c.query(`UPDATE leads SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1}`,
      [...keys.map((k) => d[k]), cur.id]);
    const changes = [];
    if (d.status && d.status !== cur.status) changes.push(`Status: ${cur.status} → ${d.status}${d.status === 'Lost' && d.lost_reason ? ` (${d.lost_reason})` : ''}`);
    if ('owner_id' in d && d.owner_id !== cur.owner_id) {
      const o = d.owner_id ? (await c.query('SELECT name FROM users WHERE id = $1', [d.owner_id])).rows[0]?.name : 'nobody';
      changes.push(`Assigned to ${o}`);
    }
    if ('telecaller_id' in d) {
      const t = d.telecaller_id ? (await c.query('SELECT name FROM users WHERE id = $1', [d.telecaller_id])).rows[0]?.name : null;
      changes.push(t ? `Given to ${t} for calling` : 'Returned to the calling pool');
    }
    if (changes.length) await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`, [cur.id, req.user.id, changes.join('. ')]);
  });
  res.json(await one(`${SELECT} WHERE l.id = $1`, [cur.id]));
}));

router.delete('/:id', requirePerm('leads.delete'), ah(async (req, res) => {
  const id = idParam(req);
  await tx(async (c) => {
    await c.query(`DELETE FROM activities WHERE entity_type = 'lead' AND entity_id = $1`, [id]);
    const r = await c.query('DELETE FROM leads WHERE id = $1 RETURNING id', [id]);
    if (!r.rows.length) throw bad('Lead not found.');
  });
  res.json({ ok: true });
}));

/** Log a call / meeting / note, optionally setting the next follow-up date and status in one go. */
router.post('/:id/activities', viewPerm, ah(async (req, res) => {
  const l = await loadLead(req.user, idParam(req));
  if (!can(req.user, 'leads.edit.all') && l.owner_id !== req.user.id) throw forbidden();
  const d = clean(req.body, {
    kind: { type: 'enum', values: ACTIVITY_KINDS, required: true },
    body: { type: 'text', required: true, max: 3000, label: 'Note' },
    next_follow_up: { type: 'date', label: 'Next follow-up' },
    status: { type: 'enum', values: LEAD_STATUSES },
  });
  await tx(async (c) => {
    await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,$3,$4)`, [l.id, req.user.id, d.kind, d.body]);
    const sets = ['updated_at = now()'], vals = [];
    if (['Call', 'Email', 'Meeting', 'WhatsApp'].includes(d.kind)) sets.push('last_contacted_at = now()');
    if ('next_follow_up' in d) { vals.push(d.next_follow_up); sets.push(`next_follow_up = $${vals.length}`); }
    let status = d.status;
    if (!status && l.status === 'New' && sets.includes('last_contacted_at = now()')) status = 'Contacted';
    if (status && status !== l.status) {
      vals.push(status); sets.push(`status = $${vals.length}`);
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`, [l.id, req.user.id, `Status: ${l.status} → ${status}`]);
    }
    vals.push(l.id);
    await c.query(`UPDATE leads SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
  });
  res.status(201).json(await one(`${SELECT} WHERE l.id = $1`, [l.id]));
}));

export default router;
