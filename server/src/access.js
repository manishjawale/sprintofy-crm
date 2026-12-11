// Row-level access rules shared by several routes.
import { one } from './db.js';
import { can } from './permissions.js';
import { forbidden, notFound } from './util.js';

/** SQL condition limiting customers to those a sales user owns. Returns '' when the user sees all. */
export function customerScope(user, alias, params) {
  if (can(user, 'customers.view.all')) return '';
  params.push(user.id);
  const n = params.length;
  return `(${alias}.account_manager_id = $${n} OR ${alias}.created_by = $${n})`;
}

export const ownsCustomer = (user, c) => c.account_manager_id === user.id || c.created_by === user.id;

/** Load a customer the user may see, or throw 404. */
export async function loadCustomer(user, id) {
  if (!can(user, 'customers.view.all') && !can(user, 'customers.view.own')) throw forbidden();
  const c = await one('SELECT * FROM customers WHERE id = $1', [id]);
  if (!c || (!can(user, 'customers.view.all') && !ownsCustomer(user, c))) throw notFound('Customer');
  return c;
}

/** Throw unless the user may edit this customer (and its packages / portal access). */
export function assertCustomerEdit(user, c) {
  if (can(user, 'customers.edit.all')) return;
  if (can(user, 'customers.edit.own') && ownsCustomer(user, c)) return;
  throw forbidden('You can only change customers you manage.');
}

/** Load a lead the user may see, or throw 404. Sales see leads they own. */
export async function loadLead(user, id) {
  const l = await one('SELECT * FROM leads WHERE id = $1', [id]);
  if (!l || (!can(user, 'leads.view.all') && l.owner_id !== user.id)) throw notFound('Lead');
  return l;
}
