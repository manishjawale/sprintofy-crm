import express from 'express';
import { one, query } from '../db.js';
import { hashPassword, verifyPassword, signToken, requireAuth, validatePassword, USER_SQL, withPermissions } from '../auth.js';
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

router.post('/login', ah(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) throw bad('Email and password are required.');
  const key = `${req.ip}|${email}`;
  throttle(key);
  throttle(`ip|${req.ip}`, 50); // also cap failed attempts across all emails from one network
  const user = await one(`${USER_SQL} WHERE lower(u.email) = $1`, [email]);
  const ok = user && (await verifyPassword(password, user.password_hash));
  if (ok && user.role === 'customer' && user.customer_status !== 'Active') user.is_active = false;
  if (!ok || !user.is_active) {
    fail(key); fail(`ip|${req.ip}`);
    throw new HttpError(401, user && ok ? 'This account has been deactivated.' : 'Wrong email or password.');
  }
  attempts.delete(key);
  res.json({ token: signToken(user.id), user: publicUser(withPermissions(user)) });
}));

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/password', requireAuth, ah(async (req, res) => {
  const { current_password, new_password } = req.body || {};
  const row = await one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await verifyPassword(String(current_password || ''), row.password_hash))) throw bad('Current password is wrong.');
  validatePassword(new_password);
  if (new_password === current_password) throw bad('Choose a new password that is different from the current one.');
  await query('UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = now() WHERE id = $2', [await hashPassword(new_password), req.user.id]);
  res.json({ ok: true });
}));

export default router;
