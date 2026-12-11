// End-to-end API test for every role. Run against a FRESH database loaded with demo data + an admin:
//   npm run db:migrate && npm run db:demo
//   ADMIN_EMAIL=admin@sprintofy.test ADMIN_PASSWORD='Admin@12345' npm run db:create-admin
//   PORT=4100 LEAD_FORM_KEY=testkey123 npm start      (in another terminal)
//   node tests/api.test.mjs
const B = process.env.API || 'http://localhost:4100/api';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
async function call(tok, method, path, body, headers = {}) {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { s: r.status, j };
}
const login = async (e, p = 'Demo@12345') => (await call(null, 'POST', '/auth/login', { email: e, password: p })).j?.token;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const admin = await login('admin@sprintofy.test', 'Admin@12345');
const mgr = await login('priya@demo.sprintofy.local');
const rohan = await login('rohan@demo.sprintofy.local');
const karan = await login('karan@demo.sprintofy.local');
const sneha = await login('sneha@demo.sprintofy.local');
const client = await login('client@sharma.demo.sprintofy.local');
ok(admin && mgr && rohan && karan && sneha && client, 'all logins work');

// ---------------- auth basics ----------------
ok((await call(null, 'POST', '/auth/login', { email: 'rohan@demo.sprintofy.local', password: 'nope' })).s === 401, 'wrong password 401');
ok((await call(null, 'GET', '/deals')).s === 401, 'no token 401');
ok((await call('abc.def.ghi', 'GET', '/deals')).s === 401, 'forged token 401');
const meAdmin = (await call(admin, 'GET', '/auth/me')).j.user;
ok(meAdmin.role_label === 'Super admin', 'admin is labelled Super admin');
const users = (await call(mgr, 'GET', '/users')).j;
ok(users.every((u) => u.role !== 'customer'), 'people list excludes customer logins');
const uid = (n) => users.find((u) => u.name.startsWith(n)).id;

// ---------------- leads ----------------
let r = await call(rohan, 'GET', '/leads');
ok(r.s === 200 && r.j.length && r.j.every((l) => l.owner_id === uid('Rohan')), 'sales sees only own leads');
const allLeads = (await call(mgr, 'GET', '/leads')).j;
ok(allLeads.length === 28, 'manager sees all leads: ' + allLeads.length);
const karansLead = allLeads.find((l) => l.owner_id === uid('Karan'));
ok((await call(rohan, 'GET', '/leads/' + karansLead.id)).s === 404, 'sales cannot open another person\'s lead');
ok((await call(rohan, 'PUT', '/leads/' + karansLead.id, { status: 'Lost' })).s === 404, 'sales cannot edit another person\'s lead');
r = await call(rohan, 'POST', '/leads', { name: 'Test Lead', company: 'Acme Pvt Ltd', phone: '+91 90000 00000', source: 'Referral', service: 'Website development', budget: 80000 });
ok(r.s === 201 && r.j.owner_id === uid('Rohan') && r.j.status === 'New' && r.j.next_follow_up === today, 'sales creates lead (owner = self, follow-up today)');
const lead = r.j;
ok((await call(rohan, 'POST', '/leads', { name: 'X', owner_id: uid('Karan') })).s === 403, 'sales cannot assign lead to others');
ok((await call(rohan, 'POST', '/leads', { name: 'Y', owner_id: uid('Rohan') })).s === 201, 'sales may set themselves as owner');
r = await call(rohan, 'POST', `/leads/${lead.id}/activities`, { kind: 'Call', body: 'Spoke, wants quote', next_follow_up: '2030-01-05' });
ok(r.s === 201 && r.j.status === 'Contacted' && r.j.next_follow_up === '2030-01-05' && r.j.last_contacted_at, 'call log moves New→Contacted and sets follow-up');
r = await call(rohan, 'GET', '/leads/' + lead.id);
ok(r.j.activity.length >= 3, 'lead activity history');
r = await call(mgr, 'GET', '/leads?follow=due');
ok(r.j.every((l) => l.next_follow_up <= today && !['Converted', 'Lost'].includes(l.status)), 'follow-up due filter');
r = await call(mgr, 'GET', '/leads?owner_id=none');
ok(r.j.length === 16 && r.j.every((l) => !l.owner_id), 'unassigned filter: ' + r.j.length);
r = await call(mgr, 'PUT', '/leads/' + r.j[0].id, { owner_id: uid('Karan') });
ok(r.s === 200 && r.j.owner_name === 'Karan Malhotra', 'manager assigns lead');
ok((await call(sneha, 'GET', '/leads')).s === 403, 'operations cannot see leads');

// lead -> deal
r = await call(rohan, 'POST', '/deals', { title: 'Acme website', client_name: 'Acme Pvt Ltd', service: 'Website development', value: 80000, lead_id: lead.id });
ok(r.s === 201 && r.j.stage === 'Qualified' && r.j.lead_id === lead.id, 'convert lead to deal');
const deal = r.j;
r = await call(rohan, 'GET', '/leads/' + lead.id);
ok(r.j.status === 'Converted' && r.j.deal_id === deal.id, 'lead marked Converted and linked to deal');
ok((await call(rohan, 'POST', '/deals', { title: 'x', client_name: 'y', service: 'Mobile app', lead_id: karansLead.id })).s === 404, 'cannot convert someone else\'s lead');
ok((await call(rohan, 'POST', '/deals', { title: 'x', client_name: 'y', service: 'Mobile app', owner_id: uid('Rohan') })).s === 201, 'sales may pass own id as deal owner');

// ---------------- deals (from earlier version) ----------------
r = await call(rohan, 'GET', '/deals');
ok(r.j.every((d) => d.owner_id === uid('Rohan')), 'sales sees own deals only');
const otherDeal = (await call(mgr, 'GET', '/deals')).j.find((d) => d.owner_id !== uid('Rohan'));
ok((await call(rohan, 'GET', '/deals/' + otherDeal.id)).s === 404, 'sales cannot open others deal');
ok((await call(rohan, 'DELETE', '/deals/' + otherDeal.id)).s === 403, 'sales cannot delete deals');
r = await call(rohan, 'PUT', '/deals/' + deal.id, { stage: 'Won' });
ok(r.j.stage === 'Won' && r.j.closed_on === today, 'won sets close date');
ok((await call(rohan, 'POST', '/deals', { title: 'x', client_name: 'y', service: 'Mobile app', stage: 'Lead' })).s === 400, 'old "Lead" stage rejected');

// ---------------- packages ----------------
r = await call(rohan, 'GET', '/packages');
ok(r.s === 200 && r.j.length === 10, 'sales can view the package catalogue');
ok((await call(rohan, 'POST', '/packages', { name: 'x', service: 'Mobile app', billing_type: 'monthly', monthly_price: 1 })).s === 403, 'sales cannot create packages');
ok((await call(mgr, 'POST', '/packages', { name: 'x', service: 'Mobile app', billing_type: 'monthly', monthly_price: 1 })).s === 403, 'manager cannot create packages');
ok((await call(sneha, 'GET', '/packages')).s === 403, 'operations cannot see prices');
r = await call(admin, 'POST', '/packages', { name: 'Logo Design', service: 'Digital marketing', billing_type: 'one_time', one_time_price: 8000, monthly_price: 999 });
ok(r.s === 201 && r.j.monthly_price === 0, 'super admin creates one-time package (monthly price zeroed)');
const logo = r.j;
ok((await call(admin, 'POST', '/packages', { name: 'Bad', service: 'Digital marketing', billing_type: 'monthly_plus_one_time', monthly_price: 100 })).s === 400, 'monthly+one-time needs both prices');
ok((await call(admin, 'POST', '/packages', { name: 'logo design', service: 'Digital marketing', billing_type: 'one_time', one_time_price: 1 })).s === 409, 'duplicate package name');
r = await call(admin, 'PUT', '/packages/' + logo.id, { billing_type: 'monthly_plus_one_time', monthly_price: 2000 });
ok(r.s === 200 && r.j.one_time_price === 8000 && r.j.monthly_price === 2000, 'change billing type');
const pk = Object.fromEntries((await call(admin, 'GET', '/packages')).j.map((p) => [p.name, p]));

// ---------------- customers ----------------
r = await call(rohan, 'GET', '/customers');
ok(r.j.length === 2 && r.j.every((c) => c.account_manager_id === uid('Rohan')), 'sales sees own customers only');
const allCust = (await call(mgr, 'GET', '/customers')).j;
ok(allCust.length === 5, 'manager sees all customers');
const metro = allCust.find((c) => c.name === 'Metro Realty');
ok(metro.mrr === 42000, 'MRR per customer: ' + metro.mrr);
ok((await call(rohan, 'GET', '/customers/' + metro.id)).s === 404, 'sales cannot open another\'s customer');
r = await call(sneha, 'GET', '/customers');
ok(r.s === 200 && r.j.length === 5 && !('mrr' in r.j[0]) && !('outstanding' in r.j[0]), 'operations sees customers without money');
r = await call(sneha, 'GET', '/customers/' + metro.id);
ok(r.s === 200 && r.j.subscriptions.length && !('monthly_price' in r.j.subscriptions[0]) && r.j.invoices === null, 'operations customer detail hides prices and invoices');
ok((await call(sneha, 'POST', '/customers', { name: 'x' })).s === 403, 'operations cannot create customers');

// sales creates a customer with multiple packages + a discount + portal login, from the converted lead
r = await call(rohan, 'POST', '/customers', {
  name: 'Acme Pvt Ltd', contact_name: 'Amit', phone: '+91 90000 00000', email: 'amit@acme.example', gstin: '27abcde1234f1z5', lead_id: lead.id, deal_id: deal.id,
  packages: [
    { package_id: pk['Business Website'].id, one_time_price: 40000, start_date: today },
    { package_id: pk['SEO Starter'].id, start_date: today },
    { package_id: pk['Google Ads Management'].id, start_date: today },
  ],
  portal: { name: 'Amit', email: 'amit@acme.example', password: 'Acme@12345' },
});
ok(r.s === 201 && r.j.account_manager_id === uid('Rohan'), 'sales creates customer (account manager = self)');
const acme = r.j;
ok(acme.mrr === 27000 && acme.packages.length === 3, 'multiple packages: one-time + monthly + both; MRR ' + acme.mrr);
r = await call(rohan, 'GET', '/customers/' + acme.id);
const subs = Object.fromEntries(r.j.subscriptions.map((s) => [s.name, s]));
ok(subs['Business Website'].one_time_price === 40000 && subs['Business Website'].monthly_price === 0, 'price override kept, billing type respected');
ok(subs['Google Ads Management'].one_time_price === 10000 && subs['Google Ads Management'].monthly_price === 12000, 'monthly + one-time package stored');
ok(r.j.gstin === '27ABCDE1234F1Z5' && r.j.portal_users.length === 1 && r.j.can_edit, 'GSTIN upper-cased, portal login created');
ok((await call(rohan, 'GET', '/deals/' + deal.id)).j.customer_id === acme.id, 'deal linked to new customer');
ok((await call(rohan, 'GET', '/leads/' + lead.id)).j.customer_id === acme.id, 'lead linked to new customer');
ok((await call(rohan, 'POST', '/customers', { name: 'Z', account_manager_id: uid('Karan') })).s === 403, 'sales cannot set another account manager');
ok((await call(rohan, 'POST', '/customers', { name: 'Z2', portal: { email: 'amit@acme.example', password: 'Password1' } })).s === 400, 'duplicate portal email rejected');
ok((await call(rohan, 'GET', '/customers?q=Z2')).j.length === 0, 'failed create rolled back (no half-created customer)');
r = await call(rohan, 'POST', `/customers/${acme.id}/packages`, { package_id: pk['Social Media Management'].id });
ok(r.s === 201, 'add another package later');
r = await call(rohan, 'GET', '/customers/' + acme.id);
const social = r.j.subscriptions.find((s) => s.name === 'Social Media Management');
r = await call(rohan, 'PUT', `/customers/${acme.id}/packages/${social.id}`, { status: 'Cancelled' });
ok(r.s === 200 && r.j.status === 'Cancelled' && r.j.end_date === today, 'cancel a package sets end date');
ok((await call(rohan, 'DELETE', `/customers/${acme.id}/packages/${social.id}`)).s === 200, 'remove never-billed package');
ok((await call(karan, 'POST', `/customers/${acme.id}/packages`, { package_id: logo.id })).s === 404, 'other sales person cannot add packages');
ok((await call(rohan, 'POST', `/customers/${acme.id}/packages`, { package_id: 99999 })).s === 400, 'unknown package rejected');
await call(admin, 'PUT', '/packages/' + logo.id, { is_active: false });
ok((await call(rohan, 'POST', `/customers/${acme.id}/packages`, { package_id: logo.id })).s === 400, 'inactive package cannot be sold');
ok((await call(rohan, 'GET', '/packages')).j.every((p) => p.is_active), 'inactive packages hidden from sales');
ok((await call(rohan, 'POST', `/customers/${acme.id}/activities`, { kind: 'Call', body: 'Onboarding call' })).s === 201, 'customer note');
ok((await call(rohan, 'DELETE', '/customers/' + acme.id)).s === 403, 'sales cannot delete customers');

// ---------------- projects & tasks with customer visibility ----------------
r = await call(mgr, 'POST', '/projects', { name: 'Acme website', service: 'Website development', customer_id: acme.id, customer_package_id: subs['Business Website'].id, manager_id: uid('Sneha') });
ok(r.s === 201 && r.j.client_name === 'Acme Pvt Ltd' && r.j.customer_name === 'Acme Pvt Ltd', 'project linked to customer');
const proj = r.j;
ok((await call(mgr, 'POST', '/projects', { name: 'x', service: 'Mobile app', customer_id: metro.id, customer_package_id: subs['Business Website'].id })).s === 400, 'package from another customer rejected');
r = await call(mgr, 'POST', '/tasks', { title: 'Homepage design', project_id: proj.id, assignee_ids: [uid('Sneha')], client_visible: true, due_date: '2030-01-10' });
ok(r.s === 201 && r.j.client_visible === true, 'client-visible task');
const visTask = r.j;
r = await call(mgr, 'POST', '/tasks', { title: 'Internal costing', project_id: proj.id, assignee_ids: [uid('Sneha')] });
const hidTask = r.j;
ok(hidTask.client_visible === false, 'tasks are internal by default');
await call(sneha, 'POST', `/tasks/${visTask.id}/comments`, { body: 'Design shared for review' });
await call(sneha, 'POST', `/tasks/${visTask.id}/comments`, { body: 'Client is slow to reply', is_internal: true });

// ---------------- customer portal ----------------
const acmeTok = await login('amit@acme.example', 'Acme@12345');
ok(acmeTok, 'customer logs in');
const meC = (await call(acmeTok, 'GET', '/auth/me')).j.user;
ok(meC.role === 'customer' && meC.customer_name === 'Acme Pvt Ltd' && meC.permissions.join() === 'portal.view', 'customer session');
r = await call(acmeTok, 'GET', '/portal/overview');
ok(r.s === 200 && r.j.customer.name === 'Acme Pvt Ltd' && r.j.packages.length === 3 && r.j.projects.length === 1 && r.j.account_manager.name === 'Rohan Mehta', 'portal overview');
r = await call(acmeTok, 'GET', '/portal/tasks');
ok(r.j.length === 1 && r.j[0].id === visTask.id, 'customer sees only client-visible tasks');
ok((await call(acmeTok, 'GET', '/portal/tasks/' + hidTask.id)).s === 404, 'internal task hidden');
r = await call(acmeTok, 'GET', '/portal/tasks/' + visTask.id);
ok(r.j.comments.length === 1 && r.j.comments[0].body === 'Design shared for review', 'internal comments hidden from customer');
ok((await call(acmeTok, 'POST', `/portal/tasks/${visTask.id}/comments`, { body: 'Looks good, go ahead' })).s === 201, 'customer comments');
r = await call(mgr, 'GET', '/tasks/' + visTask.id);
ok(r.j.comments.some((k) => k.from_customer && k.body === 'Looks good, go ahead'), 'team sees customer comment');
const sharmaTask = (await call(client, 'GET', '/portal/tasks')).j;
ok(sharmaTask.length === 4 && sharmaTask.every((t) => t.project_name.startsWith('Sharma')), 'other customer sees only their own tasks: ' + sharmaTask.length);
ok((await call(client, 'GET', '/portal/tasks/' + visTask.id)).s === 404, 'customer cannot open another customer\'s task');
ok((await call(client, 'POST', `/portal/tasks/${visTask.id}/comments`, { body: 'x' })).s === 404, 'customer cannot comment on another customer\'s task');
for (const p of ['/deals', '/leads', '/customers', '/tasks', '/projects', '/invoices', '/users', '/dashboard', '/packages', '/teams', '/performance/me']) {
  ok((await call(acmeTok, 'GET', p)).s === 403, 'customer blocked from ' + p);
}
ok((await call(rohan, 'GET', '/portal/overview')).s === 403, 'staff cannot use portal endpoints');
ok((await call(admin, 'GET', '/portal/overview')).s === 403, 'admin cannot use portal endpoints');

// ---------------- billing ----------------
ok((await call(rohan, 'GET', '/invoices')).s === 403, 'sales cannot see invoices');
const period = today.slice(0, 7);
r = await call(mgr, 'GET', '/invoices/billing/preview?period=' + period);
const acmePrev = r.j.customers.find((c) => c.customer_name === 'Acme Pvt Ltd');
ok(acmePrev && acmePrev.subtotal === 40000 + 15000 + 10000 + 12000, 'billing preview: one-time + monthly for Acme ' + acmePrev?.subtotal);
ok(!r.j.customers.some((c) => c.items.some((i) => i.kind === 'one_time' && c.customer_name === 'Sharma Jewellers')), 'already-billed one-time fee not repeated');
r = await call(mgr, 'POST', '/invoices/billing/generate', { period, customer_ids: [acme.id] });
ok(r.s === 201 && r.j.created.length === 1, 'generate invoice for one customer');
const invId = r.j.created[0].id;
r = await call(mgr, 'POST', '/invoices/billing/generate', { period, customer_ids: [acme.id] });
ok(r.j.created.length === 0, 'running billing again does not double-bill');
r = await call(mgr, 'GET', '/invoices/' + invId);
ok(r.j.status === 'Draft' && r.j.subtotal === 77000 && r.j.tax_amount === 13860 && r.j.total === 90860 && r.j.items.length === 4, 'invoice totals with 18% GST');
ok(/^INV-\d{4}-\d{4}$/.test(r.j.number), 'invoice number format ' + r.j.number);
ok((await call(acmeTok, 'GET', '/portal/invoices')).j.length === 0, 'drafts hidden from customer');
ok((await call(mgr, 'POST', `/invoices/${invId}/payments`, { amount: 100 })).s === 400, 'cannot pay a draft');
r = await call(mgr, 'PUT', '/invoices/' + invId, { items: [...r.j.items.map((i) => ({ ...i })), { description: 'Domain (1 year)', quantity: 1, rate: 1000 }] });
ok(r.s === 200 && r.j.subtotal === 78000, 'edit draft line items');
r = await call(mgr, 'POST', `/invoices/${invId}/send`);
ok(r.j.status === 'Sent', 'mark sent');
ok((await call(mgr, 'PUT', '/invoices/' + invId, { tax_rate: 0 })).s === 400, 'cannot change tax after sending');
ok((await call(mgr, 'DELETE', '/invoices/' + invId)).s === 400, 'cannot delete a sent invoice');
const total = r.j.total;
ok((await call(mgr, 'POST', `/invoices/${invId}/payments`, { amount: total + 1 })).s === 400, 'overpayment rejected');
r = await call(mgr, 'POST', `/invoices/${invId}/payments`, { amount: 50000, mode: 'UPI', reference: 'UTR1' });
ok(r.j.status === 'Partially paid' && r.j.balance === total - 50000, 'partial payment');
ok((await call(mgr, 'POST', `/invoices/${invId}/cancel`)).s === 400, 'cannot cancel with payments');
r = await call(mgr, 'POST', `/invoices/${invId}/payments`, { amount: total - 50000, mode: 'Bank transfer' });
ok(r.j.status === 'Paid' && r.j.balance === 0, 'fully paid');
r = await call(acmeTok, 'GET', '/portal/invoices');
ok(r.j.length === 1 && r.j[0].status === 'Paid', 'customer sees sent invoice');
r = await call(acmeTok, 'GET', '/portal/invoices/' + invId);
ok(r.j.items.length === 5 && r.j.payments.length === 2 && r.j.company.name, 'customer invoice detail');
const sharmaInv = (await call(client, 'GET', '/portal/invoices')).j;
ok(sharmaInv.length === 1 && (await call(client, 'GET', '/portal/invoices/' + invId)).s === 404, 'customer cannot open another customer\'s invoice');
ok((await call(rohan, 'DELETE', `/customers/${acme.id}/packages/${subs['SEO Starter'].id}`)).s === 400, 'cannot remove a billed package');
r = await call(mgr, 'POST', '/invoices', { customer_id: acme.id, items: [{ description: 'Extra landing page', rate: 5000, quantity: 2 }], tax_rate: 18 });
ok(r.s === 201 && r.j.total === 11800 && r.j.status === 'Draft', 'manual invoice');
ok((await call(mgr, 'POST', '/invoices', { customer_id: acme.id, items: [] })).s === 400, 'invoice needs items');
ok((await call(mgr, 'DELETE', '/invoices/' + r.j.id)).s === 200, 'delete draft');
r = await call(mgr, 'GET', '/invoices?status=overdue');
ok(r.j.length >= 1 && r.j.every((i) => i.is_overdue), 'overdue filter');
ok((await call(admin, 'DELETE', '/customers/' + acme.id)).s === 400, 'cannot delete a customer with invoices');

// ---------------- deactivate customer -> portal blocked ----------------
await call(rohan, 'PUT', '/customers/' + acme.id, { status: 'Inactive' });
ok((await call(acmeTok, 'GET', '/portal/overview')).s === 401, 'inactive customer blocked immediately');
ok(!(await login('amit@acme.example', 'Acme@12345')), 'inactive customer cannot log in');
await call(rohan, 'PUT', '/customers/' + acme.id, { status: 'Active' });
const portalUser = (await call(rohan, 'GET', '/customers/' + acme.id)).j.portal_users[0];
await call(rohan, 'PUT', `/customers/${acme.id}/portal-users/${portalUser.id}`, { password: 'NewPass@123' });
ok(await login('amit@acme.example', 'NewPass@123'), 'reset portal password');
ok((await call(mgr, 'PUT', '/users/' + portalUser.id, { role: 'admin' })).s === 404, 'customer login cannot be promoted through People');

// ---------------- public website enquiry ----------------
ok((await call(null, 'POST', '/public/leads', { name: 'Web', phone: '1' }, { 'x-lead-key': 'wrong' })).s === 401, 'enquiry with wrong key rejected');
ok((await call(null, 'POST', '/public/leads', { name: 'Web' }, { 'x-lead-key': 'testkey123' })).s === 400, 'enquiry needs phone or email');
r = await call(null, 'POST', '/public/leads', { name: 'Web Visitor', phone: '+91 91111 11111', service: 'Digital marketing', requirement: 'SEO please' }, { 'x-lead-key': 'testkey123' });
ok(r.s === 201, 'website enquiry creates lead');
ok((await call(mgr, 'GET', '/leads?q=Web Visitor')).j[0]?.owner_id === null, 'website lead is unassigned');

// ---------------- dashboard, performance, settings ----------------
r = await call(admin, 'GET', '/dashboard');
ok(r.s === 200 && r.j.money.mrr === 95000 + 27000 && r.j.money.overdue_count >= 1 && r.j.followups.length >= 1 && r.j.today.unassigned_leads >= 1, 'owner dashboard ' + JSON.stringify(r.j.money));
ok((await call(rohan, 'GET', '/dashboard')).s === 403, 'sales no dashboard');
r = await call(rohan, 'GET', '/performance/me');
ok(r.j.stats.new_customers >= 1 && r.j.stats.new_mrr >= 27000 && 'leads_open' in r.j.stats, 'sales performance includes leads, customers and new MRR');
ok((await call(mgr, 'PUT', '/settings/company', { name: 'X' })).s === 403, 'manager cannot change company settings');
r = await call(admin, 'PUT', '/settings/company', { name: 'Sprintofy Technologies', gstin: '27aaaaa0000a1z5', invoice_prefix: 'sp ', default_tax_rate: 18 });
ok(r.s === 200 && r.j.gstin === '27AAAAA0000A1Z5' && r.j.invoice_prefix === 'SP', 'super admin updates company settings');
r = await call(mgr, 'POST', '/invoices', { customer_id: metro.id, items: [{ description: 'Test', rate: 100 }] });
ok(r.j.number.startsWith('SP-'), 'new prefix used');

// ---------------- teams & tasks (earlier features) ----------------
r = await call(mgr, 'POST', '/teams', { name: 'QA squad', lead_id: uid('Sneha'), member_ids: [uid('Farhan')] });
ok(r.s === 201 && r.j.members.length === 2, 'create team (lead auto-added)');
r = await call(mgr, 'POST', '/tasks', { title: 'Regression', team_id: r.j.id, include_team_members: true, assignee_ids: [uid('Meera')] });
ok(r.j.assignees.length === 3, 'task to whole team + one more');
ok((await call(sneha, 'PUT', '/tasks/' + r.j.id, { title: 'hack' })).s === 403, 'assignee cannot edit title');
ok((await call(sneha, 'PUT', '/tasks/' + r.j.id, { status: 'Done' })).j.completed_at, 'assignee completes task');
ok((await call(rohan, 'POST', '/tasks', { title: 'x' })).s === 403, 'sales cannot create tasks');

// =============== v3: dynamic roles, per-person access, master lists, expenses, analytics, CORS ===============
// ---- roles ----
r = await call(mgr, 'GET', '/roles');
ok(r.s === 200 && r.j.roles.length === 6 && r.j.roles.some((x) => x.key === 'telecaller') && r.j.catalogue.length > 5, 'roles readable (incl. Telecaller)');
ok((await call(mgr, 'PUT', '/roles/sales', { permissions: [] })).s === 403, 'manager cannot edit roles');
ok((await call(mgr, 'POST', '/roles', { name: 'x' })).s === 403, 'manager cannot create roles');
r = await call(admin, 'POST', '/roles', { name: 'SEO Executive', description: 'SEO delivery', permissions: ['tasks.view.assigned', 'tasks.update.status', 'projects.view', 'customers.view.all'] });
ok(r.s === 201 && r.j.key === 'seo_executive', 'super admin creates a role');
ok((await call(admin, 'POST', '/roles', { name: 'seo executive' })).s === 400, 'duplicate role name');
ok((await call(admin, 'POST', '/roles', { name: 'Bad', permissions: ['launch.rockets'] })).s === 400, 'unknown permission rejected');
r = await call(admin, 'POST', '/users', { name: 'Seo Person', email: 'seo@sprintofy.test', role: 'seo_executive', password: 'Password1' });
ok(r.s === 201 && r.j.role_label === 'SEO Executive' && r.j.permissions.includes('projects.view'), 'user with custom role');
const seoId = r.j.id;
const seo = await login('seo@sprintofy.test', 'Password1');
ok((await call(seo, 'GET', '/projects')).s === 200 && (await call(seo, 'GET', '/leads')).s === 403, 'custom role access applied');
await call(admin, 'PUT', '/roles/seo_executive', { permissions: ['tasks.view.assigned', 'tasks.update.status', 'projects.view', 'customers.view.all', 'leads.view.own', 'leads.create'] });
ok((await call(seo, 'GET', '/leads')).s === 200, 'toggled permission applies immediately (same login)');
r = await call(admin, 'PUT', '/users/' + seoId, { revoked_permissions: ['projects.view'], extra_permissions: ['deals.create', 'deals.view.own'] });
ok(r.s === 200 && !r.j.permissions.includes('projects.view') && r.j.permissions.includes('deals.create'), 'per-person override saved');
ok((await call(seo, 'GET', '/projects')).s === 403, 'per-person removal applies');
ok((await call(seo, 'POST', '/deals', { title: 'SEO upsell', client_name: 'X', service: 'Digital marketing' })).s === 201, 'per-person extra applies');
ok((await call(seo, 'GET', '/auth/me')).j.user.permissions.includes('deals.create'), '/me returns effective permissions');
ok((await call(mgr, 'PUT', '/users/' + seoId, { extra_permissions: ['users.manage'] })).s === 403, 'manager cannot change individual access');
ok((await call(mgr, 'POST', '/users', { name: 'Boss', email: 'boss@x.test', role: 'admin', password: 'Password1' })).s === 403, 'manager cannot create super admin (no users.manage)');
await call(admin, 'PUT', '/roles/manager', { permissions: [...(await call(admin, 'GET', '/roles')).j.roles.find((x) => x.key === 'manager').permissions, 'users.manage'] });
ok((await call(mgr, 'POST', '/users', { name: 'Boss', email: 'boss@x.test', role: 'admin', password: 'Password1' })).s === 403, 'users.manage still cannot create a super admin');
ok((await call(mgr, 'POST', '/users', { name: 'New Ops', email: 'newops@x.test', role: 'operations', password: 'Password1' })).s === 201, 'manager with users.manage adds people');
ok((await call(admin, 'PUT', '/roles/admin', { permissions: [] })).s === 400, 'super admin role is locked');
ok((await call(admin, 'PUT', '/roles/customer', { permissions: ['deals.view.all'] })).s === 400, 'customer role is locked');
ok((await call(admin, 'DELETE', '/roles/sales')).s === 400, 'built-in role cannot be deleted');
ok((await call(admin, 'DELETE', '/roles/seo_executive')).s === 400, 'role in use cannot be deleted');
ok((await call(admin, 'POST', '/users', { name: 'X', email: 'x2@x.test', role: 'customer', password: 'Password1' })).s === 400, 'cannot create a staff user with the customer role');
const mgrPerms = (await call(admin, 'GET', '/roles')).j.roles.find((x) => x.key === 'manager').permissions;
await call(admin, 'PUT', '/roles/manager', { permissions: mgrPerms.filter((p) => p !== 'dashboard.view') });
ok((await call(mgr, 'GET', '/dashboard')).s === 403, 'switching off dashboard for managers works');
await call(admin, 'PUT', '/roles/manager', { permissions: mgrPerms });
ok((await call(mgr, 'GET', '/dashboard')).s === 200, 'and switching it back on');
r = await call(admin, 'POST', '/roles', { name: 'Temp role' });
ok((await call(admin, 'DELETE', '/roles/' + r.j.key)).s === 200, 'delete unused custom role');

// ---- master lists ----
r = await call(rohan, 'GET', '/lookups');
ok(r.s === 200 && r.j.lists.service.length === 4 && r.j.lists.expense_category.length > 5, 'lists readable by staff');
ok((await call(rohan, 'POST', '/lookups', { type: 'service', value: 'X' })).s === 403, 'sales cannot edit lists');
r = await call(admin, 'POST', '/lookups', { type: 'service', value: 'Branding' });
ok(r.s === 201, 'add a new service');
const branding = r.j;
ok((await call(admin, 'POST', '/lookups', { type: 'service', value: 'branding' })).s === 409, 'duplicate list value');
r = await call(admin, 'POST', '/packages', { name: 'Logo + Brand Kit', service: 'branding', billing_type: 'one_time', one_time_price: 25000 });
ok(r.s === 201 && r.j.service === 'Branding', 'package uses the new service (canonical spelling)');
const brandPkg = r.j;
ok((await call(admin, 'POST', '/packages', { name: 'Ghost', service: 'Astrology', billing_type: 'one_time', one_time_price: 1 })).s === 400, 'unknown service rejected');
await call(admin, 'PUT', '/lookups/' + branding.id, { value: 'Branding & Design' });
ok((await call(admin, 'GET', '/packages?all=1')).j.find((p) => p.id === brandPkg.id).service === 'Branding & Design', 'renaming a service updates existing records');
await call(admin, 'PUT', '/lookups/' + branding.id, { is_active: false });
ok((await call(admin, 'POST', '/packages', { name: 'Brand 2', service: 'Branding & Design', billing_type: 'one_time', one_time_price: 1 })).s === 400, 'inactive service cannot be used for new records');
ok((await call(admin, 'PUT', '/packages/' + brandPkg.id, { one_time_price: 30000 })).s === 200, 'existing records with an inactive service stay editable');
ok((await call(admin, 'DELETE', '/lookups/' + branding.id)).s === 400, 'used list value cannot be deleted');
r = await call(admin, 'POST', '/lookups', { type: 'lead_source', value: 'Temp source' });
ok((await call(admin, 'DELETE', '/lookups/' + r.j.id)).s === 200, 'unused list value deleted');
r = await call(mgr, 'POST', '/invoices', { customer_id: metro.id, items: [{ description: 'x', rate: 100 }] });
await call(mgr, 'POST', `/invoices/${r.j.id}/send`);
ok((await call(mgr, 'POST', `/invoices/${r.j.id}/payments`, { amount: 10, mode: 'Barter' })).s === 400, 'payment mode must be in the list');
ok((await call(mgr, 'POST', `/invoices/${r.j.id}/payments`, { amount: 10, mode: 'upi' })).s === 201, 'payment mode match is case-insensitive');

// ---- expenses ----
ok((await call(rohan, 'GET', '/expenses')).s === 403, 'sales cannot see expenses');
ok((await call(sneha, 'GET', '/expenses')).s === 403, 'operations cannot see expenses');
r = await call(mgr, 'POST', '/expenses', { expense_date: today, category: 'travel', description: 'Cab to client', amount: 850.5, gst_amount: 0, payment_mode: 'UPI' });
ok(r.s === 201 && r.j.category === 'Travel' && r.j.total === 850.5, 'add expense');
const exp = r.j;
ok((await call(mgr, 'POST', '/expenses', { expense_date: today, category: 'Yacht', amount: 1 })).s === 400, 'unknown expense category rejected');
ok((await call(mgr, 'POST', '/expenses', { expense_date: today, category: 'Travel', amount: 0 })).s === 400, 'zero expense rejected');
ok((await call(mgr, 'PUT', '/expenses/' + exp.id, { amount: 900 })).j.amount === 900, 'edit expense');
r = await call(mgr, 'GET', `/expenses?from=${today.slice(0, 8)}01&to=${today}`);
ok(r.j.rows.some((x) => x.id === exp.id) && r.j.totals.count === r.j.rows.length, 'expense list with totals');
r = await call(mgr, 'GET', '/expenses/recurring/preview?period=' + today.slice(0, 7));
ok(r.j.rows.length === 4, 'recurring costs due this month: ' + r.j.rows.length);
r = await call(mgr, 'POST', '/expenses/recurring/run', { period: today.slice(0, 7) });
ok(r.j.created === 4, 'record this month\'s recurring costs');
ok((await call(mgr, 'POST', '/expenses/recurring/run', { period: today.slice(0, 7) })).j.created === 0, 'recurring costs never recorded twice');
r = await call(mgr, 'POST', '/expenses/recurring', { name: 'Canva Pro', category: 'Software & tools', amount: 999, day_of_month: 3 });
ok(r.s === 201, 'add recurring cost');
ok((await call(mgr, 'DELETE', '/expenses/recurring/' + r.j.id)).s === 200, 'delete recurring cost');
ok((await call(mgr, 'DELETE', '/expenses/' + exp.id)).s === 200, 'delete expense');

// ---- CEO analytics ----
r = await call(admin, 'GET', `/analytics?from=${today.slice(0, 4)}-01-01&to=${today}`);
ok(r.s === 200 && r.j.months.length >= 6 && r.j.projection.length === 6, 'analytics loads');
const k = r.j.kpi;
ok(Math.abs(k.profit - (k.revenue - k.expenses)) < 0.01 && k.revenue > 0 && k.expenses > 0, `profit = revenue − expenses (${k.revenue} − ${k.expenses})`);
ok(r.j.trend.revenue.reduce((a, b) => a + b, 0) >= k.revenue - 0.01, 'trend covers the range');
ok(r.j.projection[0].recurring > 0 && r.j.projection[0].fixed_costs > 0, 'projection has recurring revenue and fixed costs');
ok(r.j.funnel.leads >= r.j.funnel.contacted && r.j.funnel.contacted >= r.j.funnel.qualified, 'funnel narrows');
r = await call(admin, 'GET', `/analytics?from=${today.slice(0, 4)}-01-01&to=${today}&service=Digital%20marketing`);
ok(r.j.kpi.expenses === null && r.j.kpi.profit === null && r.j.revenue_by_service.every((x) => x.label === 'Digital marketing'), 'service filter: revenue only, no company expenses');
r = await call(admin, 'GET', `/analytics?owner_id=${uid('Karan')}&from=${today.slice(0, 4)}-01-01&to=${today}`);
ok(r.j.sales_people.length === 1 && r.j.sales_people[0].label === 'Karan Malhotra', 'salesperson filter');
ok((await call(admin, 'GET', '/analytics?from=2026-12-01&to=2026-01-01')).s === 400, 'bad range rejected');
ok((await call(rohan, 'GET', '/analytics')).s === 403, 'sales cannot see CEO analytics');
const opsPerms = (await call(admin, 'GET', '/roles')).j.roles.find((x) => x.key === 'operations').permissions;
await call(admin, 'PUT', '/roles/operations', { permissions: [...opsPerms, 'dashboard.view'] });
r = await call(sneha, 'GET', '/analytics');
ok(r.s === 200 && r.j.kpi.revenue === null && r.j.projection.length === 0 && r.j.kpi.leads !== null, 'dashboard without finance hides money');
await call(admin, 'PUT', '/roles/operations', { permissions: opsPerms });

// ---- quotations ----
const addD = (n) => { const x = new Date(`${today}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
let qs_ = (await call(rohan, 'GET', '/quotes')).j;
ok(qs_.length >= 3 && qs_.every((q) => q.owner_id === uid('Rohan') || q.client_name === 'Acme Pvt Ltd'), 'sales sees only own quotations');
const allQ = (await call(mgr, 'GET', '/quotes')).j;
ok(allQ.length === 6, 'manager sees every quotation: ' + allQ.length);
ok((await call(sneha, 'GET', '/quotes')).s === 403, 'operations cannot see quotations');
const karanQ = allQ.find((q) => q.owner_name === 'Karan Malhotra');
ok((await call(rohan, 'GET', '/quotes/' + karanQ.id)).s === 404, 'sales cannot open another person\'s quotation');
ok((await call(rohan, 'POST', `/quotes/${karanQ.id}/send`)).s === 404, 'sales cannot send another person\'s quotation');
ok((await call(mgr, 'GET', '/quotes?status=expired')).j.some((q) => q.client_name === 'Bansal Dental' && q.is_expired), 'expired quotes listed as expired');
r = await call(rohan, 'POST', '/leads', { name: 'Quote Lead', company: 'Q Co', phone: '+91 91111 11111' });
const qLead = r.j;
ok((await call(rohan, 'POST', '/quotes', { lead_id: qLead.id, items: [] })).s === 400, 'quotation needs items');
ok((await call(rohan, 'POST', '/quotes', { items: [{ description: 'X', rate: 1 }] })).s === 400, 'quotation needs a customer or lead');
ok((await call(rohan, 'POST', '/quotes', { lead_id: karansLead.id, items: [{ description: 'X', rate: 1 }] })).s === 404, 'sales cannot quote another person\'s lead');
ok((await call(rohan, 'POST', '/quotes', { lead_id: qLead.id, owner_id: uid('Karan'), items: [{ description: 'X', rate: 1 }] })).s === 403, 'sales cannot give a quote to someone else');
ok((await call(rohan, 'POST', '/quotes', { lead_id: qLead.id, issue_date: today, valid_until: addD(-1), items: [{ description: 'X', rate: 1 }] })).s === 400, 'valid until before quote date rejected');
r = await call(rohan, 'POST', '/quotes', { lead_id: qLead.id, title: 'Website + SEO', discount_pct: 10, items: [
  { description: 'Business website', rate: 40000, kind: 'one_time', package_id: pk['Business Website'].id },
  { description: 'SEO Starter', rate: 15000, kind: 'monthly', package_id: pk['SEO Starter'].id },
] });
const nq = r.j;
ok(r.s === 201 && nq.status === 'Draft' && nq.client_name === 'Q Co' && nq.contact_name === 'Quote Lead' && /^QT-\d{4}-\d{4}$/.test(nq.number), 'sales drafts a quotation for own lead');
ok(nq.subtotal === 55000 && nq.discount_amount === 5500 && nq.tax_amount === 8910 && nq.total === 58410 && nq.one_time_total === 36000 && nq.monthly_total === 13500,
  `quote totals with discount and GST: ${nq.subtotal}/${nq.discount_amount}/${nq.tax_amount}/${nq.total}/${nq.one_time_total}/${nq.monthly_total}`);
ok(nq.valid_until === addD(15) && nq.terms.length > 10 && nq.tax_rate === 18, 'defaults: valid 15 days, terms and GST from settings');
r = await call(rohan, 'PUT', '/quotes/' + nq.id, { items: [...nq.items.map((i) => ({ description: i.description, rate: i.rate, kind: i.kind, package_id: i.package_id })), { description: 'Logo', rate: 5000 }] });
ok(r.s === 200 && r.j.items.length === 3 && r.j.subtotal === 60000, 'draft items editable');
ok((await call(sneha, 'POST', '/quotes', { lead_id: qLead.id, items: [{ description: 'X', rate: 1 }] })).s === 403, 'operations cannot create quotations');
r = await call(rohan, 'POST', `/quotes/${nq.id}/send`);
ok(r.s === 200 && r.j.status === 'Sent' && r.j.sent_at, 'quotation sent');
ok((await call(rohan, 'PUT', '/quotes/' + nq.id, { items: [{ description: 'Y', rate: 1 }] })).s === 400, 'sent quotation items locked');
ok((await call(rohan, 'PUT', '/quotes/' + nq.id, { valid_until: addD(30) })).j.valid_until === addD(30), 'validity can be extended after sending');
ok((await call(rohan, 'DELETE', '/quotes/' + nq.id)).s === 400, 'sent quotation cannot be deleted');
r = await call(rohan, 'POST', `/quotes/${nq.id}/respond`, { status: 'Accepted', note: 'Confirmed on call' });
ok(r.s === 200 && r.j.status === 'Accepted' && r.j.responded_by.includes('Rohan'), 'staff record acceptance');
ok((await call(rohan, 'POST', `/quotes/${nq.id}/respond`, { status: 'Rejected' })).s === 400, 'cannot answer twice');
ok((await call(rohan, 'POST', `/quotes/${nq.id}/draft`)).s === 400, 'accepted quote cannot go back to draft');
ok((await call(rohan, 'POST', `/quotes/${nq.id}/convert`, {})).s === 403, 'sales without invoice rights cannot convert');
r = await call(mgr, 'POST', `/quotes/${nq.id}/convert`, {});
ok(r.s === 400 && /lead/i.test(r.j.error), 'lead-only quote must become a customer before invoicing');
r = await call(rohan, 'POST', '/customers', { name: 'Q Co', phone: '+91 91111 11111', lead_id: qLead.id });
ok(r.s === 201 && (await call(rohan, 'GET', '/quotes/' + nq.id)).j.customer_id === r.j.id, 'converting the lead moves its quotes to the customer');
const qco = r.j;
r = await call(mgr, 'POST', `/quotes/${nq.id}/convert`, { add_packages: true, start_date: today });
ok(r.s === 201 && r.j.invoice_number && r.j.packages_added === 2, 'accepted quote → invoice + packages');
const qInv = (await call(mgr, 'GET', '/invoices/' + r.j.invoice_id)).j;
ok(qInv.status === 'Draft' && qInv.total === 63720 && qInv.items.length === 3, 'invoice matches quote (discounted, GST): ' + qInv.total);
const qcoDetail = (await call(mgr, 'GET', '/customers/' + qco.id)).j;
const seoSub = qcoDetail.subscriptions.find((s) => s.name === 'SEO Starter');
ok(seoSub && seoSub.monthly_price === 13500 && seoSub.billing_type === 'monthly', 'package added at discounted monthly price');
const prev = (await call(mgr, 'GET', `/invoices/billing/preview?period=${today.slice(0, 7)}`)).j;
ok(!prev.customers.some((c) => c.customer_id === qco.id), 'first month already invoiced from the quote, not billed twice');
ok((await call(mgr, 'POST', `/quotes/${nq.id}/convert`, {})).s === 400, 'quote cannot be invoiced twice');
r = await call(rohan, 'POST', `/quotes/${nq.id}/duplicate`);
ok(r.s === 201 && r.j.status === 'Draft' && r.j.number !== nq.number && r.j.items.length === 3, 'duplicate makes a new draft');
ok((await call(rohan, 'DELETE', '/quotes/' + r.j.id)).s === 200, 'draft deleted');
// deal moves to "Proposal sent" when its quote is sent
const greenDeal = (await call(rohan, 'GET', '/deals')).j.find((x) => x.title.startsWith('GreenLeaf'));
const glLead = allLeads.find((l) => l.company === 'GreenLeaf Organics');
r = await call(rohan, 'POST', '/quotes', { lead_id: glLead.id, deal_id: greenDeal.id, items: [{ description: 'Store', rate: 100000 }] });
await call(rohan, 'POST', `/quotes/${r.j.id}/send`);
ok((await call(rohan, 'GET', '/deals/' + greenDeal.id)).j.stage === 'Proposal sent', 'sending a quote moves the deal to Proposal sent');
// customer portal
const pq = (await call(client, 'GET', '/portal/quotes')).j;
ok(pq.length === 1 && pq[0].client_name === 'Sharma Jewellers' && pq[0].status === 'Sent', 'customer sees only their sent quotations');
ok((await call(client, 'GET', '/portal/quotes/' + karanQ.id)).s === 404, 'customer cannot open another customer\'s quotation');
ok((await call(client, 'GET', '/portal/overview')).j.quotes_pending === 1, 'portal overview counts quotes awaiting reply');
r = await call(client, 'GET', '/portal/quotes/' + pq[0].id);
ok(r.j.items.length === 2 && !('notes' in r.j) && !('owner_id' in r.j), 'portal quote hides internal fields');
r = await call(client, 'POST', `/portal/quotes/${pq[0].id}/respond`, { status: 'Accepted', note: 'Go ahead' });
ok(r.s === 200 && r.j.status === 'Accepted', 'customer accepts in the portal');
ok((await call(client, 'POST', `/portal/quotes/${pq[0].id}/respond`, { status: 'Rejected' })).s === 400, 'customer cannot answer twice');
r = await call(mgr, 'GET', '/quotes/' + pq[0].id);
ok(r.j.status === 'Accepted' && r.j.responded_by === 'Rakesh Sharma' && r.j.response_note === 'Go ahead', 'staff see who accepted');
const sharma = allCust.find((c) => c.name === 'Sharma Jewellers');
ok((await call(mgr, 'GET', '/customers/' + sharma.id)).j.activity.some((a) => a.body.includes('accepted by Rakesh Sharma')), 'acceptance logged on the customer');
ok((await call(client, 'GET', '/quotes')).s === 403, 'customer cannot use staff quotation API');
ok((await call(mgr, 'GET', '/dashboard')).j.quotes.to_invoice >= 2, 'dashboard counts accepted quotes to invoice');
await call(admin, 'PUT', '/settings/company', { name: 'Sprintofy', quote_prefix: 'est' });
r = await call(mgr, 'POST', '/quotes', { customer_id: sharma.id, items: [{ description: 'X', rate: 100 }] });
ok(r.j.number.startsWith('EST-'), 'quotation prefix from settings');
await call(admin, 'PUT', '/settings/company', { name: 'Sprintofy', quote_prefix: 'QT' });

// ---- telecalling & meetings ----
{
  const pooja = await login('pooja@demo.sprintofy.local');
  const imran = await login('imran@demo.sprintofy.local');
  ok(pooja && imran, 'telecaller logins work');
  const at = (off, hm) => { const x = new Date(`${today}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + off); return `${x.toISOString().slice(0, 10)}T${hm}:00+05:30`; };
  let q = (await call(pooja, 'GET', '/calls/queue?tab=due')).j;
  ok(q.rows.length >= 2 && q.rows.length + q.counts.later === 4 && q.rows.every((l) => !l.callback_at || new Date(l.callback_at) <= new Date()) && q.counts.new === 2 && q.counts.pool >= 7,
    `telecaller queue: due ${q.rows.length}, later ${q.counts.later}, new ${q.counts.new}, pool ${q.counts.pool}`);
  const pool0 = q.counts.pool;
  ok(q.rows.every((l) => l.telecaller_name === 'Pooja Patil'), 'queue shows only own leads');
  ok((await call(pooja, 'GET', '/leads')).s === 403 && (await call(pooja, 'GET', '/deals')).s === 403 && (await call(pooja, 'GET', '/quotes')).s === 403 && (await call(pooja, 'GET', '/invoices')).s === 403, 'telecaller has no access to leads/deals/quotes/invoices pages');
  ok((await call(rohan, 'GET', '/calls/queue')).s === 403, 'sales has no call desk');
  const imranLead = (await call(imran, 'GET', '/calls/queue?tab=all')).j.rows[0];
  ok((await call(pooja, 'GET', '/calls/leads/' + imranLead.id)).s === 404, 'telecaller cannot open another telecaller\'s lead');
  ok((await call(pooja, 'POST', '/calls', { lead_id: imranLead.id, outcome: 'No answer' })).s === 404, 'telecaller cannot log a call on another telecaller\'s lead');
  const poolRows = (await call(pooja, 'GET', '/calls/queue?tab=pool')).j.rows;
  ok((await call(pooja, 'GET', '/calls/leads/' + poolRows[0].id)).s === 200, 'telecaller can open a pool lead');
  r = await call(pooja, 'POST', '/calls/claim', { count: 2 });
  ok(r.j.claimed === 2 && (await call(pooja, 'GET', '/calls/queue?tab=new')).j.counts.pool === pool0 - 2, 'telecaller takes 2 leads from the pool');
  // unanswered call → automatic call-back
  const newLead = (await call(pooja, 'GET', '/calls/queue?tab=new')).j.rows[0];
  r = await call(pooja, 'POST', '/calls', { lead_id: newLead.id, outcome: 'No answer', duration_sec: 0 });
  const cb = new Date(r.j.lead.callback_at).getTime() - Date.now();
  ok(r.s === 201 && r.j.lead.call_attempts === 1 && r.j.lead.status === 'Contacted' && cb > 2.9 * 3600e3 && cb < 3.1 * 3600e3, 'no answer → call-back in 3 hours');
  ok((await call(pooja, 'GET', '/calls/queue?tab=later')).j.rows.some((l) => l.id === newLead.id), 'lead moves to later call-backs');
  ok((await call(pooja, 'POST', '/calls', { lead_id: newLead.id, outcome: 'Call back' })).s === 400, 'call back needs a time');
  ok((await call(pooja, 'POST', '/calls', { lead_id: newLead.id, outcome: 'Call back', callback_at: at(-1, '10:00') })).s === 400, 'call-back time in the past rejected');
  ok((await call(pooja, 'POST', '/calls', { lead_id: newLead.id, outcome: 'Call back', callback_at: '2026-01-01 10:00' })).s === 400, 'call-back time needs a time zone');
  r = await call(pooja, 'POST', '/calls', { lead_id: newLead.id, outcome: 'Call back', callback_at: at(2, '18:00'), notes: 'Call after 6', duration_sec: 75 });
  ok(r.s === 201 && r.j.lead.status === 'Follow-up' && r.j.lead.next_follow_up === at(2, '00:00').slice(0, 10), 'call back scheduled, follow-up date set');
  // book a meeting for sales
  const people = (await call(pooja, 'GET', '/meetings/people')).j;
  ok(people.sales.some((u) => u.name === 'Rohan Mehta') && !people.sales.some((u) => u.name === 'Pooja Patil') && !people.sales.some((u) => u.name === 'Sneha Kulkarni'), 'salesperson list excludes telecallers and delivery');
  ok((await call(pooja, 'GET', `/meetings/availability?user_id=${uid('Rohan')}&date=${at(1, '00:00').slice(0, 10)}`)).j.length === 1, 'availability shows Rohan\'s meeting tomorrow');
  const bookLead = (await call(pooja, 'GET', '/calls/queue?tab=new')).j.rows[0];
  const mtg = { assigned_to: uid('Rohan'), starts_at: at(1, '11:30'), duration_min: 60, mode: 'Client visit', location: 'Their office', brief: 'Wants website' };
  r = await call(pooja, 'POST', '/calls', { lead_id: bookLead.id, outcome: 'Meeting booked', meeting: mtg });
  ok(r.s === 409 && /already has a meeting/.test(r.j.error), 'clash with another meeting is caught');
  ok((await call(pooja, 'POST', '/calls', { lead_id: bookLead.id, outcome: 'Meeting booked', meeting: { ...mtg, assigned_to: uid('Imran') } })).s === 400, 'cannot book a meeting with a telecaller');
  ok((await call(pooja, 'POST', '/calls', { lead_id: bookLead.id, outcome: 'Meeting booked', meeting: { ...mtg, starts_at: at(-1, '11:00') } })).s === 400, 'meeting in the past rejected');
  r = await call(pooja, 'POST', '/calls', { lead_id: bookLead.id, outcome: 'Meeting booked', notes: 'Hot lead', duration_sec: 200, meeting: { ...mtg, starts_at: at(1, '15:00') } });
  ok(r.s === 201 && r.j.meeting_id && r.j.lead.status === 'Meeting booked' && r.j.lead.owner_name === 'Rohan Mehta', 'meeting booked, lead handed to salesperson');
  const newMeeting = r.j.meeting_id;
  ok((await call(rohan, 'GET', '/leads')).j.some((l) => l.id === bookLead.id && l.telecaller_name === 'Pooja Patil'), 'salesperson now sees the lead (and who called it)');
  ok((await call(rohan, 'GET', '/meetings?view=upcoming')).j.some((m) => m.id === newMeeting && m.booked_by_name === 'Pooja Patil' && m.brief === 'Wants website'), 'meeting on salesperson\'s calendar with the brief');
  ok((await call(karan, 'GET', '/meetings/' + newMeeting)).s === 404, 'other salesperson cannot see it');
  ok((await call(pooja, 'GET', '/meetings')).j.some((m) => m.id === newMeeting), 'telecaller sees meetings they booked');
  ok((await call(pooja, 'GET', '/calls/queue?tab=due')).j.today.meetings >= 1, 'today stats count meetings booked');
  // reschedule
  r = await call(rohan, 'PUT', '/meetings/' + newMeeting, { starts_at: at(2, '12:00') });
  ok(r.s === 200 && r.j.reschedules === 1, 'salesperson reschedules');
  ok((await call(rohan, 'PUT', '/meetings/' + newMeeting, { starts_at: at(1, '11:15') })).s === 409, 'reschedule onto a clash is caught');
  ok((await call(rohan, 'POST', `/meetings/${newMeeting}/outcome`, { status: 'Done', outcome: 'x' })).s === 400, 'cannot mark a future meeting done');
  // past meeting awaiting outcome (seeded Kapoor Fitness)
  const pend = (await call(rohan, 'GET', '/meetings?view=pending')).j[0];
  ok(pend && pend.client_name === 'Kapoor Fitness', 'meeting awaiting outcome listed');
  ok((await call(imran, 'POST', `/meetings/${pend.id}/outcome`, { status: 'Done', outcome: 'ok' })).s === 403, 'telecaller cannot mark the meeting done');
  ok((await call(rohan, 'POST', `/meetings/${pend.id}/outcome`, { status: 'Done' })).s === 400, 'done needs notes');
  r = await call(rohan, 'POST', `/meetings/${pend.id}/outcome`, { status: 'Done', outcome: 'Wants 3-month trial; send quote', next_follow_up: at(2, '00:00').slice(0, 10) });
  ok(r.s === 200 && r.j.status === 'Done' && r.j.lead_status === 'Qualified', 'meeting done → lead qualified');
  ok((await call(rohan, 'POST', `/meetings/${pend.id}/outcome`, { status: 'No-show' })).s === 400, 'outcome cannot be recorded twice');
  // telecaller cancels → lead back in their queue
  r = await call(pooja, 'POST', `/meetings/${newMeeting}/outcome`, { status: 'Cancelled', outcome: 'Client travelling' });
  ok(r.s === 200 && r.j.status === 'Cancelled', 'booker can cancel');
  ok((await call(pooja, 'GET', '/calls/queue?tab=due')).j.rows.some((l) => l.id === bookLead.id && l.status === 'Follow-up'), 'cancelled meeting puts the lead back in the call queue');
  // sales books for themselves only
  const rl = (await call(rohan, 'GET', '/leads?status=open')).j[0];
  ok((await call(rohan, 'POST', '/meetings', { lead_id: rl.id, assigned_to: uid('Karan'), starts_at: at(3, '10:00') })).s === 403, 'sales cannot book for someone else');
  r = await call(rohan, 'POST', '/meetings', { lead_id: rl.id, assigned_to: uid('Rohan'), starts_at: at(3, '10:00'), mode: 'Video call', handover: false });
  ok(r.s === 201 && r.j.assigned_name === 'Rohan Mehta', 'sales books own meeting');
  // closing leads
  const q2 = (await call(pooja, 'GET', '/calls/queue?tab=new')).j.rows;
  ok((await call(pooja, 'POST', '/calls', { lead_id: q2[0].id, outcome: 'Not interested', close: true })).s === 400, 'closing needs a reason');
  r = await call(pooja, 'POST', '/calls', { lead_id: q2[0].id, outcome: 'Not interested', close: true, lost_reason: 'Budget' });
  ok(r.s === 201 && r.j.lead.status === 'Lost' && r.j.lead.lost_reason === 'Budget' && !r.j.lead.callback_at, 'not interested closes the lead');
  ok((await call(pooja, 'POST', '/calls', { lead_id: q2[0].id, outcome: 'No answer' })).s === 400, 'no calls on a closed lead');
  // pool calling takes the lead
  const pl = (await call(pooja, 'GET', '/calls/queue?tab=pool')).j.rows[0];
  r = await call(pooja, 'POST', '/calls', { lead_id: pl.id, outcome: 'Wrong number', close: true });
  ok(r.j.lead.telecaller_name === 'Pooja Patil' && r.j.lead.status === 'Lost' && r.j.lead.lost_reason === 'Wrong number', 'calling a pool lead takes it; wrong number closes it');
  // add lead, duplicates
  ok((await call(pooja, 'POST', '/calls/leads', { name: 'Dup', phone: '9850052001' })).s === 400, 'duplicate phone number blocked');
  r = await call(pooja, 'POST', '/calls/leads', { name: 'Walk-in caller', phone: '+91 90000 11122', service: 'Website development' });
  ok(r.s === 201 && r.j.telecaller_name === 'Pooja Patil' && r.j.source === 'Inbound call', 'telecaller adds an inbound lead to own queue');
  ok((await call(pooja, 'PUT', '/calls/leads/' + r.j.id, { company: 'Walk-in Co', requirement: 'Website' })).j.company === 'Walk-in Co', 'telecaller edits lead details');
  // import + distribute (manager)
  ok((await call(pooja, 'POST', '/calls/import', { rows: [{ name: 'A', phone: '9000000001' }] })).s === 403, 'telecaller cannot import lists');
  r = await call(mgr, 'POST', '/calls/import', { source: 'Expo 2026', telecaller_ids: [uid('Imran')], rows: [
    { name: 'Import One', phone: '+91 90000 22201', company: 'One Co', city: 'Pune' }, { name: 'Dup', phone: '98500 52001' }, { name: 'No phone' }, { name: 'Import Two', phone: '9000022202' },
  ] });
  ok(r.s === 201 && r.j.created === 2 && r.j.duplicates === 1 && r.j.invalid === 1, `import: ${JSON.stringify(r.j)}`);
  ok((await call(imran, 'GET', '/calls/queue?tab=new')).j.rows.some((l) => l.name === 'Import One' && l.source === 'Expo 2026'), 'imported leads land in the telecaller\'s queue');
  ok((await call(rohan, 'POST', '/calls/distribute', { telecaller_ids: [uid('Pooja')] })).s === 403, 'sales cannot distribute');
  r = await call(mgr, 'POST', '/calls/distribute', { telecaller_ids: [uid('Pooja'), uid('Imran')] });
  ok(r.s === 200 && r.j.assigned >= 3 && (await call(mgr, 'GET', '/calls/queue?tab=pool')).j.rows.length === 0, 'manager distributes the pool');
  ok((await call(mgr, 'POST', '/calls/distribute', { telecaller_ids: [uid('Rohan')] })).s === 400, 'cannot distribute to a non-telecaller');
  // lead form assignment
  const lf = allLeads.find((l) => l.owner_id === uid('Rohan') && !l.telecaller_id && !['Converted', 'Lost'].includes(l.status));
  ok((await call(rohan, 'PUT', '/leads/' + lf.id, { telecaller_id: uid('Pooja') })).s === 403, 'sales cannot assign telecallers');
  r = await call(rohan, 'PUT', '/leads/' + lf.id, { name: lf.name, telecaller_id: null });
  ok(r.s === 200, 'unchanged telecaller field is fine for sales: ' + JSON.stringify(r.j).slice(0, 120));
  r = await call(mgr, 'PUT', '/leads/' + lf.id, { telecaller_id: uid('Pooja') });
  ok(r.s === 200 && r.j.telecaller_name === 'Pooja Patil', 'manager gives a lead to a telecaller');
  // reports
  ok((await call(pooja, 'GET', '/calls/report')).s === 403, 'telecaller cannot see the team report');
  r = await call(mgr, 'GET', '/calls/report');
  const pr = r.j.rows.find((x) => x.name === 'Pooja Patil');
  ok(r.s === 200 && pr.calls >= 8 && pr.booked >= 1 && r.j.daily.length >= 1 && r.j.outcomes.length >= 3, 'telecalling report per telecaller');
  ok((await call(mgr, 'GET', '/calls?outcome=Meeting%20booked')).j.every((c) => c.outcome === 'Meeting booked'), 'call log filter');
  ok((await call(pooja, 'GET', '/calls')).j.every((c) => c.user_name === 'Pooja Patil'), 'telecaller sees only own call log');
  ok(Array.isArray((await call(mgr, 'GET', '/dashboard')).j.meetings_today), 'dashboard lists today\'s meetings');
  // access toggle: switch the call desk off for one person
  await call(admin, 'PUT', `/users/${uid('Imran')}`, { extra_permissions: [], revoked_permissions: ['calls.make'] });
  ok((await call(imran, 'GET', '/calls/queue')).s === 403, 'switching off calls.make removes the call desk');
  await call(admin, 'PUT', `/users/${uid('Imran')}`, { extra_permissions: [], revoked_permissions: [] });
}

// ---- passwords ----
ok((await call(admin, 'POST', '/users', { name: 'Weak', email: 'weak@x.test', role: 'sales', password: 'password' })).s === 400, 'password without numbers rejected');
ok((await call(admin, 'POST', '/users', { name: 'Weak', email: 'weak@x.test', role: 'sales', password: '12345678' })).s === 400, 'password without letters rejected');
r = await call(admin, 'POST', '/users', { name: 'Temp Pw', email: 'temp@x.test', role: 'sales', password: 'Temp1234' });
const tempTok = await login('temp@x.test', 'Temp1234');
ok((await call(tempTok, 'GET', '/auth/me')).j.user.must_change_password === true, 'new person must change temporary password');
ok((await call(tempTok, 'POST', '/auth/password', { current_password: 'Temp1234', new_password: 'Temp1234' })).s === 400, 'new password must differ');
ok((await call(tempTok, 'POST', '/auth/password', { current_password: 'Temp1234', new_password: 'Mine5678' })).s === 200, 'person sets own password');
ok((await call(tempTok, 'GET', '/auth/me')).j.user.must_change_password === false, 'flag cleared after change');
await call(admin, 'POST', `/users/${r.j.id}/password`, { password: 'Reset1234' });
ok((await call(await login('temp@x.test', 'Reset1234'), 'GET', '/auth/me')).j.user.must_change_password === true, 'admin reset requires change again');
ok((await call(admin, 'GET', '/auth/me')).j.user.must_change_password === false, 'super admin from setup script is not forced');

// ---- CORS for the Android app ----
let cr = await fetch(B + '/deals', { method: 'OPTIONS', headers: { Origin: 'https://localhost', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' } });
ok(cr.status === 204 && cr.headers.get('access-control-allow-origin') === 'https://localhost', 'app origin allowed');
cr = await fetch(B + '/deals', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
ok(!cr.headers.get('access-control-allow-origin'), 'other origins not allowed');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
