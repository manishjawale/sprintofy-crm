// Call desk for telecallers: a calling queue of leads, one-tap call logging with outcomes,
// call-backs, meeting booking for sales, lead import and distribution, and the telecalling report.
import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { ah, clean, idParam, bad, forbidden, notFound } from '../util.js';
import { config, today } from '../config.js';
import { leadSpec, checkService } from './leads.js';
import { meetingSpec, bookMeeting, telecallers } from './meetings.js';

const router = express.Router();
router.use(requirePerm('calls.make', 'calls.view.all'));

export const OUTCOMES = ['Meeting booked', 'Interested', 'Call back', 'No answer', 'Busy', 'Switched off', 'Not interested', 'Wrong number'];
const CONNECTED = ['Meeting booked', 'Interested', 'Call back', 'Not interested'];
const OPEN = `l.status NOT IN ('Converted','Lost')`;

const LEAD = `
  SELECT l.id, l.name, l.company, l.phone, l.email, l.city, l.source, l.service, l.requirement, l.budget, l.status, l.lost_reason,
    l.owner_id, o.name AS owner_name, l.telecaller_id, t.name AS telecaller_name, l.call_attempts, l.last_call_at, l.last_call_outcome,
    l.callback_at, l.next_follow_up, l.created_at,
    (SELECT m.starts_at FROM meetings m WHERE m.lead_id = l.id AND m.status = 'Scheduled' ORDER BY m.starts_at LIMIT 1) AS next_meeting_at
  FROM leads l LEFT JOIN users o ON o.id = l.owner_id LEFT JOIN users t ON t.id = l.telecaller_id`;

const all = (u) => can(u, 'calls.view.all');
const isPool = (l) => !l.telecaller_id && !l.owner_id && !['Converted', 'Lost'].includes(l.status);

/** A telecaller works leads given to them and the unassigned pool; managers see everything. */
async function loadCallLead(user, id) {
  const l = await one('SELECT * FROM leads WHERE id = $1', [id]);
  if (!l) throw notFound('Lead');
  if (all(user) || can(user, 'leads.view.all') || l.telecaller_id === user.id || l.owner_id === user.id || (can(user, 'calls.make') && isPool(l))) return l;
  throw notFound('Lead');
}

const localDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: config.tz }).format(new Date(iso));

/** Telecaller whose queue/report is being looked at: self, or anyone for managers. */
function whose(req) {
  if (!all(req.user)) return req.user.id;
  const t = req.query.telecaller_id;
  return t && t !== 'all' ? Number(t) || 0 : null;
}

const pick = (spec, drop) => Object.fromEntries(Object.entries(spec).filter(([k]) => !drop.includes(k)));
const importSpec = pick(leadSpec, ['status', 'owner_id', 'next_follow_up', 'lost_reason']);
const addSpec = pick(leadSpec, ['status', 'owner_id', 'lost_reason']);

router.get('/queue', ah(async (req, res) => {
  const tid = whose(req);
  const params = [], p = (v) => { params.push(v); return `$${params.length}`; };
  const tab = req.query.tab || 'due';
  const mine = tab === 'pool' ? '' : tid ? `l.telecaller_id = ${p(tid)}` : 'l.telecaller_id IS NOT NULL';
  const due = `(l.callback_at <= now() OR (l.callback_at IS NULL AND l.call_attempts > 0 AND l.next_follow_up <= current_date AND l.status <> 'Meeting booked'))`;
  let where, order;
  if (tab === 'pool') { where = `l.telecaller_id IS NULL AND l.owner_id IS NULL AND ${OPEN}`; order = 'l.created_at DESC'; }
  else if (tab === 'new') { where = `${mine} AND ${OPEN} AND l.call_attempts = 0`; order = 'l.created_at DESC'; }
  else if (tab === 'later') { where = `${mine} AND ${OPEN} AND l.callback_at > now()`; order = 'l.callback_at'; }
  else if (tab === 'booked') { where = `${mine} AND l.status = 'Meeting booked'`; order = 'next_meeting_at NULLS LAST'; }
  else if (tab === 'all') { where = mine; order = `(${OPEN}) DESC, l.updated_at DESC`; }
  else { where = `${mine} AND ${OPEN} AND ${due}`; order = 'l.callback_at NULLS LAST, l.next_follow_up'; }
  if (req.query.q) {
    const q = p(`%${String(req.query.q).slice(0, 100)}%`);
    where += ` AND (l.name ILIKE ${q} OR l.company ILIKE ${q} OR l.phone ILIKE ${q})`;
  }
  const rows = await many(`${LEAD} WHERE ${where} ORDER BY ${order} LIMIT 500`, params);

  const cp = tid ? [tid] : [];
  const who = tid ? 'l.telecaller_id = $1' : 'l.telecaller_id IS NOT NULL';
  const counts = await one(`SELECT
      count(*) FILTER (WHERE ${who} AND ${OPEN} AND ${due})::int AS due,
      count(*) FILTER (WHERE ${who} AND ${OPEN} AND l.call_attempts = 0)::int AS new,
      count(*) FILTER (WHERE ${who} AND ${OPEN} AND l.callback_at > now())::int AS later,
      count(*) FILTER (WHERE ${who} AND l.status = 'Meeting booked')::int AS booked,
      count(*) FILTER (WHERE l.telecaller_id IS NULL AND l.owner_id IS NULL AND ${OPEN})::int AS pool
    FROM leads l`, cp);
  const tp = [config.tz, ...(tid ? [tid] : [])];
  const byUser = tid ? 'AND c.user_id = $2' : '';
  const todayStats = await one(`SELECT count(*)::int AS calls, count(*) FILTER (WHERE c.connected)::int AS connected,
      count(*) FILTER (WHERE c.outcome = 'Meeting booked')::int AS meetings, COALESCE(sum(c.duration_sec), 0)::int AS talk_sec
    FROM calls c WHERE (c.created_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date ${byUser}`, tp);
  res.json({ rows, counts, today: todayStats });
}));

/** Take leads from the unassigned pool (oldest first unless lead ids are given). */
router.post('/claim', requirePerm('calls.make'), ah(async (req, res) => {
  const d = clean(req.body || {}, { count: { type: 'int', min: 1, maxN: 50 }, lead_ids: { type: 'intArray', maxItems: 50 } });
  const r = await tx(async (c) => {
    const q = d.lead_ids?.length
      ? await c.query(`UPDATE leads l SET telecaller_id = $1, updated_at = now() WHERE l.id = ANY($2::int[]) AND l.telecaller_id IS NULL AND l.owner_id IS NULL AND ${OPEN} RETURNING id`, [req.user.id, d.lead_ids])
      : await c.query(`UPDATE leads SET telecaller_id = $1, updated_at = now() WHERE id IN (
           SELECT l.id FROM leads l WHERE l.telecaller_id IS NULL AND l.owner_id IS NULL AND ${OPEN} ORDER BY l.created_at LIMIT $2 FOR UPDATE SKIP LOCKED) RETURNING id`, [req.user.id, d.count || 10]);
    for (const row of q.rows) await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`, [row.id, req.user.id, `Taken for calling by ${req.user.name}`]);
    return q.rows.length;
  });
  res.json({ claimed: r });
}));

/** Managers: share leads (the pool, or chosen leads) between telecallers, round-robin. */
router.post('/distribute', requirePerm('leads.assign'), ah(async (req, res) => {
  const d = clean(req.body, { telecaller_ids: { type: 'intArray', required: true, label: 'Telecallers' }, lead_ids: { type: 'intArray', maxItems: 2000 }, limit: { type: 'int', min: 1, maxN: 2000 } });
  const valid = new Set((await telecallers()).map((t) => t.id));
  const ids = (d.telecaller_ids || []).filter((x) => valid.has(x));
  if (!ids.length) throw bad('Choose at least one telecaller.');
  const n = await tx(async (c) => {
    const leads = d.lead_ids?.length
      ? (await c.query(`SELECT l.id FROM leads l WHERE l.id = ANY($1::int[]) AND ${OPEN} ORDER BY l.created_at`, [d.lead_ids])).rows
      : (await c.query(`SELECT l.id FROM leads l WHERE l.telecaller_id IS NULL AND l.owner_id IS NULL AND ${OPEN} ORDER BY l.created_at LIMIT $1`, [d.limit || 2000])).rows;
    const names = new Map((await c.query('SELECT id, name FROM users WHERE id = ANY($1::int[])', [ids])).rows.map((u) => [u.id, u.name]));
    let i = 0;
    for (const l of leads) {
      const t = ids[i++ % ids.length];
      await c.query('UPDATE leads SET telecaller_id = $1, updated_at = now() WHERE id = $2', [t, l.id]);
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`, [l.id, req.user.id, `Given to ${names.get(t)} for calling`]);
    }
    return leads.length;
  });
  res.json({ assigned: n });
}));

const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);

/** Import a calling list (rows parsed from CSV in the browser). Skips numbers already in the CRM. */
router.post('/import', requirePerm('leads.create'), ah(async (req, res) => {
  if (!Array.isArray(req.body?.rows) || !req.body.rows.length) throw bad('The list is empty.');
  if (req.body.rows.length > 5000) throw bad('Import at most 5,000 rows at a time.');
  const d = clean(req.body, { source: { type: 'string', max: 80 }, service: { type: 'string', max: 80 }, telecaller_ids: { type: 'intArray' } });
  let tids = d.telecaller_ids || [];
  if (tids.length) {
    if (!can(req.user, 'leads.assign')) throw forbidden('Only managers can give leads to telecallers.');
    const valid = new Set((await telecallers()).map((t) => t.id));
    tids = tids.filter((x) => valid.has(x));
  } else if (can(req.user, 'calls.make') && !can(req.user, 'leads.assign')) tids = [req.user.id];
  if (d.service) await checkService(d);
  const existing = new Set((await many(`SELECT phone FROM leads WHERE phone <> '' UNION SELECT phone FROM customers WHERE phone <> ''`)).map((r) => digits(r.phone)).filter(Boolean));
  const out = { created: 0, duplicates: 0, invalid: 0 };
  await tx(async (c) => {
    let i = 0;
    for (const raw of req.body.rows) {
      let row;
      try { row = clean({ ...raw, budget: raw.budget ? Number(String(raw.budget).replace(/[^\d.]/g, '')) || 0 : undefined }, importSpec); }
      catch { out.invalid++; continue; }
      const ph = digits(row.phone);
      if (ph.length < 10) { out.invalid++; continue; }
      if (existing.has(ph)) { out.duplicates++; continue; }
      existing.add(ph);
      const t = tids.length ? tids[i++ % tids.length] : null;
      const r = await c.query(
        `INSERT INTO leads (name, company, phone, email, city, source, service, requirement, budget, telecaller_id, next_follow_up, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,current_date,$11) RETURNING id`,
        [row.name, row.company || '', row.phone, row.email || '', row.city || '', row.source || d.source || 'Imported list', row.service || d.service || '', row.requirement || '', row.budget || 0, t, req.user.id]);
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`, [r.rows[0].id, req.user.id, 'Imported from a calling list']);
      out.created++;
    }
  });
  res.status(201).json(out);
}));

/** Telecaller adds a lead (e.g. an inbound call). It goes into their own queue. */
router.post('/leads', requirePerm('calls.make'), ah(async (req, res) => {
  const d = clean(req.body, addSpec);
  await checkService(d);
  if (d.phone && digits(d.phone).length >= 10) {
    const dup = await one(`SELECT id, name FROM leads WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = $1 LIMIT 1`, [digits(d.phone)]);
    if (dup && !req.body.allow_duplicate) throw bad(`This number is already in the CRM (${dup.name}).`);
  }
  const id = await tx(async (c) => {
    const r = await c.query(
      `INSERT INTO leads (name, company, phone, email, city, source, service, requirement, budget, telecaller_id, next_follow_up, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$10) RETURNING id`,
      [d.name, d.company || '', d.phone || '', d.email || '', d.city || '', d.source || 'Inbound call', d.service || '', d.requirement || '', d.budget || 0, req.user.id, d.next_follow_up ?? today()]);
    await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`, [r.rows[0].id, req.user.id, `Lead added by ${req.user.name}`]);
    return r.rows[0].id;
  });
  res.status(201).json(await one(`${LEAD} WHERE l.id = $1`, [id]));
}));

router.get('/leads/:id', ah(async (req, res) => {
  const l = await loadCallLead(req.user, idParam(req));
  const lead = await one(`${LEAD} WHERE l.id = $1`, [l.id]);
  lead.calls = await many(`SELECT c.id, c.outcome, c.connected, c.notes, c.duration_sec, c.callback_at, c.created_at, u.name AS user_name
                           FROM calls c LEFT JOIN users u ON u.id = c.user_id WHERE c.lead_id = $1 ORDER BY c.created_at DESC, c.id DESC`, [l.id]);
  lead.meetings = await many(`SELECT m.id, m.starts_at, m.duration_min, m.mode, m.location, m.status, m.outcome, u.name AS assigned_name
                              FROM meetings m JOIN users u ON u.id = m.assigned_to WHERE m.lead_id = $1 ORDER BY m.starts_at DESC`, [l.id]);
  lead.activity = await many(`SELECT a.id, a.kind, a.body, a.created_at, u.name AS user_name FROM activities a LEFT JOIN users u ON u.id = a.user_id
                              WHERE a.entity_type = 'lead' AND a.entity_id = $1 ORDER BY a.created_at DESC, a.id DESC LIMIT 50`, [l.id]);
  lead.is_pool = isPool(l);
  res.json(lead);
}));

/** Telecallers can correct contact details and the requirement while on the call. */
router.put('/leads/:id', ah(async (req, res) => {
  const l = await loadCallLead(req.user, idParam(req));
  if (!all(req.user) && l.telecaller_id !== req.user.id && !can(req.user, 'leads.edit.all')) throw forbidden('Take this lead first.');
  const d = clean(req.body, { name: leadSpec.name, company: leadSpec.company, phone: leadSpec.phone, email: leadSpec.email, city: leadSpec.city,
    service: leadSpec.service, requirement: leadSpec.requirement, budget: leadSpec.budget }, { partial: true });
  await checkService(d, l.service);
  const keys = Object.keys(d).filter((k) => d[k] !== undefined);
  if (keys.length) await one(`UPDATE leads SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1} RETURNING id`, [...keys.map((k) => d[k] ?? ''), l.id]);
  res.json(await one(`${LEAD} WHERE l.id = $1`, [l.id]));
}));

/** Managers: give a lead to a telecaller (or take it back to the pool). */
router.put('/leads/:id/telecaller', requirePerm('leads.assign'), ah(async (req, res) => {
  const l = await loadCallLead(req.user, idParam(req));
  const d = clean(req.body, { telecaller_id: { type: 'id' } });
  let name = 'the pool';
  if (d.telecaller_id) {
    const t = (await telecallers()).find((x) => x.id === d.telecaller_id);
    if (!t) throw bad('Choose a telecaller.');
    name = t.name;
  }
  await tx(async (c) => {
    await c.query('UPDATE leads SET telecaller_id = $1, updated_at = now() WHERE id = $2', [d.telecaller_id ?? null, l.id]);
    await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`, [l.id, req.user.id, d.telecaller_id ? `Given to ${name} for calling` : 'Returned to the calling pool']);
  });
  res.json(await one(`${LEAD} WHERE l.id = $1`, [l.id]));
}));

/**
 * Log a call. Depending on the outcome this also schedules the call-back, books the meeting
 * (handing the lead to the salesperson), or closes the lead.
 */
router.post('/', requirePerm('calls.make'), ah(async (req, res) => {
  const d = clean(req.body, {
    lead_id: { type: 'id', required: true, label: 'Lead' },
    outcome: { type: 'enum', values: OUTCOMES, required: true, label: 'Outcome' },
    notes: { type: 'text', max: 3000 },
    duration_sec: { type: 'int', min: 0, maxN: 6 * 3600 },
    callback_at: { type: 'datetime', label: 'Call back time' },
    close: { type: 'bool' },
    lost_reason: { type: 'string', max: 300 },
  });
  const l = await loadCallLead(req.user, d.lead_id);
  if (['Converted', 'Lost'].includes(l.status)) throw bad(`This lead is already ${l.status.toLowerCase()}.`);
  if (l.owner_id && l.owner_id !== req.user.id && l.telecaller_id !== req.user.id && !all(req.user)) throw forbidden('This lead belongs to someone else.');
  const meeting = d.outcome === 'Meeting booked' ? clean(req.body.meeting || {}, meetingSpec) : null;
  if (d.outcome === 'Call back' && !d.callback_at) throw bad('Choose when to call back.');
  if (d.callback_at && new Date(d.callback_at) < new Date(Date.now() - 5 * 60000)) throw bad('The call-back time is in the past.');
  const closing = ['Not interested', 'Wrong number'].includes(d.outcome) && d.close;
  if (closing && d.outcome === 'Not interested' && !d.lost_reason) throw bad('Choose why the lead is not interested.');
  const connected = CONNECTED.includes(d.outcome);
  // Unanswered calls come back automatically in 3 hours unless a time is chosen.
  let callback = d.callback_at;
  if (!callback && ['No answer', 'Busy', 'Switched off'].includes(d.outcome)) callback = new Date(Date.now() + 3 * 3600000).toISOString();
  if (!callback && d.outcome === 'Interested') callback = new Date(Date.now() + 24 * 3600000).toISOString();

  const result = await tx(async (c) => {
    let meetingId = null;
    if (meeting) meetingId = await bookMeeting(c, req.user, { ...meeting, lead_id: l.id }, l, null);
    await c.query(
      `INSERT INTO calls (lead_id, user_id, outcome, connected, notes, duration_sec, callback_at, meeting_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [l.id, req.user.id, d.outcome, connected, d.notes || '', d.duration_sec || 0, meeting ? null : callback ?? null, meetingId]);
    const sets = ['call_attempts = call_attempts + 1', 'last_call_at = now()', 'last_call_outcome = $2', 'updated_at = now()'];
    const vals = [l.id, d.outcome];
    // A telecaller who calls a pool lead takes it.
    if (!l.telecaller_id && !l.owner_id && can(req.user, 'calls.make')) { vals.push(req.user.id); sets.push(`telecaller_id = $${vals.length}`); }
    if (connected) sets.push('last_contacted_at = now()');
    if (!meeting) {
      if (closing) {
        vals.push(d.outcome === 'Wrong number' ? (d.lost_reason || 'Wrong number') : d.lost_reason);
        sets.push(`status = 'Lost'`, `lost_reason = $${vals.length}`, 'callback_at = NULL');
      } else {
        vals.push(callback ?? null); sets.push(`callback_at = $${vals.length}`);
        if (callback) { vals.push(localDay(callback)); sets.push(`next_follow_up = $${vals.length}`); }
        if (connected && l.status === 'New') sets.push(`status = 'Contacted'`);
        else if (['Call back', 'Interested'].includes(d.outcome) && ['New', 'Contacted'].includes(l.status)) sets.push(`status = 'Follow-up'`);
        else if (!connected && l.status === 'New') sets.push(`status = 'Contacted'`);
      }
    }
    await c.query(`UPDATE leads SET ${sets.join(', ')} WHERE id = $1`, vals);
    if (!meeting) {
      const when = callback ? ` Call back ${new Intl.DateTimeFormat('en-IN', { timeZone: config.tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(callback))}.` : '';
      const body = `${d.outcome}${d.duration_sec ? ` (${Math.round(d.duration_sec / 60) || '<1'} min)` : ''}.${d.notes ? ` ${d.notes}` : ''}${closing ? ` Lead closed: ${d.lost_reason || d.outcome}.` : when}`;
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Call',$3)`, [l.id, req.user.id, body]);
    } else if (d.notes) {
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Call',$3)`, [l.id, req.user.id, d.notes]);
    }
    return meetingId;
  });
  res.status(201).json({ lead: await one(`${LEAD} WHERE l.id = $1`, [l.id]), meeting_id: result });
}));

/** Call log. */
router.get('/', ah(async (req, res) => {
  const params = [], where = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (!all(req.user)) where.push(`c.user_id = ${p(req.user.id)}`);
  else if (req.query.user_id) where.push(`c.user_id = ${p(Number(req.query.user_id) || 0)}`);
  let tz = null;
  if (req.query.from || req.query.to) tz = p(config.tz);
  if (req.query.from) where.push(`(c.created_at AT TIME ZONE ${tz})::date >= ${p(String(req.query.from).slice(0, 10))}::date`);
  if (req.query.to) where.push(`(c.created_at AT TIME ZONE ${tz})::date <= ${p(String(req.query.to).slice(0, 10))}::date`);
  if (OUTCOMES.includes(req.query.outcome)) where.push(`c.outcome = ${p(req.query.outcome)}`);
  res.json(await many(
    `SELECT c.*, u.name AS user_name, l.name AS lead_name, l.company, l.phone FROM calls c JOIN leads l ON l.id = c.lead_id LEFT JOIN users u ON u.id = c.user_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.created_at DESC LIMIT 1000`, params));
}));

/** Telecalling report: per telecaller for a date range (defaults to this month). */
router.get('/report', requirePerm('calls.view.all'), ah(async (req, res) => {
  const t = today();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from)) ? req.query.from : `${t.slice(0, 8)}01`;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to)) ? req.query.to : t;
  const P = [config.tz, from, to];
  const inRange = (col) => `(${col} AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date`;
  const people = await telecallers();
  const ids = people.map((x) => x.id);
  const callStats = await many(`SELECT c.user_id, count(*)::int AS calls, count(*) FILTER (WHERE c.connected)::int AS connected,
      count(DISTINCT c.lead_id)::int AS leads_called, COALESCE(sum(c.duration_sec), 0)::int AS talk_sec,
      count(*) FILTER (WHERE c.outcome = 'Not interested')::int AS not_interested
    FROM calls c WHERE ${inRange('c.created_at')} GROUP BY c.user_id`, P);
  const meet = await many(`SELECT m.booked_by AS user_id, count(*)::int AS booked,
      count(*) FILTER (WHERE m.status = 'Done')::int AS done, count(*) FILTER (WHERE m.status = 'No-show')::int AS no_show,
      count(*) FILTER (WHERE m.status = 'Cancelled')::int AS cancelled
    FROM meetings m WHERE ${inRange('m.created_at')} AND m.lead_id IS NOT NULL GROUP BY m.booked_by`, P);
  const conv = await many(`SELECT m.booked_by AS user_id, count(DISTINCT l.id)::int AS converted
    FROM meetings m JOIN leads l ON l.id = m.lead_id
    WHERE ${inRange('m.created_at')} AND (l.status = 'Converted' OR l.deal_id IS NOT NULL OR l.customer_id IS NOT NULL) GROUP BY m.booked_by`, P);
  const queue = await many(`SELECT l.telecaller_id AS user_id, count(*) FILTER (WHERE ${OPEN})::int AS open_leads,
      count(*) FILTER (WHERE ${OPEN} AND l.call_attempts = 0)::int AS never_called,
      count(*) FILTER (WHERE ${OPEN} AND l.callback_at <= now())::int AS overdue
    FROM leads l WHERE l.telecaller_id IS NOT NULL GROUP BY l.telecaller_id`);
  const by = (rows) => new Map(rows.map((r) => [r.user_id, r]));
  const [cs, ms, cv, qs] = [by(callStats), by(meet), by(conv), by(queue)];
  const extra = [...new Set([...cs.keys(), ...ms.keys()])].filter((id) => id && !ids.includes(id));
  if (extra.length) people.push(...(await many('SELECT id, name FROM users WHERE id = ANY($1::int[])', [extra])));
  const rows = people.map((u) => {
    const c = cs.get(u.id) || {}, m = ms.get(u.id) || {}, v = cv.get(u.id) || {}, q = qs.get(u.id) || {};
    return { user_id: u.id, name: u.name, calls: c.calls || 0, connected: c.connected || 0, leads_called: c.leads_called || 0, talk_sec: c.talk_sec || 0,
      not_interested: c.not_interested || 0, booked: m.booked || 0, done: m.done || 0, no_show: m.no_show || 0, cancelled: m.cancelled || 0,
      converted: v.converted || 0, open_leads: q.open_leads || 0, never_called: q.never_called || 0, overdue: q.overdue || 0 };
  }).sort((a, b) => b.booked - a.booked || b.calls - a.calls);
  const daily = await many(`SELECT to_char((c.created_at AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS day, count(*)::int AS calls,
      count(*) FILTER (WHERE c.connected)::int AS connected, count(*) FILTER (WHERE c.outcome = 'Meeting booked')::int AS meetings
    FROM calls c WHERE ${inRange('c.created_at')} GROUP BY 1 ORDER BY 1`, P);
  const outcomes = await many(`SELECT c.outcome, count(*)::int AS n FROM calls c WHERE ${inRange('c.created_at')} GROUP BY 1 ORDER BY 2 DESC`, P);
  const pool = await one(`SELECT count(*)::int AS n FROM leads l WHERE l.telecaller_id IS NULL AND l.owner_id IS NULL AND ${OPEN}`);
  res.json({ from, to, rows, daily, outcomes, pool: pool.n });
}));

export default router;
