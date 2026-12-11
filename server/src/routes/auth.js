import crypto from 'node:crypto';
import express from 'express';
import { one, query } from '../db.js';
import { hashPassword, verifyPassword, startSession, revokeSessions, requireAuth, validatePassword, USER_SQL, withPermissions } from '../auth.js';
import { config } from '../config.js';
import { sendLoginCode } from '../mail.js';
import { ah, HttpError, bad } from '../util.js';

const router = express.Router();

// Simple in-memory brute-force guard: 10 failed attempts per IP+email per 15 minutes.
const attempts = new Map();
const WINDOW = 15 * 60 * 1000, MAX = 10;
function throttle(key, max = MAX) {
  const now = Date.now();
  const a = attempts.get(key);
  if (a && now - a.first < WINDOW && a.count >= max) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
}
function fail(key) {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || now - a.first >= WINDOW) attempts.set(key, { first: now, count: 1 });
  else a.count++;
  if (attempts.size > 10000) attempts.clear();
}

export function publicUser(u) {
  return {
    id: u.id, name: u.name, email: u.email, role: u.role, role_label: u.role_label,
    title: u.title, phone: u.phone, monthly_target: u.monthly_target,
    customer_id: u.customer_id ?? null, customer_name: u.customer_name ?? null,
    must_change_password: !!u.must_change_password,
    permissions: u.permissions,
  };
}

const CODE_MINUTES = 10, CODE_TRIES = 5, MAX_SENDS = 4, RESEND_SECONDS = 30, CODES_PER_WINDOW = 6;

const hashCode = (challenge, code) => crypto.createHmac('sha256', config.jwtSecret).update(`${challenge}:${code}`).digest('hex');
const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
const maskEmail = (e) => e.replace(/^(.)(.*)(@.*)$/, (_, a, mid, dom) => `${a}${'•'.repeat(Math.min(6, mid.length))}${dom}`);

const isActive = (u) => u.is_active && !(u.role === 'customer' && u.customer_status !== 'Active');

async function signIn(req, res, user) {
  const session = await startSession(user.id, req.headers['user-agent']);
  res.json({ ...session, user: publicUser(withPermissions(user)) });
}

router.post('/login', ah(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) throw bad('Email and password are required.');
  const key = `${req.ip}|${email}`;
  throttle(key);
  throttle(`ip|${req.ip}`, 50); // also cap failed attempts across all emails from one network
  const user = await one(`${USER_SQL} WHERE lower(u.email) = $1`, [email]);
  const ok = user && (await verifyPassword(password, user.password_hash));
  if (!ok || !isActive(user)) {
    fail(key); fail(`ip|${req.ip}`);
    throw new HttpError(401, user && ok ? 'This account has been deactivated.' : 'Wrong email or password.');
  }
  attempts.delete(key);
  if (!config.otpEnabled) return signIn(req, res, user);

  const recent = await one(`SELECT count(*)::int AS n FROM login_codes WHERE user_id = $1 AND created_at > now() - interval '15 minutes'`, [user.id]);
  if (recent.n >= CODES_PER_WINDOW) throw new HttpError(429, 'Too many sign-in codes requested. Try again in 15 minutes.');
  const challenge = crypto.randomBytes(24).toString('base64url');
  const code = newCode();
  await query(`DELETE FROM login_codes WHERE user_id = $1 AND created_at < now() - interval '1 day'`, [user.id]);
  await query(`INSERT INTO login_codes (id, user_id, code_hash, expires_at) VALUES ($1,$2,$3, now() + make_interval(mins => $4))`,
    [challenge, user.id, hashCode(challenge, code), CODE_MINUTES]);
  const devCode = await sendLoginCode(user, code, CODE_MINUTES);
  res.json({ dev_code: devCode, otp_required: true, challenge, email: maskEmail(user.email), expires_in: CODE_MINUTES * 60, resend_in: RESEND_SECONDS });
}));

const EXPIRED = 'That code has expired. Sign in again to get a new one.';

router.post('/login/verify', ah(async (req, res) => {
  const challenge = String(req.body?.challenge || '');
  const code = String(req.body?.code || '').replace(/\s/g, '');
  if (!challenge || !/^\d{6}$/.test(code)) throw bad('Enter the 6-digit code from your email.');
  // Count the attempt first, in one statement, so parallel guesses cannot get extra tries.
  const row = await one(`UPDATE login_codes SET attempts = attempts + 1
      WHERE id = $1 AND used_at IS NULL AND expires_at > now() AND attempts < $2 RETURNING user_id, code_hash, attempts`, [challenge, CODE_TRIES]);
  if (!row) throw new HttpError(401, EXPIRED);
  if (!crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hashCode(challenge, code)))) {
    const left = CODE_TRIES - row.attempts;
    throw new HttpError(401, left ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : EXPIRED);
  }
  const used = await one('UPDATE login_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id', [challenge]);
  const user = await one(`${USER_SQL} WHERE u.id = $1`, [row.user_id]);
  if (!used || !user) throw new HttpError(401, EXPIRED);
  if (!isActive(user)) throw new HttpError(401, 'This account has been deactivated.');
  await signIn(req, res, user);
}));

router.post('/login/resend', ah(async (req, res) => {
  const challenge = String(req.body?.challenge || '');
  const code = newCode();
  const row = await one(`UPDATE login_codes SET code_hash = $2, sends = sends + 1, sent_at = now(), expires_at = now() + make_interval(mins => $3)
      WHERE id = $1 AND used_at IS NULL AND expires_at > now() AND sends < $4 AND sent_at < now() - make_interval(secs => $5) RETURNING user_id`,
    [challenge, hashCode(challenge, code), CODE_MINUTES, MAX_SENDS, RESEND_SECONDS]);
  if (!row) throw new HttpError(429, 'Wait a moment before asking again, or sign in again to start over.');
  const user = await one(`${USER_SQL} WHERE u.id = $1`, [row.user_id]);
  const devCode = await sendLoginCode(user, code, CODE_MINUTES);
  res.json({ dev_code: devCode, ok: true, resend_in: RESEND_SECONDS });
}));

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/logout', requireAuth, ah(async (req, res) => {
  await query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [req.sessionId]);
  res.json({ ok: true });
}));

router.post('/logout-all', requireAuth, ah(async (req, res) => {
  await revokeSessions(req.user.id);
  res.json({ ok: true });
}));

router.post('/password', requireAuth, ah(async (req, res) => {
  const { current_password, new_password } = req.body || {};
  const row = await one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await verifyPassword(String(current_password || ''), row.password_hash))) throw bad('Current password is wrong.');
  validatePassword(new_password);
  if (new_password === current_password) throw bad('Choose a new password that is different from the current one.');
  await query('UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = now() WHERE id = $2', [await hashPassword(new_password), req.user.id]);
  await revokeSessions(req.user.id, req.sessionId); // other devices must sign in again
  res.json({ ok: true });
}));

export default router;
