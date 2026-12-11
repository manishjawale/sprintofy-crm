import express from 'express';
import { one } from '../db.js';
import { requirePerm } from '../auth.js';
import { ah, clean } from '../util.js';

const router = express.Router();

const DEFAULTS = {
  name: 'Sprintofy', address: '', gstin: '', phone: '', email: '', website: '', bank_details: '',
  invoice_prefix: 'INV', default_tax_rate: 18, invoice_due_days: 7, invoice_footer: 'Thank you for your business.',
  quote_prefix: 'QT', quote_valid_days: 15,
  quote_terms: '50% advance to start the work, balance on delivery.\nMonthly services are billed at the start of each month.\nPrices are exclusive of GST unless shown.',
};

export async function getCompany() {
  const r = await one(`SELECT value FROM settings WHERE key = 'company'`);
  return { ...DEFAULTS, ...(r?.value || {}) };
}

const spec = {
  name: { type: 'string', required: true, max: 200, label: 'Company name' },
  address: { type: 'text', max: 500 },
  gstin: { type: 'string', max: 20, label: 'GSTIN' },
  phone: { type: 'string', max: 40 },
  email: { type: 'email' },
  website: { type: 'string', max: 200 },
  bank_details: { type: 'text', max: 1000, label: 'Bank details' },
  invoice_prefix: { type: 'string', max: 10, label: 'Invoice prefix' },
  default_tax_rate: { type: 'number', min: 0, maxN: 100, label: 'Default GST %' },
  invoice_due_days: { type: 'int', min: 0, maxN: 120, label: 'Payment due in (days)' },
  invoice_footer: { type: 'text', max: 500 },
  quote_prefix: { type: 'string', max: 10, label: 'Quotation prefix' },
  quote_valid_days: { type: 'int', min: 1, maxN: 365, label: 'Quotes valid for (days)' },
  quote_terms: { type: 'text', max: 3000, label: 'Default quotation terms' },
};

// Any signed-in staff member can read company details (used on invoices).
router.get('/company', ah(async (req, res) => res.json(await getCompany())));

router.put('/company', requirePerm('settings.manage'), ah(async (req, res) => {
  const d = clean(req.body, spec);
  if (d.invoice_prefix !== undefined) d.invoice_prefix = (d.invoice_prefix || 'INV').replace(/[^A-Za-z0-9/_-]/g, '').toUpperCase() || 'INV';
  if (d.quote_prefix !== undefined) d.quote_prefix = (d.quote_prefix || 'QT').replace(/[^A-Za-z0-9/_-]/g, '').toUpperCase() || 'QT';
  if (d.gstin) d.gstin = d.gstin.toUpperCase();
  const value = { ...(await getCompany()), ...d };
  await one(`INSERT INTO settings (key, value) VALUES ('company', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value RETURNING key`, [JSON.stringify(value)]);
  res.json(value);
}));

export default router;
