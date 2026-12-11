// Quotations: priced proposals for a customer or a lead. Draft → Sent → Accepted / Rejected,
// then an accepted quote becomes a draft invoice (and, optionally, the customer's packages).
import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { loadCustomer, loadLead } from '../access.js';
import { ah, clean, idParam, bad, forbidden, notFound, money } from '../util.js';
import { today } from '../config.js';
import { getCompany } from './settings.js';
import { recalc as recalcInvoice } from './invoices.js';

const router = express.Router();
router.use(requirePerm('quotes.view.own', 'quotes.view.all', 'quotes.manage.own', 'quotes.manage.all'));

export const QUOTE_STATUSES = ['Draft', 'Sent', 'Accepted', 'Rejected'];

const itemSpec = {
  description: { type: 'string', required: true, max: 300, label: 'Item' },
  details: { type: 'text', max: 1000 },
  quantity: { type: 'number', min: 0.01, label: 'Quantity' },
  rate: { type: 'number', min: 0, required: true, label: 'Rate' },
  kind: { type: 'enum', values: ['one_time', 'monthly'] },
  package_id: { type: 'id' },
};
const spec = {
  title: { type: 'string', max: 200 },
  customer_id: { type: 'id', label: 'Customer' },
  lead_id: { type: 'id', label: 'Lead' },
  deal_id: { type: 'id', label: 'Deal' },
  issue_date: { type: 'date', label: 'Quote date' },
  valid_until: { type: 'date', label: 'Valid until' },
  tax_rate: { type: 'number', min: 0, maxN: 100, label: 'GST %' },
  discount_pct: { type: 'number', min: 0, maxN: 100, label: 'Discount %' },
  intro: { type: 'text', max: 3000 },
  terms: { type: 'text', max: 3000 },
  notes: { type: 'text', max: 3000 },
  owner_id: { type: 'id', label: 'Owner' },
};

const LIST = `
  SELECT q.id, q.number, q.title, q.customer_id, q.lead_id, q.deal_id, q.client_name, q.issue_date, q.valid_until, q.status,
    q.tax_rate, q.discount_pct, q.subtotal, q.discount_amount, q.tax_amount, q.total, q.one_time_total, q.monthly_total,
    q.owner_id, u.name AS owner_name, q.sent_at, q.responded_at, q.responded_by, q.invoice_id, i.number AS invoice_number,
    q.created_at, q.updated_at,
    (q.status = 'Sent' AND q.valid_until < current_date) AS is_expired
  FROM quotations q
  LEFT JOIN users u ON u.id = q.owner_id
  LEFT JOIN invoices i ON i.id = q.invoice_id
  LEFT JOIN customers c ON c.id = q.customer_id
  LEFT JOIN leads l ON l.id = q.lead_id`;

const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** SQL limiting quotes to the user's own: theirs, or for a customer they manage, or for a lead they own. */
function scope(user, params) {
  if (can(user, 'quotes.view.all') || can(user, 'quotes.manage.all')) return '';
  params.push(user.id);
  const n = `$${params.length}`;
  return `(q.owner_id = ${n} OR c.account_manager_id = ${n} OR c.created_by = ${n} OR l.owner_id = ${n})`;
}

const isMine = (user, q) => q.owner_id === user.id || q.am_id === user.id || q.cust_created_by === user.id || q.lead_owner === user.id;

async function loadQuote(user, id) {
  const q = await one(
    `SELECT q.*, c.account_manager_id AS am_id, c.created_by AS cust_created_by, l.owner_id AS lead_owner
     FROM quotations q LEFT JOIN customers c ON c.id = q.customer_id LEFT JOIN leads l ON l.id = q.lead_id WHERE q.id = $1`, [id]);
  if (!q) throw notFound('Quotation');
  const all = can(user, 'quotes.view.all') || can(user, 'quotes.manage.all');
  if (!all && !isMine(user, q)) throw notFound('Quotation');
  return q;
}

function assertManage(user, q) {
  if (can(user, 'quotes.manage.all')) return;
  if (can(user, 'quotes.manage.own') && (!q || isMine(user, q))) return;
  throw forbidden(q ? 'You can only change your own quotations.' : 'You cannot create quotations.');
}

async function nextNumber(c, prefix, issueDate) {
  await c.query('LOCK TABLE quotations IN SHARE ROW EXCLUSIVE MODE');
  const stem = `${prefix}-${issueDate.slice(0, 4)}-`;
  const r = await c.query(
    `SELECT COALESCE(MAX(substring(number from '([0-9]+)$')::int), 0) + 1 AS n FROM quotations WHERE number LIKE $1`, [`${stem}%`]);
  return `${stem}${String(r.rows[0].n).padStart(4, '0')}`;
}

/** Totals: discount % applies to every line (one-time and monthly), GST on the discounted amount. */
async function recalc(c, id) {
  await c.query(
    `UPDATE quotations q SET
       subtotal = s.sub,
       discount_amount = round(s.sub * q.discount_pct / 100, 2),
       one_time_total = s.one - round(s.one * q.discount_pct / 100, 2),
       monthly_total = s.mon - round(s.mon * q.discount_pct / 100, 2),
       tax_amount = round((s.sub - round(s.sub * q.discount_pct / 100, 2)) * q.tax_rate / 100, 2),
       total = (s.sub - round(s.sub * q.discount_pct / 100, 2)) + round((s.sub - round(s.sub * q.discount_pct / 100, 2)) * q.tax_rate / 100, 2),
       updated_at = now()
     FROM (SELECT COALESCE(SUM(amount), 0) AS sub,
                  COALESCE(SUM(amount) FILTER (WHERE kind = 'one_time'), 0) AS one,
                  COALESCE(SUM(amount) FILTER (WHERE kind = 'monthly'), 0) AS mon
           FROM quotation_items WHERE quotation_id = $1) s
     WHERE q.id = $1`, [id]);
}

function readItems(body) {
  if (!Array.isArray(body.items) || !body.items.length) throw bad('Add at least one item.');
  if (body.items.length > 100) throw bad('Too many items.');
  return body.items.map((x) => clean(x, itemSpec));
}

async function insertItems(c, qid, items) {
  let sort = 0;
  for (const it of items) {
    if (it.package_id && !(await c.query('SELECT 1 FROM packages WHERE id = $1', [it.package_id])).rows.length) throw bad('An item refers to a package that does not exist.');
    const qty = it.quantity || 1, rate = money(it.rate);
    await c.query(
      `INSERT INTO quotation_items (quotation_id, package_id, kind, description, details, quantity, rate, amount, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [qid, it.package_id ?? null, it.kind || 'one_time', it.description, it.details || '', qty, rate, money(qty * rate), sort++]);
  }
}

/** Who the quote is for: a customer, else a lead. Copies their details for printing. */
async function recipient(user, d) {
  if (d.customer_id) {
    const cu = await loadCustomer(user, d.customer_id);
    return { customer_id: cu.id, lead_id: d.lead_id ?? cu.lead_id ?? null, client_name: cu.name, contact_name: cu.contact_name, email: cu.email, phone: cu.phone,
      address: [cu.address, [cu.city, cu.state].filter(Boolean).join(', ')].filter(Boolean).join('\n'), gstin: cu.gstin || '' };
  }
  if (d.lead_id) {
    const l = await loadLead(user, d.lead_id);
    return { customer_id: l.customer_id || null, lead_id: l.id, client_name: l.company || l.name, contact_name: l.company ? l.name : '', email: l.email, phone: l.phone,
      address: l.city || '', gstin: '' };
  }
  throw bad('Choose a customer or a lead for this quotation.');
}

async function checkDeal(user, dealId) {
  if (!dealId) return;
  const deal = await one('SELECT owner_id FROM deals WHERE id = $1', [dealId]);
  if (!deal || (!can(user, 'deals.view.all') && deal.owner_id !== user.id)) throw bad('Deal not found.');
}

async function resolveOwner(user, id) {
  if (!id || id === user.id) return user.id;
  if (!can(user, 'quotes.manage.all')) throw forbidden('Only managers can give a quotation to someone else.');
  const u = await one(`SELECT id FROM users WHERE id = $1 AND is_active AND role <> 'customer'`, [id]);
  if (!u) throw bad('Owner not found.');
  return id;
}

async function full(id) {
  const q = await one(`${LIST} WHERE q.id = $1`, [id]);
  const extra = await one('SELECT contact_name, email, phone, address, gstin, intro, terms, notes, response_note FROM quotations WHERE id = $1', [id]);
  Object.assign(q, extra);
  q.items = await many('SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY sort, id', [id]);
  q.company = await getCompany();
  return q;
}

const log = (c, q, userId, body) => {
  const [type, eid] = q.customer_id ? ['customer', q.customer_id] : ['lead', q.lead_id];
  return c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ($1,$2,$3,'Note',$4)`, [type, eid, userId, body]);
};

router.get('/', ah(async (req, res) => {
  const params = [], where = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const sc = scope(req.user, params);
  if (sc) where.push(sc);
  const s = req.query.status;
  if (s === 'expired') where.push(`q.status = 'Sent' AND q.valid_until < current_date`);
  else if (s === 'open') where.push(`q.status = 'Sent' AND q.valid_until >= current_date`);
  else if (s === 'to_invoice') where.push(`q.status = 'Accepted' AND q.invoice_id IS NULL`);
  else if (QUOTE_STATUSES.includes(s)) where.push(`q.status = ${p(s)}`);
  if (req.query.customer_id) where.push(`q.customer_id = ${p(Number(req.query.customer_id) || 0)}`);
  if (req.query.lead_id) where.push(`q.lead_id = ${p(Number(req.query.lead_id) || 0)}`);
  if (req.query.deal_id) where.push(`q.deal_id = ${p(Number(req.query.deal_id) || 0)}`);
  if (req.query.owner_id) where.push(`q.owner_id = ${p(Number(req.query.owner_id) || 0)}`);
  if (req.query.q) { const q = p(`%${String(req.query.q).slice(0, 100)}%`); where.push(`(q.number ILIKE ${q} OR q.client_name ILIKE ${q} OR q.title ILIKE ${q})`); }
  res.json(await many(`${LIST} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY q.issue_date DESC, q.id DESC LIMIT 2000`, params));
}));

router.get('/:id', ah(async (req, res) => {
  const q = await loadQuote(req.user, idParam(req));
  const out = await full(q.id);
  out.can_manage = can(req.user, 'quotes.manage.all') || (can(req.user, 'quotes.manage.own') && isMine(req.user, q));
  res.json(out);
}));

router.post('/', ah(async (req, res) => {
  assertManage(req.user, null);
  const d = clean(req.body, spec);
  const items = readItems(req.body);
  const who = await recipient(req.user, d);
  await checkDeal(req.user, d.deal_id);
  const owner = await resolveOwner(req.user, d.owner_id);
  const company = await getCompany();
  const issue = d.issue_date || today();
  const valid = d.valid_until || addDays(issue, Number(company.quote_valid_days) || 15);
  if (valid < issue) throw bad('"Valid until" cannot be before the quote date.');
  const id = await tx(async (c) => {
    const number = await nextNumber(c, company.quote_prefix || 'QT', issue);
    const r = await c.query(
      `INSERT INTO quotations (number, title, customer_id, lead_id, deal_id, client_name, contact_name, email, phone, address, gstin,
         issue_date, valid_until, tax_rate, discount_pct, intro, terms, notes, owner_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
      [number, d.title || '', who.customer_id, who.lead_id, d.deal_id ?? null, who.client_name, who.contact_name || '', who.email || '', who.phone || '',
        who.address || '', who.gstin, issue, valid, d.tax_rate ?? (Number(company.default_tax_rate) || 0), d.discount_pct || 0,
        d.intro || '', d.terms ?? company.quote_terms ?? '', d.notes || '', owner, req.user.id]);
    const qid = r.rows[0].id;
    await insertItems(c, qid, items);
    await recalc(c, qid);
    await log(c, who, req.user.id, `Quotation ${number} drafted`);
    return qid;
  });
  res.status(201).json(await full(id));
}));

router.put('/:id', ah(async (req, res) => {
  const cur = await loadQuote(req.user, idParam(req));
  assertManage(req.user, cur);
  const d = clean(req.body, spec, { partial: true });
  if (cur.status !== 'Draft') {
    const allowed = ['valid_until', 'notes'];
    const bad_ = Object.keys(d).filter((k) => d[k] !== undefined && !allowed.includes(k));
    if (bad_.length || req.body.items) throw bad('Only "valid until" and internal notes can change after a quotation is sent. Move it back to draft to edit it.');
  }
  const set = {};
  for (const k of ['title', 'deal_id', 'issue_date', 'valid_until', 'tax_rate', 'discount_pct', 'intro', 'terms', 'notes']) if (d[k] !== undefined) set[k] = d[k];
  if (d.issue_date === null) delete set.issue_date;
  if (d.valid_until === null) delete set.valid_until;
  if (d.deal_id) await checkDeal(req.user, d.deal_id);
  if (d.owner_id !== undefined && d.owner_id !== cur.owner_id) set.owner_id = await resolveOwner(req.user, d.owner_id);
  if ((d.customer_id && d.customer_id !== cur.customer_id) || (d.lead_id && d.lead_id !== cur.lead_id)) {
    Object.assign(set, await recipient(req.user, { customer_id: d.customer_id ?? (d.lead_id ? null : cur.customer_id), lead_id: d.lead_id ?? cur.lead_id }));
  }
  const issue = set.issue_date || String(cur.issue_date).slice(0, 10);
  const valid = set.valid_until || String(cur.valid_until).slice(0, 10);
  if (valid < issue) throw bad('"Valid until" cannot be before the quote date.');
  const items = cur.status === 'Draft' && req.body.items ? readItems(req.body) : null;
  await tx(async (c) => {
    const keys = Object.keys(set);
    if (keys.length) await c.query(`UPDATE quotations SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1}`, [...keys.map((k) => set[k]), cur.id]);
    if (items) { await c.query('DELETE FROM quotation_items WHERE quotation_id = $1', [cur.id]); await insertItems(c, cur.id, items); }
    await recalc(c, cur.id);
  });
  res.json(await full(cur.id));
}));

router.post('/:id/send', ah(async (req, res) => {
  const cur = await loadQuote(req.user, idParam(req));
  assertManage(req.user, cur);
  if (cur.status !== 'Draft') throw bad('Only draft quotations can be marked as sent.');
  if (!(Number(cur.total) > 0)) throw bad('This quotation total is zero.');
  if (String(cur.valid_until).slice(0, 10) < today()) throw bad('"Valid until" is in the past. Change it before sending.');
  await tx(async (c) => {
    await c.query(`UPDATE quotations SET status = 'Sent', sent_at = now(), updated_at = now() WHERE id = $1`, [cur.id]);
    if (cur.deal_id) await c.query(`UPDATE deals SET stage = 'Proposal sent', updated_at = now() WHERE id = $1 AND stage = 'Qualified'`, [cur.deal_id]);
    await log(c, cur, req.user.id, `Quotation ${cur.number} sent`);
  });
  res.json(await full(cur.id));
}));

router.post('/:id/draft', ah(async (req, res) => {
  const cur = await loadQuote(req.user, idParam(req));
  assertManage(req.user, cur);
  if (!['Sent', 'Rejected'].includes(cur.status)) throw bad(cur.status === 'Accepted' ? 'An accepted quotation cannot be edited. Duplicate it instead.' : 'This quotation is already a draft.');
  await one(`UPDATE quotations SET status = 'Draft', sent_at = NULL, responded_at = NULL, responded_by = '', response_note = '', updated_at = now() WHERE id = $1 RETURNING id`, [cur.id]);
  res.json(await full(cur.id));
}));

/** Staff record the client's answer (e.g. given by phone or email). */
router.post('/:id/respond', ah(async (req, res) => {
  const cur = await loadQuote(req.user, idParam(req));
  assertManage(req.user, cur);
  const d = clean(req.body, { status: { type: 'enum', values: ['Accepted', 'Rejected'], required: true }, note: { type: 'text', max: 1000 } });
  if (cur.status !== 'Sent') throw bad('Only a sent quotation can be accepted or rejected.');
  await tx(async (c) => {
    await c.query(`UPDATE quotations SET status = $1, responded_at = now(), responded_by = $2, response_note = $3, updated_at = now() WHERE id = $4`,
      [d.status, `${req.user.name} (for the client)`, d.note || '', cur.id]);
    await log(c, cur, req.user.id, `Quotation ${cur.number} marked ${d.status.toLowerCase()}${d.note ? `: ${d.note}` : ''}`);
  });
  res.json(await full(cur.id));
}));

router.post('/:id/duplicate', ah(async (req, res) => {
  const cur = await loadQuote(req.user, idParam(req));
  assertManage(req.user, null);
  const company = await getCompany();
  const issue = today();
  const id = await tx(async (c) => {
    const number = await nextNumber(c, company.quote_prefix || 'QT', issue);
    const r = await c.query(
      `INSERT INTO quotations (number, title, customer_id, lead_id, deal_id, client_name, contact_name, email, phone, address, gstin,
         issue_date, valid_until, tax_rate, discount_pct, intro, terms, notes, owner_id, created_by)
       SELECT $1, title, customer_id, lead_id, deal_id, client_name, contact_name, email, phone, address, gstin,
         $2, $3, tax_rate, discount_pct, intro, terms, notes, $4, $4 FROM quotations WHERE id = $5 RETURNING id`,
      [number, issue, addDays(issue, Number(company.quote_valid_days) || 15), req.user.id, cur.id]);
    const nid = r.rows[0].id;
    await c.query(`INSERT INTO quotation_items (quotation_id, package_id, kind, description, details, quantity, rate, amount, sort)
                   SELECT $1, package_id, kind, description, details, quantity, rate, amount, sort FROM quotation_items WHERE quotation_id = $2`, [nid, cur.id]);
    await recalc(c, nid);
    return nid;
  });
  res.status(201).json(await full(id));
}));

/**
 * Accepted quote → draft invoice for the first bill (one-time items + first month).
 * With add_packages, lines that came from catalogue packages also become the customer's packages,
 * so monthly billing continues from the next month and nothing is billed twice.
 */
router.post('/:id/convert', requirePerm('invoices.manage'), ah(async (req, res) => {
  const cur = await loadQuote(req.user, idParam(req));
  const d = clean(req.body || {}, { add_packages: { type: 'bool' }, start_date: { type: 'date', label: 'Start date' } });
  if (cur.status !== 'Accepted') throw bad('Only an accepted quotation can be turned into an invoice.');
  if (cur.invoice_id) throw bad('This quotation already has an invoice.');
  if (!cur.customer_id) throw bad('This quotation is for a lead. Convert the lead to a customer first, then create the invoice.');
  const items = await many('SELECT * FROM quotation_items WHERE quotation_id = $1 ORDER BY sort, id', [cur.id]);
  const company = await getCompany();
  const start = d.start_date || today();
  const period = start.slice(0, 7);
  const monthName = new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const factor = 1 - Number(cur.discount_pct) / 100;
  const result = await tx(async (c) => {
    // 1. Customer packages, one per catalogue package on the quote.
    const subFor = new Map();
    if (d.add_packages) {
      const byPkg = new Map();
      for (const it of items.filter((x) => x.package_id)) {
        const g = byPkg.get(it.package_id) || { one: 0, mon: 0 };
        if (it.kind === 'monthly') g.mon += Number(it.amount) * factor; else g.one += Number(it.amount) * factor;
        byPkg.set(it.package_id, g);
      }
      for (const [pid, g] of byPkg) {
        const pkg = (await c.query('SELECT name, service FROM packages WHERE id = $1', [pid])).rows[0];
        if (!pkg) continue;
        const type = g.one > 0 && g.mon > 0 ? 'monthly_plus_one_time' : g.mon > 0 ? 'monthly' : 'one_time';
        const r = await c.query(
          `INSERT INTO customer_packages (customer_id, package_id, name, service, billing_type, one_time_price, monthly_price, start_date, notes, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [cur.customer_id, pid, pkg.name, pkg.service, type, money(g.one), money(g.mon), start, `From quotation ${cur.number}`, req.user.id]);
        subFor.set(pid, r.rows[0].id);
        await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Note',$3)`,
          [cur.customer_id, req.user.id, `Package added: ${pkg.name} (from quotation ${cur.number})`]);
      }
    }
    // 2. The invoice.
    await c.query('LOCK TABLE invoices IN SHARE ROW EXCLUSIVE MODE');
    const stem = `${company.invoice_prefix || 'INV'}-${start.slice(0, 4)}-`;
    const n = (await c.query(`SELECT COALESCE(MAX(substring(number from '([0-9]+)$')::int), 0) + 1 AS n FROM invoices WHERE number LIKE $1`, [`${stem}%`])).rows[0].n;
    const number = `${stem}${String(n).padStart(4, '0')}`;
    const issue = today() > start ? today() : start;
    const due = addDays(issue, Number(company.invoice_due_days) || 7);
    const inv = await c.query(
      `INSERT INTO invoices (number, customer_id, issue_date, due_date, tax_rate, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [number, cur.customer_id, issue, due, cur.tax_rate, `As per quotation ${cur.number}.`, req.user.id]);
    const invId = inv.rows[0].id;
    let sort = 0;
    for (const it of items) {
      const rate = money(Number(it.rate) * factor);
      const qty = Number(it.quantity);
      const sub = it.package_id ? subFor.get(it.package_id) ?? null : null;
      const desc = it.kind === 'monthly' ? `${it.description} — ${monthName}` : it.description;
      await c.query(
        `INSERT INTO invoice_items (invoice_id, customer_package_id, kind, period, description, quantity, rate, amount, sort)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [invId, sub, sub ? it.kind : 'other', sub && it.kind === 'monthly' ? period : null, desc, qty, rate, money(qty * rate), sort++]);
    }
    await recalcInvoice(c, invId);
    await c.query('UPDATE quotations SET invoice_id = $1, updated_at = now() WHERE id = $2', [invId, cur.id]);
    await log(c, cur, req.user.id, `Invoice ${number} created from quotation ${cur.number}`);
    return { invoice_id: invId, invoice_number: number, packages_added: subFor.size };
  });
  res.status(201).json(result);
}));

router.delete('/:id', ah(async (req, res) => {
  const cur = await loadQuote(req.user, idParam(req));
  assertManage(req.user, cur);
  if (cur.status !== 'Draft') throw bad('Only drafts can be deleted.');
  await one('DELETE FROM quotations WHERE id = $1 RETURNING id', [cur.id]);
  res.json({ ok: true });
}));

export default router;
