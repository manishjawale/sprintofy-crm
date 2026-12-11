// Master lists (services, lead sources, industries, lost reasons, payment modes, expense categories).
import { many } from './db.js';
import { bad } from './util.js';

export const LOOKUP_TYPES = {
  service: 'Services',
  lead_source: 'Lead sources',
  industry: 'Industries',
  lost_reason: 'Lost reasons',
  payment_mode: 'Payment modes',
  expense_category: 'Expense categories',
};

let cache = null;
let cachedAt = 0;

export async function allLookups() {
  if (!cache || Date.now() - cachedAt > 30000) {
    cache = await many('SELECT id, type, value, sort, is_active FROM lookups ORDER BY type, sort, lower(value)');
    cachedAt = Date.now();
  }
  return cache;
}
export const clearLookupCache = () => { cache = null; };

/** Throw 400 unless `value` is an active entry of the list (or equals `current`, so old records stay editable). */
export async function assertLookup(type, value, current) {
  if (value === undefined || value === null || value === '') return;
  if (current !== undefined && value === current) return;
  const rows = await allLookups();
  const ok = rows.some((r) => r.type === type && r.is_active && r.value.toLowerCase() === String(value).toLowerCase());
  if (!ok) throw bad(`"${value}" is not in the ${LOOKUP_TYPES[type].toLowerCase()} list. Ask the super admin to add it under Settings → Lists.`);
}

/** Return the canonical spelling stored in the list (so "seo" becomes "SEO" if that's how it's listed). */
export async function canonical(type, value) {
  if (!value) return value;
  const rows = await allLookups();
  return rows.find((r) => r.type === type && r.value.toLowerCase() === String(value).toLowerCase())?.value ?? value;
}
