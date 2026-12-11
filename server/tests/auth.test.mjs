// Sign-in codes and sessions. Same setup as api.test.mjs, but start the API with OTP on (no SMTP_HOST),
// and point API_LOG at the API's output so the test can read the development codes:
//   PORT=4100 npm start > api.log      then      API_LOG=api.log node tests/auth.test.mjs
import fs from 'node:fs';
const B = process.env.API || 'http://localhost:4100/api';
const LOG = process.env.API_LOG;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
async function call(tok, method, path, body) {
  const r = await fetch(B + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { s: r.status, j };
}
const wait = () => new Promise((r) => setTimeout(r, 150));
async function codeFor(email) {
  await wait();
  const found = [...fs.readFileSync(LOG, 'utf8').matchAll(/Sign-in code for (\S+): (\d{6})/g)].filter((m) => m[1] === email);
  return found.at(-1)?.[2];
}
const wrong = (code) => String((Number(code) + 1) % 1000000).padStart(6, '0');
const start = (email, password = 'Demo@12345') => call(null, 'POST', '/auth/login', { email, password });

const E = 'rohan@demo.sprintofy.local';
let r = await start(E, 'nope1234');
ok(r.s === 401, 'wrong password gets no code');

r = await start(E);
ok(r.s === 200 && r.j.otp_required && r.j.challenge && !r.j.token, 'password alone gives a challenge, not a token');
ok(r.j.email.includes('•') && !r.j.email.startsWith('rohan'), 'email is masked');
const ch = r.j.challenge;
const code = await codeFor(E);
ok(/^\d{6}$/.test(code), 'six-digit code issued');
ok((await call(null, 'POST', '/auth/login/resend', { challenge: ch })).s === 429, 'resend has a cooldown');
r = await call(null, 'POST', '/auth/login/verify', { challenge: ch, code: wrong(code) });
ok(r.s === 401 && /4 tries left/.test(r.j.error), 'wrong code is counted');
r = await call(null, 'POST', '/auth/login/verify', { challenge: ch, code });
ok(r.s === 200 && r.j.token && r.j.user.email === E, 'right code signs in');
const token = r.j.token;
const days = (new Date(r.j.expires_at) - Date.now()) / 86400000;
ok(days > 6.99 && days <= 7, 'session lasts 7 days');
const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
ok(claims.exp - claims.iat === 7 * 86400, 'token expires after 7 days');
ok((await call(null, 'POST', '/auth/login/verify', { challenge: ch, code })).s === 401, 'a code works only once');

// Five wrong guesses lock the challenge, even for the right code afterwards.
r = await start(E);
const ch2 = r.j.challenge, code2 = await codeFor(E);
for (let i = 0; i < 5; i++) await call(null, 'POST', '/auth/login/verify', { challenge: ch2, code: wrong(code2) });
ok((await call(null, 'POST', '/auth/login/verify', { challenge: ch2, code: code2 })).s === 401, 'locked after 5 wrong codes');

// Signing out ends the session on the server.
ok((await call(token, 'GET', '/auth/me')).s === 200, 'token works');
ok((await call(token, 'POST', '/auth/logout')).s === 200, 'sign out');
ok((await call(token, 'GET', '/auth/me')).s === 401, 'signed-out token is refused');

// Sign out everywhere.
const signIn = async () => {
  const a = await start(E);
  return (await call(null, 'POST', '/auth/login/verify', { challenge: a.j.challenge, code: await codeFor(E) })).j.token;
};
const one = await signIn(), two = await signIn();
await call(one, 'POST', '/auth/logout-all');
ok((await call(one, 'GET', '/auth/me')).s === 401 && (await call(two, 'GET', '/auth/me')).s === 401, 'sign out everywhere');

// Code requests are capped, so nobody's inbox can be flooded.
let last;
for (let i = 0; i < 4; i++) last = await start(E);
ok(last.s === 429, 'too many code requests are refused');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
