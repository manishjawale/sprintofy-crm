import express from 'express';
import { many, one, query } from '../db.js';
import { hashPassword, requirePerm, validatePassword, can, revokeSessions } from '../auth.js';
import { ah, clean, idParam, bad, forbidden, notFound } from '../util.js';
import { effectivePermissions, isKnownPermission, isSuperAdmin } from '../permissions.js';

const router = express.Router();
const COLS = 'u.id, u.name, u.email, u.role, u.title, u.phone, u.monthly_target, u.is_active, u.created_at, u.extra_permissions, u.revoked_permissions';

const userSpec = {
  name: { type: 'string', required: true, max: 120 },
  email: { type: 'email', required: true },
  role: { type: 'string', required: true, max: 40 },
  title: { type: 'string', max: 120 },
  phone: { type: 'string', max: 40 },
  monthly_target: { type: 'number', min: 0, label: 'Monthly target' },
  is_active: { type: 'bool' },
};

const SELECT = `
  SELECT ${COLS}, r.name AS role_label, r.permissions AS role_permissions,
    COALESCE((SELECT json_agg(json_build_object('id', t.id, 'name', t.name) ORDER BY t.name)
              FROM team_members tm JOIN teams t ON t.id = tm.team_id WHERE tm.user_id = u.id), '[]') AS teams
  FROM users u JOIN roles r ON r.key = u.role`;

const shape = (u) => {
  const { role_permissions, ...rest } = u;
  return { ...rest, permissions: effectivePermissions(u.role, role_permissions || [], u.extra_permissions || [], u.revoked_permissions || []) };
};

async function checkRole(req, role) {
  const r = await one('SELECT key FROM roles WHERE key = $1', [role]);
  if (!r || role === 'customer') throw bad('Choose a valid role.');
  if (role === 'admin' && !isSuperAdmin(req.user)) throw forbidden('Only the super admin can make someone a super admin.');
}

function cleanPermList(list, label) {
  if (list === undefined) return undefined;
  if (!Array.isArray(list)) throw bad(`${label} must be a list.`);
  const out = [...new Set(list.map(String))];
  const unknown = out.filter((p) => !isKnownPermission(p));
  if (unknown.length) throw bad(`Unknown permission: ${unknown[0]}`);
  return out;
}

// People list for management and pickers (owners, assignees, team members).
router.get('/', requirePerm('users.view', 'users.manage'), ah(async (req, res) => {
  const rows = await many(`${SELECT} WHERE u.role <> 'customer' ORDER BY u.is_active DESC, u.name`);
  res.json(rows.map(shape));
}));

router.post('/', requirePerm('users.manage'), ah(async (req, res) => {
  const d = clean(req.body, userSpec);
  await checkRole(req, d.role);
  validatePassword(req.body.password);
  if (await one('SELECT 1 AS x FROM users WHERE lower(email) = $1', [d.email])) throw bad('A user with this email already exists.');
  const extra = isSuperAdmin(req.user) ? cleanPermList(req.body.extra_permissions, 'Extra permissions') : undefined;
  const revoked = isSuperAdmin(req.user) ? cleanPermList(req.body.revoked_permissions, 'Removed permissions') : undefined;
  const u = await one(
    `INSERT INTO users (name, email, password_hash, role, title, phone, monthly_target, is_active, extra_permissions, revoked_permissions, must_change_password)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,TRUE) RETURNING id`,
    [d.name, d.email, await hashPassword(req.body.password), d.role, d.title || '', d.phone || '', d.monthly_target || 0, d.is_active ?? true, extra || [], revoked || []]);
  res.status(201).json(shape(await one(`${SELECT} WHERE u.id = $1`, [u.id])));
}));

router.put('/:id', requirePerm('users.manage', 'targets.set'), ah(async (req, res) => {
  const id = idParam(req);
  const existing = await one(`SELECT ${COLS} FROM users u WHERE u.id = $1 AND u.role <> 'customer'`, [id]);
  if (!existing) throw notFound('User');
  let d;
  if (can(req.user, 'users.manage')) {
    if (existing.role === 'admin' && !isSuperAdmin(req.user)) throw forbidden('Only the super admin can change a super admin.');
    d = clean(req.body, userSpec, { partial: true });
    if (d.role && d.role !== existing.role) await checkRole(req, d.role);
    // Never lock the organisation out: keep at least one active super admin.
    const losingAdmin = existing.role === 'admin' && ((d.role && d.role !== 'admin') || d.is_active === false);
    if (losingAdmin) {
      const { n } = await one("SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND is_active AND id <> $1", [id]);
      if (n === 0) throw bad('You cannot remove the last active super admin.');
    }
    if (d.email && d.email !== existing.email && await one('SELECT 1 AS x FROM users WHERE lower(email) = $1 AND id <> $2', [d.email, id])) {
      throw bad('A user with this email already exists.');
    }
    if ('extra_permissions' in req.body || 'revoked_permissions' in req.body) {
      if (!isSuperAdmin(req.user)) throw forbidden('Only the super admin can change individual access.');
      const extra = cleanPermList(req.body.extra_permissions, 'Extra permissions');
      const revoked = cleanPermList(req.body.revoked_permissions, 'Removed permissions');
      if (extra) d.extra_permissions = extra;
      if (revoked) d.revoked_permissions = revoked;
    }
  } else {
    // Managers may only set sales targets.
    const extraKeys = Object.keys(req.body || {}).filter((k) => k !== 'monthly_target');
    if (extraKeys.length) throw forbidden('You can only change monthly targets.');
    d = clean(req.body, { monthly_target: userSpec.monthly_target }, { partial: true });
  }
  const keys = Object.keys(d);
  if (keys.length) {
    await query(`UPDATE users SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1}`, [...keys.map((k) => d[k]), id]);
  }
  res.json(shape(await one(`${SELECT} WHERE u.id = $1`, [id])));
}));

router.post('/:id/password', requirePerm('users.manage'), ah(async (req, res) => {
  const id = idParam(req);
  validatePassword(req.body?.password);
  const target = await one(`SELECT role FROM users WHERE id = $1 AND role <> 'customer'`, [id]);
  if (!target) throw notFound('User');
  if (target.role === 'admin' && !isSuperAdmin(req.user)) throw forbidden('Only the super admin can reset a super admin password.');
  await query('UPDATE users SET password_hash = $1, must_change_password = TRUE, updated_at = now() WHERE id = $2', [await hashPassword(req.body.password), id]);
  await revokeSessions(id);
  res.json({ ok: true });
}));

export default router;
