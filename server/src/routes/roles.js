// Roles page: only the super admin can create roles and switch permissions on or off.
import express from 'express';
import { many, one } from '../db.js';
import { ah, clean, bad, forbidden, notFound } from '../util.js';
import { PERMISSION_GROUPS, isKnownPermission, isSuperAdmin } from '../permissions.js';

const router = express.Router();

const SELECT = `SELECT r.*, (SELECT count(*)::int FROM users u WHERE u.role = r.key AND u.is_active) AS user_count FROM roles r`;

// Everyone signed in may read role names (for labels); only the super admin edits.
router.get('/', ah(async (req, res) => {
  res.json({ roles: await many(`${SELECT} ORDER BY r.sort, r.name`), catalogue: PERMISSION_GROUPS.map((g) => ({ group: g.group, items: g.items.map(([key, label]) => ({ key, label })) })) });
}));

router.use((req, res, next) => next(isSuperAdmin(req.user) ? undefined : forbidden('Only the super admin can change roles.')));

const spec = {
  name: { type: 'string', required: true, max: 60, label: 'Role name' },
  description: { type: 'string', max: 300 },
  sort: { type: 'int', min: 0, maxN: 1000 },
};

function perms(list) {
  if (!Array.isArray(list)) throw bad('Permissions must be a list.');
  const out = [...new Set(list.map(String))];
  const unknown = out.find((p) => !isKnownPermission(p));
  if (unknown) throw bad(`Unknown permission: ${unknown}`);
  return out.sort();
}

const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'role';

router.post('/', ah(async (req, res) => {
  const d = clean(req.body, spec);
  let key = slug(d.name);
  if (!/^[a-z]/.test(key)) key = `r_${key}`;
  if (await one('SELECT 1 AS x FROM roles WHERE key = $1', [key])) key = `${key}_${Date.now().toString(36).slice(-4)}`;
  if (await one('SELECT 1 AS x FROM roles WHERE lower(name) = lower($1)', [d.name])) throw bad('A role with this name already exists.');
  const r = await one(
    `INSERT INTO roles (key, name, description, permissions, sort) VALUES ($1,$2,$3,$4,$5) RETURNING key`,
    [key, d.name, d.description || '', perms(req.body.permissions || []), d.sort ?? 50]);
  res.status(201).json(await one(`${SELECT} WHERE r.key = $1`, [r.key]));
}));

router.put('/:key', ah(async (req, res) => {
  const cur = await one('SELECT * FROM roles WHERE key = $1', [req.params.key]);
  if (!cur) throw notFound('Role');
  const d = clean(req.body, spec, { partial: true });
  if ('permissions' in req.body) {
    if (cur.locked) throw bad(`The ${cur.name} role's access is fixed.`);
    d.permissions = perms(req.body.permissions);
  }
  if (d.name && d.name.toLowerCase() !== cur.name.toLowerCase() && await one('SELECT 1 AS x FROM roles WHERE lower(name) = lower($1)', [d.name])) {
    throw bad('A role with this name already exists.');
  }
  const keys = Object.keys(d);
  if (keys.length) {
    await one(`UPDATE roles SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE key = $${keys.length + 1} RETURNING key`, [...keys.map((k) => d[k]), cur.key]);
  }
  res.json(await one(`${SELECT} WHERE r.key = $1`, [cur.key]));
}));

router.delete('/:key', ah(async (req, res) => {
  const cur = await one('SELECT * FROM roles WHERE key = $1', [req.params.key]);
  if (!cur) throw notFound('Role');
  if (cur.is_system) throw bad('Built-in roles cannot be deleted. Edit their access instead.');
  const used = await one('SELECT count(*)::int AS n FROM users WHERE role = $1', [cur.key]);
  if (used.n) throw bad(`${used.n} ${used.n === 1 ? 'person has' : 'people have'} this role. Move them to another role first.`);
  await one('DELETE FROM roles WHERE key = $1 RETURNING key', [cur.key]);
  res.json({ ok: true });
}));

export default router;
