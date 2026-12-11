// Delivery calendar rules. Work items are created when a period is first looked at, so no scheduled job is needed.
import { query } from './db.js';
import { today } from './config.js';
import { bad } from './util.js';

export const FREQUENCIES = ['daily', 'weekly', 'monthly'];

export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Create any missing work items for periods that overlap from..to. Safe to run repeatedly and in parallel. */
export async function ensureItems(from, to, db = { query }) {
  await db.query(
    `INSERT INTO delivery_items (customer_package_id, deliverable_id, period_start, period_end, seq, assignee_id, team_id)
     SELECT cp.id, d.id, p.ps, p.pe, s.seq, a.assignee_id, a.team_id
     FROM customer_packages cp
     JOIN package_deliverables d ON d.package_id = cp.package_id AND d.is_active
     CROSS JOIN LATERAL (SELECT CASE d.frequency WHEN 'daily' THEN 'day' WHEN 'weekly' THEN 'week' ELSE 'month' END AS unit) u
     CROSS JOIN LATERAL (
       SELECT g::date AS ps, (g + ('1 ' || u.unit)::interval - interval '1 day')::date AS pe
       FROM generate_series(date_trunc(u.unit, $1::date::timestamp), $2::date::timestamp, ('1 ' || u.unit)::interval) g) p
     CROSS JOIN LATERAL generate_series(1, d.quantity) s(seq)
     LEFT JOIN delivery_assignments a ON a.customer_package_id = cp.id AND a.deliverable_id = d.id
     WHERE cp.status = 'Active'
       AND p.pe >= GREATEST(cp.start_date, d.created_on, cp.delivery_from)
       AND (cp.end_date IS NULL OR p.ps <= cp.end_date)
       AND (d.frequency <> 'daily' OR EXTRACT(isodow FROM p.ps)::int = ANY(d.weekdays))
     ON CONFLICT (customer_package_id, deliverable_id, period_start, seq) DO NOTHING`,
    [from, to],
  );
}

/** Fill in everything up to today, so a change to a package or subscription cannot rewrite what was already due. */
export const freezeHistory = (db) => ensureItems(addDays(today(), -62), today(), db);

/** Validate the delivery lines sent with a package. */
export function cleanDeliverables(list) {
  if (!Array.isArray(list) || list.length > 30) throw bad('A package can have up to 30 delivery lines.');
  return list.map((x) => {
    const title = String(x?.title || '').trim();
    const quantity = Number(x?.quantity);
    if (!title || title.length > 80) throw bad('Give every delivery line a name of up to 80 characters.');
    if (!FREQUENCIES.includes(x.frequency)) throw bad(`Choose daily, weekly or monthly for "${title}".`);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) throw bad(`Enter how many "${title}" (1 to 50).`);
    const weekdays = [...new Set((Array.isArray(x.weekdays) ? x.weekdays : [1, 2, 3, 4, 5, 6]).map(Number))].filter((n) => n >= 1 && n <= 7).sort();
    if (x.frequency === 'daily' && !weekdays.length) throw bad(`Choose at least one day for "${title}".`);
    return { id: Number(x.id) || null, title, frequency: x.frequency, quantity, weekdays: weekdays.length ? weekdays : [1, 2, 3, 4, 5, 6] };
  });
}

/**
 * Replace a package's delivery lines (inside a transaction). Changes apply to the current and later periods:
 * finished periods and work already started stay as they are.
 */
export async function saveDeliverables(c, packageId, list) {
  await freezeHistory(c);
  const now = today();
  const current = (await c.query('SELECT * FROM package_deliverables WHERE package_id = $1 AND is_active', [packageId])).rows;
  const kept = new Set();
  for (const [sort, d] of list.entries()) {
    const old = current.find((x) => x.id === d.id && x.frequency === d.frequency && !kept.has(x.id));
    if (!old) {
      await c.query('INSERT INTO package_deliverables (package_id, title, frequency, quantity, weekdays, sort, created_on) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [packageId, d.title, d.frequency, d.quantity, d.weekdays, sort, now]);
      continue;
    }
    kept.add(old.id);
    await c.query('UPDATE package_deliverables SET title = $1, quantity = $2, weekdays = $3, sort = $4 WHERE id = $5', [d.title, d.quantity, d.weekdays, sort, old.id]);
    await c.query(
      `DELETE FROM delivery_items WHERE deliverable_id = $1 AND status = 'pending' AND period_end >= $2
         AND (seq > $3 OR ($4 = 'daily' AND NOT (EXTRACT(isodow FROM period_start)::int = ANY($5))))`,
      [old.id, now, d.quantity, d.frequency, d.weekdays]);
  }
  for (const old of current.filter((x) => !kept.has(x.id))) {
    await c.query('UPDATE package_deliverables SET is_active = FALSE WHERE id = $1', [old.id]);
    await c.query(`DELETE FROM delivery_items WHERE deliverable_id = $1 AND status = 'pending' AND period_end >= $2`, [old.id, now]);
  }
}
