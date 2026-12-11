// Workload and handover. Same setup as api.test.mjs (fresh database with demo data + admin, API on :4100, OTP_ENABLED=false):
//   node tests/work.test.mjs
const B = process.env.API || 'http://localhost:4100/api';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
async function call(tok, method, path, body) {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { s: r.status, j };
}
const login = async (e, p = 'Demo@12345') => (await call(null, 'POST', '/auth/login', { email: e, password: p })).j?.token;

const admin = await login('admin@sprintofy.test', 'Admin@12345');
const mgr = await login('priya@demo.sprintofy.local');
const meera = await login('meera@demo.sprintofy.local');
ok(admin && mgr && meera, 'all logins work');
const users = (await call(mgr, 'GET', '/users')).j;
const uid = (n) => users.find((u) => u.name.startsWith(n)).id;
const [meeraId, divyaId, rohanId, karanId, arjunId] = ['Meera', 'Divya', 'Rohan', 'Karan', 'Arjun'].map(uid);

const team = async () => (await call(mgr, 'GET', '/work/team')).j;
const of = (t, id) => t.people.find((p) => p.id === id);
const agenda = async (tok, id = '') => (await call(tok, 'GET', `/work/agenda${id ? `?user_id=${id}` : ''}`)).j;

ok((await call(meera, 'GET', '/work/team')).s === 403, 'team member cannot see workload');
ok((await call(meera, 'GET', `/work/agenda?user_id=${divyaId}`)).s === 403, 'cannot read another person\'s day');
const day = await agenda(meera);
ok(day.items.length && day.items.every((i) => i.user_id === meeraId), 'my day lists only my work');
ok(day.items.every((i, n) => !n || !i.due || day.items[n - 1].due <= i.due), 'my day is ordered by date');
ok((await call(mgr, 'GET', '/work/load')).j.some((x) => x.user_id === meeraId && x.due_week > 0), 'load counts per person');

let t = await team();
const before = of(t, meeraId).open;
ok(before.tasks > 0 && before.delivery > 0, 'Meera has open work');

// Move one picked item.
const one = day.items.find((i) => i.kind === 'delivery');
let r = await call(mgr, 'POST', '/work/move', { from_id: meeraId, to_id: divyaId, items: [{ kind: 'delivery', id: one.id }] });
ok(r.s === 200 && r.j.moved === 1, 'one item moved');
ok((await agenda(mgr, divyaId)).items.some((i) => i.kind === 'delivery' && i.id === one.id), 'new person has it');
ok((await call(mgr, 'POST', '/work/move', { from_id: meeraId, to_id: divyaId, items: [{ kind: 'delivery', id: one.id }] })).j.moved === 0, 'cannot move what is no longer theirs');
ok((await call(meera, 'POST', '/work/move', { from_id: divyaId, to_id: meeraId, items: [{ kind: 'delivery', id: one.id }] })).s === 403, 'team member cannot move work');

// Rules on who can receive.
ok((await call(mgr, 'POST', '/work/handover', { from_id: rohanId, moves: { leads: arjunId } })).s === 400, 'cannot give leads to a role that cannot see them');
ok((await call(mgr, 'POST', '/work/handover', { from_id: meeraId, moves: { tasks: meeraId } })).s === 400, 'cannot hand over to the same person');
ok((await call(mgr, 'POST', '/work/handover', { from_id: meeraId, moves: { nonsense: divyaId } })).s === 400, 'unknown kind rejected');

// Meera leaves.
await call(admin, 'PUT', `/users/${meeraId}`, { is_active: false });
t = await team();
ok(of(t, meeraId)?.is_active === false, 'leaver with open work is still listed');
let info = (await call(mgr, 'GET', `/work/handover/${meeraId}`)).j;
ok(info.categories.some((c) => c.key === 'tasks') && !info.people.some((p) => p.id === meeraId), 'handover lists open work');
r = await call(mgr, 'POST', '/work/handover', { from_id: meeraId, note: 'Resigned', moves: Object.fromEntries(info.categories.map((c) => [c.key, divyaId])) });
ok(r.s === 200 && r.j.moved.tasks === before.tasks && r.j.moved.delivery === before.delivery - 1, 'everything moved: ' + JSON.stringify(r.j));
t = await team();
ok(!of(t, meeraId), 'nothing left under the leaver');
ok(t.history.some((h) => h.note === 'Resigned'), 'handover is logged');
// Future delivery work follows the new person.
const next = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
const later = (await call(mgr, 'GET', `/delivery?from=${next}&to=${next}`)).j.items;
ok(later.length && later.every((i) => i.assignee_id !== meeraId) && later.some((i) => i.assignee_id === divyaId), 'new periods go to the new person');

// A salesperson's pipeline, split between two people.
const rohan = of(t, rohanId).open;
r = await call(mgr, 'POST', '/work/handover', { from_id: rohanId, moves: { leads: karanId, deals: karanId, customers: uid('Ananya'), quotes: karanId, meetings: karanId } });
ok(r.s === 200 && r.j.moved.leads === rohan.leads && r.j.moved.customers === rohan.customers, 'split handover');
const after = of(await team(), rohanId).open;
ok(after.leads === 0 && after.deals === 0 && after.customers === 0, 'salesperson cleared');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
