import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { one, query } from './db.js';
import { can, canAny, effectivePermissions } from './permissions.js';
import { HttpError, forbidden } from './util.js';

const scrypt = promisify(crypto.scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p });
  return crypto.timingSafeEqual(expected, actual);
}

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'Password must be at least 8 characters.');
  if (pw.length > 200) throw new HttpError(400, 'Password is too long.');
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) throw new HttpError(400, 'Password must contain letters and numbers.');
}

// --- Minimal HS256 JWT (no external dependency) ---
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');

export function signToken(userId, sid, exp) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ sub: userId, sid, iat: now, exp }));
  return `${header}.${payload}.${sign(`${header}.${payload}`)}`;
}

export function verifyToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  const expected = Buffer.from(sign(`${h}.${p}`));
  const given = Buffer.from(s);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const header = JSON.parse(Buffer.from(h, 'base64url').toString());
    if (header.alg !== 'HS256') return null;
    const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Start a session that ends after TOKEN_TTL_HOURS (7 days by default). */
export async function startSession(userId, userAgent = '') {
  const sid = crypto.randomBytes(24).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + config.tokenTtlHours * 3600;
  await query('DELETE FROM sessions WHERE user_id = $1 AND expires_at < now()', [userId]);
  await query('INSERT INTO sessions (id, user_id, user_agent, expires_at) VALUES ($1,$2,$3,to_timestamp($4))',
    [sid, userId, String(userAgent).slice(0, 300), exp]);
  return { token: signToken(userId, sid, exp), expires_at: new Date(exp * 1000).toISOString() };
}

/** End every session of a person, optionally keeping one (the one they are using now). Pending sign-in codes die too. */
export async function revokeSessions(userId, keep = '') {
  await query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL', [userId, keep]);
  await query('UPDATE login_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
}

/** The signed-in user with role details; used by login and on every request. */
export const USER_SQL = `
  SELECT u.id, u.name, u.email, u.password_hash, u.role, u.title, u.phone, u.monthly_target, u.is_active, u.customer_id, u.must_change_password,
         u.extra_permissions, u.revoked_permissions, r.name AS role_label, r.permissions AS role_permissions,
         c.name AS customer_name, c.status AS customer_status
  FROM users u JOIN roles r ON r.key = u.role LEFT JOIN customers c ON c.id = u.customer_id`;

export function withPermissions(u) {
  const { password_hash, ...user } = u; // eslint-disable-line no-unused-vars
  user.permissions = effectivePermissions(u.role, u.role_permissions || [], u.extra_permissions || [], u.revoked_permissions || []);
  return user;
}

/** Loads the user on every request so role/permission changes and deactivation apply immediately. */
export async function requireAuth(req, res, next) {
  try {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    const payload = m && verifyToken(m[1]);
    if (!payload?.sid) throw new HttpError(401, 'Please sign in.');
    const session = await one('SELECT 1 FROM sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()', [payload.sid, payload.sub]);
    if (!session) throw new HttpError(401, 'Your session has ended. Please sign in again.');
    const user = await one(`${USER_SQL} WHERE u.id = $1`, [payload.sub]);
    if (!user || !user.is_active || (user.role === 'customer' && user.customer_status !== 'Active')) throw new HttpError(401, 'Your account is not active.');
    req.user = withPermissions(user);
    req.sessionId = payload.sid;
    next();
  } catch (err) {
    next(err);
  }
}

export const requirePerm = (...perms) => (req, res, next) =>
  next(canAny(req.user, ...perms) ? undefined : forbidden());

export { can };
