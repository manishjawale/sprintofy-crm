import express from 'express';
import { one, tx } from '../db.js';
import { requirePerm } from '../auth.js';
import { ah, clean, idParam, bad, notFound } from '../util.js';
import { LOOKUP_TYPES, allLookups, clearLookupCache } from '../lookups.js';

const router = express.Router();

// Where each list's values are stored, so a rename updates existing records too.
const USED_IN = {
  service: [['packages', 'service'], ['customer_packages', 'service'], ['deals', 'service'], ['projects', 'service'], ['leads', 'service']],
  lead_source: [['leads', 'source'], ['deals', 'source']],
  industry: [['customers', 'industry']],
  lost_reason: [['leads', 'lost_reason']],
  payment_mode: [['payments', 'mode'], ['expenses', 'payment_mode'], ['recurring_expenses', 'payment_mode']],
  expense_category: [['expenses', 'category'], ['recurring_expenses', 'category']],
};

// Every signed-in staff member needs the lists for dropdowns.
router.get('/', ah(async (req, res) => {
  const rows = await allLookups();
  const out = {};
  for (const t of Object.keys(LOOKUP_TYPES)) out[t] = rows.filter((r) => r.type === t);
  res.json({ types: LOOKUP_TYPES, lists: out });
}));

const spec = {
  type: { type: 'enum', values: Object.keys(LOOKUP_TYPES), required: true },
  value: { type: 'string', required: true, max: 80, label: 'Name' },
  sort: { type: 'int', min: 0, maxN: 10000 },
  is_active: { type: 'bool' },
};

router.post('/', requirePerm('settings.manage'), ah(async (req, res) => {
  const d = clean(req.body, spec);
  const r = await one('INSERT INTO lookups (type, value, sort, is_active) VALUES ($1,$2,$3,$4) RETURNING *', [d.type, d.value, d.sort ?? 100, d.is_active ?? true]);
  clearLookupCache();
  res.status(201).json(r);
}));

router.put('/:id', requirePerm('settings.manage'), ah(async (req, res) => {
  const id = idParam(req);
  const cur = await one('SELECT * FROM lookups WHERE id = $1', [id]);
  if (!cur) throw notFound('List item');
  const d = clean(req.body, { value: spec.value, sort: spec.sort, is_active: spec.is_active }, { partial: true });
  if (d.is_active === false && cur.type === 'service') {
    const left = await one(`SELECT count(*)::int AS n FROM lookups WHERE type = 'service' AND is_active AND id <> $1`, [id]);
    if (!left.n) throw bad('Keep at least one active service.');
  }
  const r = await tx(async (c) => {
    const keys = Object.keys(d);
    const row = keys.length
      ? (await c.query(`UPDATE lookups SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE id = $${keys.length + 1} RETURNING *`, [...keys.map((k) => d[k]), id])).rows[0]
      : cur;
    // Renaming: carry the new name into every record that used the old one.
    if (d.value && d.value !== cur.value) {
      for (const [table, col] of USED_IN[cur.type]) {
        await c.query(`UPDATE ${table} SET ${col} = $1 WHERE ${col} = $2`, [d.value, cur.value]);
      }
    }
    return row;
  });
  clearLookupCache();
  res.json(r);
}));

router.delete('/:id', requirePerm('settings.manage'), ah(async (req, res) => {
  const id = idParam(req);
  const cur = await one('SELECT * FROM lookups WHERE id = $1', [id]);
  if (!cur) throw notFound('List item');
  for (const [table, col] of USED_IN[cur.type]) {
    const used = await one(`SELECT 1 AS x FROM ${table} WHERE ${col} = $1 LIMIT 1`, [cur.value]);
    if (used) throw bad(`"${cur.value}" is already used in your records. Switch it off instead of deleting it.`);
  }
  await one('DELETE FROM lookups WHERE id = $1 RETURNING id', [id]);
  clearLookupCache();
  res.json({ ok: true });
}));

export default router;
