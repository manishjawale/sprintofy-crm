/**
 * Permission catalogue. Roles (stored in the database, editable by the super admin on the Roles page)
 * are lists of these keys; each person can also be given extra permissions or have some removed.
 *
 * To add a new permission: add it here, then check it in the API with requirePerm('your.key').
 */
export const PERMISSION_GROUPS = [
  { group: 'Dashboard', items: [
    ['dashboard.view', 'See the CEO / morning dashboard'],
    ['finance.view', 'See money on the dashboard (revenue, profit, expenses, projections)'],
  ] },
  { group: 'Leads', items: [
    ['leads.create', 'Add leads'],
    ['leads.view.own', 'See leads assigned to them'],
    ['leads.view.all', 'See every lead'],
    ['leads.edit.own', 'Edit and follow up their leads'],
    ['leads.edit.all', 'Edit any lead'],
    ['leads.assign', 'Assign leads to people'],
    ['leads.delete', 'Delete leads'],
  ] },
  { group: 'Deals', items: [
    ['deals.create', 'Add deals'],
    ['deals.view.own', 'See their own deals'],
    ['deals.view.all', 'See every deal'],
    ['deals.edit.own', 'Edit their own deals'],
    ['deals.edit.all', 'Edit any deal'],
    ['deals.reassign', 'Give deals to someone else'],
    ['deals.delete', 'Delete deals'],
  ] },
  { group: 'Customers', items: [
    ['customers.create', 'Add customers'],
    ['customers.view.own', 'See customers they manage'],
    ['customers.view.all', 'See every customer'],
    ['customers.edit.own', 'Edit customers they manage'],
    ['customers.edit.all', 'Edit any customer'],
    ['customers.assign', 'Change the account manager'],
    ['customers.portal', 'Create customer portal logins'],
    ['customers.delete', 'Delete customers'],
    ['subscriptions.manage', 'Choose / change packages for customers'],
  ] },
  { group: 'Packages', items: [
    ['packages.view', 'See packages and prices'],
    ['packages.manage', 'Create, edit and switch off packages'],
  ] },
  { group: 'Telecalling & meetings', items: [
    ['calls.make', 'Work the call desk: call leads, log calls, book meetings for sales'],
    ['calls.view.all', 'See every telecaller\'s calls, the queue and the telecalling report'],
    ['meetings.view.own', 'See and update their own meetings'],
    ['meetings.view.all', 'See every meeting'],
    ['meetings.manage', 'Book, reschedule or cancel any meeting'],
  ] },
  { group: 'Quotations', items: [
    ['quotes.view.own', 'See quotations for their own leads and customers'],
    ['quotes.view.all', 'See every quotation'],
    ['quotes.manage.own', 'Create, edit and send their own quotations'],
    ['quotes.manage.all', 'Create, edit and send any quotation'],
  ] },
  { group: 'Billing & expenses', items: [
    ['invoices.view', 'See invoices'],
    ['invoices.manage', 'Create invoices, run billing, record payments'],
    ['expenses.view', 'See expenses'],
    ['expenses.manage', 'Add and edit expenses'],
  ] },
  { group: 'Performance', items: [
    ['performance.view.own', 'See their own sales performance'],
    ['performance.view.all', 'See everyone\'s performance'],
    ['targets.set', 'Set monthly sales targets'],
  ] },
  { group: 'Projects & tasks', items: [
    ['projects.view', 'See projects'],
    ['projects.manage', 'Create and edit projects'],
    ['tasks.view.assigned', 'See tasks assigned to them or their team'],
    ['tasks.view.all', 'See all tasks'],
    ['tasks.update.status', 'Move their tasks along the board'],
    ['tasks.manage', 'Create, assign and edit tasks'],
  ] },
  { group: 'Delivery calendar', items: [
    ['delivery.view.own', 'See delivery work given to them or their team, and their own customers'],
    ['delivery.view.all', 'See all delivery work and everyone\'s progress'],
    ['delivery.update', 'Mark delivery work created and posted'],
    ['delivery.approve', 'Approve or not approve delivery work'],
    ['delivery.plan', 'Choose who does each delivery line for a customer'],
  ] },
  { group: 'Teams & people', items: [
    ['teams.view.own', 'See their teams'],
    ['teams.view.all', 'See all teams'],
    ['teams.manage', 'Create and edit teams'],
    ['users.view', 'See the people list'],
    ['users.manage', 'Add people, reset passwords, deactivate'],
    ['work.reassign', 'See team workload and move work from one person to another'],
  ] },
  { group: 'Settings', items: [
    ['settings.manage', 'Company settings and master lists (services, sources, categories)'],
  ] },
];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map(([k]) => k));
const KNOWN = new Set(ALL_PERMISSIONS);
export const isKnownPermission = (p) => KNOWN.has(p);

/** Role permissions + the person's extras − the person's removals. Super admin is always '*'. */
export function effectivePermissions(role, rolePerms = [], extra = [], revoked = []) {
  if (role === 'admin' || rolePerms.includes('*')) return ['*'];
  if (role === 'customer') return ['portal.view'];
  const set = new Set(rolePerms.filter(isKnownPermission));
  extra.filter(isKnownPermission).forEach((p) => set.add(p));
  revoked.forEach((p) => set.delete(p));
  return [...set].sort();
}

/** req.user.permissions is filled in by requireAuth from the database on every request. */
export function can(user, perm) {
  if (!user) return false;
  const perms = user.permissions || [];
  if (perms.includes('*')) return perm !== 'portal.view';
  return perms.includes(perm);
}

export function canAny(user, ...perms) {
  return perms.some((p) => can(user, p));
}

export const isSuperAdmin = (user) => user?.role === 'admin';
