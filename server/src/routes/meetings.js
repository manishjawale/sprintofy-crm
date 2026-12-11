// Meetings booked for the sales team (by telecallers, managers, or salespeople themselves),
// and what happened at each one.
import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { effectivePermissions } from '../permissions.js';
import { ah, clean, idParam, bad, forbidden, notFound, HttpError } from '../util.js';
import { config } from '../config.js';

const router = express.Router();
const ANY = ['meetings.view.own', 'meetings.view.all', 'meetings.manage', 'calls.make'];
router.use(requirePerm(...ANY));

export const MEETING_MODES = ['Client visit', 'Office visit', 'Video call', 'Phone call'];

export const meetingSpec = {
  lead_id: { type: 'id', label: 'Lead' },
  customer_id: { type: 'id', label: 'Customer' },
  title: { type: 'string', max: 200 },
  starts_at: { type: 'datetime', required: true, label: 'Meeting time' },
  duration_min: { type: 'int', min: 15, maxN: 480, label: 'Duration' },
  mode: { type: 'enum', values: MEETING_MODES, label: 'Meeting type' },
  location: { type: 'string', max: 500, label: 'Address or link' },
  brief: { type: 'text', max: 3000 },
  assigned_to: { type: 'id', required: true, label: 'Salesperson' },
  handover: { type: 'bool' },
  allow_clash: { type: 'bool' },
};

/** Active staff who can take meetings (anyone with a meetings permission). */
export async function salesPeople() {
  const rows = await many(
    `SELECT u.id, u.name, u.title, u.role, r.name AS role_label, r.permissions AS role_permissions, u.extra_permissions, u.revoked_permissions
     FROM users u JOIN roles r ON r.key = u.role WHERE u.is_active AND u.role <> 'customer' ORDER BY u.name`);
  return rows
    .filter((u) => {
      const p = effectivePermissions(u.role, u.role_permissions || [], u.extra_permissions || [], u.revoked_permissions || []);
      const meets = p.includes('*') || p.includes('meetings.view.own') || p.includes('meetings.view.all');
      const sells = p.includes('*') || p.includes('leads.view.own') || p.includes('leads.view.all') || p.includes('deals.create');
      return meets && sells;
    })
    .map(({ id, name, title, role_label }) => ({ id, name, title, role_label }));
}

/** People who work the call desk (for managers' filters and lead distribution). */
export async function telecallers() {
  const rows = await many(
    `SELECT u.id, u.name, u.role, r.permissions AS role_permissions, u.extra_permissions, u.revoked_permissions
     FROM users u JOIN roles r ON r.key = u.role WHERE u.is_active AND u.role NOT IN ('customer','admin') ORDER BY u.name`);
  return rows
    .filter((u) => effectivePermissions(u.role, u.role_permissions || [], u.extra_permissions || [], u.revoked_permissions || []).includes('calls.make'))
    .map(({ id, name }) => ({ id, name }));
}

const SELECT = `
  SELECT m.*, a.name AS assigned_name, b.name AS booked_by_name,
    COALESCE(c.name, NULLIF(l.company, ''), l.name) AS client_name,
    COALESCE(c.contact_name, l.name) AS contact_name, COALESCE(NULLIF(c.phone, ''), l.phone) AS phone,
    l.status AS lead_status, l.telecaller_id, l.owner_id AS lead_owner_id,
    m.starts_at + make_interval(mins => m.duration_min) AS ends_at
  FROM meetings m
  JOIN users a ON a.id = m.assigned_to
  LEFT JOIN users b ON b.id = m.booked_by
  LEFT JOIN leads l ON l.id = m.lead_id
  LEFT JOIN customers c ON c.id = m.customer_id`;

const seesAll = (u) => can(u, 'meetings.view.all') || can(u, 'meetings.manage');
const involved = (u, m) => m.assigned_to === u.id || m.booked_by === u.id;

async function loadMeeting(user, id) {
  const m = await one(`${SELECT} WHERE m.id = $1`, [id]);
  if (!m || (!seesAll(user) && !involved(user, m))) throw notFound('Meeting');
  return m;
}

const fmt = (iso) => new Intl.DateTimeFormat('en-IN', { timeZone: config.tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** Scheduled meetings of this person that overlap [start, start+duration). */
export async function clashes(c, userId, startIso, duration, exceptId = 0) {
  const r = await c.query(
    `SELECT m.id, m.starts_at, m.duration_min, COALESCE(cu.name, NULLIF(l.company, ''), l.name) AS client_name
     FROM meetings m LEFT JOIN leads l ON l.id = m.lead_id LEFT JOIN customers cu ON cu.id = m.customer_id
     WHERE m.assigned_to = $1 AND m.status = 'Scheduled' AND m.id <> $4
       AND m.starts_at < $2::timestamptz + make_interval(mins => $3::int)
       AND m.starts_at + make_interval(mins => m.duration_min) > $2::timestamptz`, [userId, startIso, duration, exceptId]);
  return r.rows;
}

/**
 * Book a meeting inside a transaction. Checks the salesperson, clashes, and (for leads) moves the lead to
 * "Meeting booked", optionally handing it over to the salesperson. Returns the new meeting id.
 */
export async function bookMeeting(c, user, d, lead, customer) {
  const reps = await salesPeople();
  const rep = reps.find((r) => r.id === d.assigned_to);
  if (!rep) throw bad('Choose a salesperson who takes meetings.');
  if (new Date(d.starts_at) < new Date(Date.now() - 10 * 60000)) throw bad('The meeting time is in the past.');
  const duration = d.duration_min || 60;
  if (!d.allow_clash) {
    const cl = await clashes(c, rep.id, d.starts_at, duration);
    if (cl.length) throw new HttpError(409, `${rep.name} already has a meeting then (${cl.map((x) => `${x.client_name}, ${fmt(x.starts_at)}`).join('; ')}). Pick another time or book anyway.`);
  }
  const r = await c.query(
    `INSERT INTO meetings (lead_id, customer_id, title, starts_at, duration_min, mode, location, brief, assigned_to, booked_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [lead?.id ?? null, customer?.id ?? null, d.title || '', d.starts_at, duration, d.mode || 'Client visit', d.location || '', d.brief || '', rep.id, user.id]);
  const id = r.rows[0].id;
  const what = `Meeting booked with ${rep.name} for ${fmt(d.starts_at)} (${d.mode || 'Client visit'})`;
  if (lead) {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: config.tz }).format(new Date(d.starts_at));
    const sets = [`status = CASE WHEN status IN ('Converted','Lost') THEN status ELSE 'Meeting booked' END`, 'next_follow_up = $2', 'callback_at = NULL', 'updated_at = now()'];
    const vals = [lead.id, day];
    if (d.handover !== false && lead.owner_id !== rep.id) { vals.push(rep.id); sets.push(`owner_id = $${vals.length}`); }
    await c.query(`UPDATE leads SET ${sets.join(', ')} WHERE id = $1`, vals);
    await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Meeting',$3)`,
      [lead.id, user.id, `${what}${d.handover !== false && lead.owner_id !== rep.id ? `. Lead handed over to ${rep.name}` : ''}`]);
  } else if (customer) {
    await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Meeting',$3)`, [customer.id, user.id, what]);
  }
  return id;
}

/** Who may book: telecallers and managers for anyone; salespeople for themselves. */
function assertCanBook(user, assignedTo) {
  if (can(user, 'calls.make') || can(user, 'meetings.manage')) return;
  if (can(user, 'meetings.view.own') && assignedTo === user.id) return;
  throw forbidden('You can only book meetings for yourself.');
}

/** Lead or customer the user is allowed to book for. */
export async function bookingTarget(user, d) {
  if (d.lead_id) {
    const l = await one('SELECT * FROM leads WHERE id = $1', [d.lead_id]);
    const ok = l && (can(user, 'leads.view.all') || can(user, 'calls.view.all') || can(user, 'meetings.manage')
      || l.owner_id === user.id || (can(user, 'calls.make') && (l.telecaller_id === user.id || (!l.telecaller_id && !l.owner_id))));
    if (!ok) throw notFound('Lead');
    return { lead: l };
  }
  if (d.customer_id) {
    const cu = await one('SELECT * FROM customers WHERE id = $1', [d.customer_id]);
    const ok = cu && (can(user, 'customers.view.all') || can(user, 'meetings.manage') || cu.account_manager_id === user.id || cu.created_by === user.id);
    if (!ok) throw notFound('Customer');
    return { customer: cu };
  }
  throw bad('Choose a lead or a customer for the meeting.');
}

router.get('/people', ah(async (req, res) => {
  res.json({ sales: await salesPeople(), telecallers: seesAll(req.user) || can(req.user, 'calls.view.all') || can(req.user, 'leads.assign') ? await telecallers() : [] });
}));

router.get('/', ah(async (req, res) => {
  const where = [], params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (!seesAll(req.user)) where.push(`(m.assigned_to = ${p(req.user.id)} OR m.booked_by = $${params.length})`);
  if (req.query.assigned_to) where.push(`m.assigned_to = ${p(Number(req.query.assigned_to) || 0)}`);
  if (req.query.booked_by) where.push(`m.booked_by = ${p(Number(req.query.booked_by) || 0)}`);
  if (req.query.lead_id) where.push(`m.lead_id = ${p(Number(req.query.lead_id) || 0)}`);
  if (req.query.customer_id) where.push(`m.customer_id = ${p(Number(req.query.customer_id) || 0)}`);
  let tzRef = null;
  const tzp = () => (tzRef ||= p(config.tz));
  const v = req.query.view;
  if (v === 'today') { const tz = tzp(); where.push(`(m.starts_at AT TIME ZONE ${tz})::date = (now() AT TIME ZONE ${tz})::date AND m.status <> 'Cancelled'`); }
  else if (v === 'upcoming') where.push(`m.status = 'Scheduled' AND m.starts_at + make_interval(mins => m.duration_min) >= now()`);
  else if (v === 'pending') where.push(`m.status = 'Scheduled' AND m.starts_at + make_interval(mins => m.duration_min) < now()`);
  else if (v === 'done') where.push(`m.status IN ('Done','No-show','Cancelled')`);
  if (req.query.from) where.push(`(m.starts_at AT TIME ZONE ${tzp()})::date >= ${p(String(req.query.from).slice(0, 10))}::date`);
  if (req.query.to) where.push(`(m.starts_at AT TIME ZONE ${tzp()})::date <= ${p(String(req.query.to).slice(0, 10))}::date`);
  const order = v === 'done' ? 'm.starts_at DESC' : 'm.starts_at';
  res.json(await many(`${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT 1000`, params));
}));

/** A salesperson's meetings on one day, so a booking can avoid clashes. */
router.get('/availability', ah(async (req, res) => {
  const uid = Number(req.query.user_id) || 0;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date)) ? req.query.date : null;
  if (!uid || !day) throw bad('Choose a salesperson and a date.');
  res.json(await many(
    `SELECT m.id, m.starts_at, m.duration_min, m.mode, COALESCE(c.name, NULLIF(l.company, ''), l.name) AS client_name
     FROM meetings m LEFT JOIN leads l ON l.id = m.lead_id LEFT JOIN customers c ON c.id = m.customer_id
     WHERE m.assigned_to = $1 AND m.status = 'Scheduled' AND (m.starts_at AT TIME ZONE $3)::date = $2::date ORDER BY m.starts_at`, [uid, day, config.tz]));
}));

router.get('/:id', ah(async (req, res) => {
  const m = await loadMeeting(req.user, idParam(req));
  m.can_update = can(req.user, 'meetings.manage') || involved(req.user, m);
  res.json(m);
}));

router.post('/', ah(async (req, res) => {
  const d = clean(req.body, meetingSpec);
  assertCanBook(req.user, d.assigned_to);
  const { lead, customer } = await bookingTarget(req.user, d);
  const id = await tx((c) => bookMeeting(c, req.user, d, lead, customer));
  res.status(201).json(await one(`${SELECT} WHERE m.id = $1`, [id]));
}));

/** Reschedule or edit a scheduled meeting (the salesperson, whoever booked it, or a manager). */
router.put('/:id', ah(async (req, res) => {
  const m = await loadMeeting(req.user, idParam(req));
  if (!involved(req.user, m) && !can(req.user, 'meetings.manage')) throw forbidden();
  if (m.status !== 'Scheduled') throw bad('Only scheduled meetings can be changed.');
  const d = clean(req.body, { ...meetingSpec, starts_at: { ...meetingSpec.starts_at, required: false }, assigned_to: { type: 'id', label: 'Salesperson' } }, { partial: true });
  const start = d.starts_at || new Date(m.starts_at).toISOString();
  const duration = d.duration_min || m.duration_min;
  const assignee = d.assigned_to || m.assigned_to;
  if (assignee !== m.assigned_to) {
    if (!can(req.user, 'calls.make') && !can(req.user, 'meetings.manage')) throw forbidden('Only managers and telecallers can give a meeting to someone else.');
    if (!(await salesPeople()).some((r) => r.id === assignee)) throw bad('Choose a salesperson who takes meetings.');
  }
  const moved = start !== new Date(m.starts_at).toISOString();
  if (moved && new Date(start) < new Date(Date.now() - 10 * 60000)) throw bad('The new time is in the past.');
  await tx(async (c) => {
    if ((moved || assignee !== m.assigned_to || d.duration_min) && !d.allow_clash) {
      const cl = await clashes(c, assignee, start, duration, m.id);
      if (cl.length) throw new HttpError(409, `That time clashes with another meeting (${cl.map((x) => `${x.client_name}, ${fmt(x.starts_at)}`).join('; ')}). Pick another time or book anyway.`);
    }
    const set = { starts_at: start, duration_min: duration, assigned_to: assignee };
    for (const k of ['title', 'mode', 'location', 'brief']) if (d[k] !== undefined && d[k] !== null) set[k] = d[k];
    const keys = Object.keys(set);
    await c.query(`UPDATE meetings SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, reschedules = reschedules + $${keys.length + 1}, updated_at = now() WHERE id = $${keys.length + 2}`,
      [...keys.map((k) => set[k]), moved ? 1 : 0, m.id]);
    if (moved || assignee !== m.assigned_to) {
      const who = assignee !== m.assigned_to ? (await c.query('SELECT name FROM users WHERE id = $1', [assignee])).rows[0].name : null;
      const body = `Meeting ${moved ? `moved to ${fmt(start)}` : ''}${moved && who ? ', ' : ''}${who ? `given to ${who}` : ''}`;
      const [t, eid] = m.lead_id ? ['lead', m.lead_id] : ['customer', m.customer_id];
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ($1,$2,$3,'Meeting',$4)`, [t, eid, req.user.id, body]);
      if (m.lead_id && moved) {
        const day = new Intl.DateTimeFormat('en-CA', { timeZone: config.tz }).format(new Date(start));
        await c.query(`UPDATE leads SET next_follow_up = $1, updated_at = now() WHERE id = $2 AND status = 'Meeting booked'`, [day, m.lead_id]);
      }
    }
  });
  res.json(await one(`${SELECT} WHERE m.id = $1`, [m.id]));
}));

/**
 * Record what happened. Done → lead becomes Qualified (or the status chosen). No-show / Cancelled →
 * the lead goes back to its telecaller's queue to be called again.
 */
router.post('/:id/outcome', ah(async (req, res) => {
  const m = await loadMeeting(req.user, idParam(req));
  const d = clean(req.body, {
    status: { type: 'enum', values: ['Done', 'No-show', 'Cancelled'], required: true },
    outcome: { type: 'text', max: 3000, label: 'Notes' },
    lead_status: { type: 'enum', values: ['Follow-up', 'Qualified', 'Lost'] },
    lost_reason: { type: 'string', max: 300 },
    next_follow_up: { type: 'date', label: 'Next follow-up' },
  });
  const isRep = m.assigned_to === req.user.id;
  if (d.status === 'Cancelled') { if (!involved(req.user, m) && !can(req.user, 'meetings.manage')) throw forbidden(); }
  else if (!isRep && !can(req.user, 'meetings.manage')) throw forbidden('Only the salesperson (or a manager) can record how the meeting went.');
  if (m.status !== 'Scheduled') throw bad(`This meeting is already marked ${m.status.toLowerCase()}.`);
  if (d.status !== 'Cancelled' && new Date(m.starts_at) > new Date(Date.now() + 15 * 60000)) throw bad('This meeting has not happened yet.');
  if (d.status === 'Done' && !d.outcome) throw bad('Write a short note on how the meeting went.');
  if (d.lead_status === 'Lost' && !d.lost_reason) throw bad('Choose why the lead was lost.');
  await tx(async (c) => {
    await c.query(`UPDATE meetings SET status = $1, outcome = $2, completed_at = now(), updated_at = now() WHERE id = $3`, [d.status, d.outcome || '', m.id]);
    const body = `Meeting ${d.status === 'Done' ? 'done' : d.status.toLowerCase()}${d.outcome ? `: ${d.outcome}` : ''}`;
    if (m.lead_id) {
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Meeting',$3)`, [m.lead_id, req.user.id, body]);
      const l = (await c.query('SELECT status, telecaller_id FROM leads WHERE id = $1', [m.lead_id])).rows[0];
      if (l && !['Converted', 'Lost'].includes(l.status)) {
        const open = (await c.query(`SELECT 1 FROM meetings WHERE lead_id = $1 AND status = 'Scheduled' AND id <> $2`, [m.lead_id, m.id])).rows.length > 0;
        if (d.status === 'Done') {
          const st = d.lead_status || 'Qualified';
          await c.query(`UPDATE leads SET status = $1, lost_reason = $2, next_follow_up = COALESCE($3::date, next_follow_up), last_contacted_at = now(), updated_at = now() WHERE id = $4`,
            [st, st === 'Lost' ? d.lost_reason : '', st === 'Lost' ? null : d.next_follow_up, m.lead_id]);
        } else if (!open) {
          // Back to the call desk: the telecaller calls again to rebook.
          await c.query(`UPDATE leads SET status = 'Follow-up', callback_at = CASE WHEN telecaller_id IS NOT NULL THEN now() ELSE callback_at END,
                           next_follow_up = current_date, updated_at = now() WHERE id = $1`, [m.lead_id]);
        }
      }
    } else if (m.customer_id) {
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Meeting',$3)`, [m.customer_id, req.user.id, body]);
    }
  });
  res.json(await one(`${SELECT} WHERE m.id = $1`, [m.id]));
}));

export default router;
