// Delivery calendar. Same setup as api.test.mjs (fresh database with demo data + admin, API on :4100, OTP_ENABLED=false):
//   node tests/delivery.test.mjs
const B = process.env.API || 'http://localhost:4100/api';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
async function call(tok, method, path, body) {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { s: r.status, j };
}
const login = async (e, p = 'Demo@12345') => (await call(null, 'POST', '/auth/login', { email: e, password: p })).j?.token;
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const add = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const EVERY = [1, 2, 3, 4, 5, 6, 7];

const admin = await login('admin@sprintofy.test', 'Admin@12345');
const mgr = await login('priya@demo.sprintofy.local');
const meera = await login('meera@demo.sprintofy.local');
const arjun = await login('arjun@demo.sprintofy.local');
const client = await login('client@sharma.demo.sprintofy.local');
ok(admin && mgr && meera && arjun && client, 'all logins work');

const users = (await call(mgr, 'GET', '/users')).j;
const meeraId = users.find((u) => u.name.startsWith('Meera')).id;
const customers = (await call(mgr, 'GET', '/customers')).j;
const sharma = customers.find((c) => c.name === 'Sharma Jewellers');

// A package with daily, weekly and monthly work, given to Sharma Jewellers.
const lines = [
  { title: 'Reel', frequency: 'daily', quantity: 2, weekdays: EVERY },
  { title: 'Post', frequency: 'weekly', quantity: 3 },
  { title: 'Report', frequency: 'monthly', quantity: 1 },
];
const body = { name: 'Social Test', service: 'Digital marketing', billing_type: 'monthly', monthly_price: 1000, deliverables: lines };
ok((await call(admin, 'POST', '/packages', { ...body, deliverables: [{ title: '', frequency: 'daily', quantity: 1 }] })).s === 400, 'blank line rejected');
const pkg = (await call(admin, 'POST', '/packages', body)).j;
ok(pkg.deliverables?.length === 3, 'package saved with delivery lines');
ok((await call(mgr, 'POST', `/customers/${sharma.id}/packages`, { package_id: pkg.id })).s === 201, 'package added to customer');
const sub = (await call(mgr, 'GET', `/customers/${sharma.id}`)).j.subscriptions.find((s) => s.package_id === pkg.id);

const plan = (await call(mgr, 'GET', `/delivery/plan/${sub.id}`)).j;
ok(plan.lines.length === 3 && plan.people.length, 'plan lists the lines');
ok((await call(meera, 'GET', `/delivery/plan/${sub.id}`)).s === 403, 'team member cannot plan');
const reelLine = plan.lines.find((l) => l.title === 'Reel');
ok((await call(mgr, 'PUT', `/delivery/plan/${sub.id}`, { lines: plan.lines.map((l) => ({ deliverable_id: l.deliverable_id, assignee_id: meeraId })) })).s === 200, 'work assigned');

const day = async (tok, from = today, to = from) => (await call(tok, 'GET', `/delivery?from=${from}&to=${to}`)).j;
const mine = (r) => r.items.filter((i) => i.package_name === 'Social Test');
let r = await day(meera);
ok(mine(r).filter((i) => i.frequency === 'daily').length === 2, 'two reels today');
ok(mine(r).filter((i) => i.frequency === 'weekly').length === 3, 'three posts this week');
ok(mine(r).filter((i) => i.frequency === 'monthly').length === 1, 'one report this month');
ok(mine(await day(meera)).length === 6, 'opening again does not duplicate');
ok(mine(await day(arjun)).length === 0, 'others do not see it');
ok(mine(await day(meera, today, add(today, 6))).filter((i) => i.frequency === 'daily').length === 14, 'a week has 14 reels');
ok((await call(meera, 'GET', `/delivery?from=${today}&to=${add(today, 90)}`)).s === 400, 'range is limited');

const reel = mine(r).find((i) => i.title === 'Reel');
const step = (tok, status, note, id = reel.id) => call(tok, 'POST', `/delivery/${id}/status`, { status, note });
ok((await step(meera, 'posted')).s === 400, 'cannot post before approval');
ok((await step(arjun, 'created')).s === 404, 'cannot touch other people\'s work');
ok((await step(meera, 'created')).j.status === 'created', 'marked created');
ok((await step(meera, 'approved')).s === 403, 'creator role cannot approve');
ok((await step(mgr, 'rejected')).s === 400, 'not approved needs a reason');
ok((await step(mgr, 'rejected', 'Fix the music')).j.status === 'rejected', 'marked not approved');
ok((await step(meera, 'created')).j.status === 'created', 'created again');
ok((await step(mgr, 'approved')).j.status === 'approved', 'approved');
const posted = (await step(meera, 'posted')).j;
ok(posted.status === 'posted' && posted.posted_by_name?.startsWith('Meera'), 'posted closes it');
ok((await step(meera, 'created')).s === 403, 'closed work stays closed for the team');

const portal = await call(client, 'GET', `/portal/delivery?from=${today}&to=${today}`);
ok(portal.s === 200 && portal.j.items.some((i) => i.id === reel.id && i.status === 'posted'), 'customer sees progress');
ok(!('assignee_name' in portal.j.items[0]) && !('note' in portal.j.items[0]), 'customer sees no staff names or notes');
ok((await call(client, 'GET', `/delivery?from=${today}&to=${today}`)).s === 403, 'customer cannot use the staff calendar');

// Reducing the quantity drops untouched work only; removing a line keeps what was done.
const ids = Object.fromEntries(pkg.deliverables.map((d) => [d.title, d.id]));
await call(admin, 'PUT', `/packages/${pkg.id}`, { deliverables: [{ ...lines[0], id: ids.Reel, quantity: 1 }, { ...lines[1], id: ids.Post, quantity: 4 }] });
r = await day(mgr);
const left = mine(r);
ok(left.filter((i) => i.title === 'Reel').length === 1 && left.find((i) => i.title === 'Reel').status === 'posted', 'posted reel survives a smaller quantity');
ok(left.filter((i) => i.title === 'Post').length === 4, 'extra post added');
ok(left.filter((i) => i.title === 'Report').length === 0, 'removed line has no pending work');
ok(reelLine.deliverable_id === ids.Reel, 'line keeps its identity');

// Pausing removes open work and keeps finished work.
await call(mgr, 'PUT', `/customers/${sharma.id}/packages/${sub.id}`, { status: 'Paused' });
const paused = mine(await day(mgr));
ok(paused.length === 1 && paused[0].status === 'posted', 'paused: only finished work remains');
await call(mgr, 'PUT', `/customers/${sharma.id}/packages/${sub.id}`, { status: 'Active' });
ok(mine(await day(mgr)).length === 5, 'resumed: work comes back');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
