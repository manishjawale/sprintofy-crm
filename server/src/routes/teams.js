import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { ah, clean, idParam, bad, notFound } from '../util.js';

const router = express.Router();

const spec = {
  name: { type: 'string', required: true, max: 80 },
  description: { type: 'text', max: 1000 },
  lead_id: { type: 'id', label: 'Team lead' },
  member_ids: { type: 'intArray', label: 'Members' },
};

const SELECT = `
  SELECT t.id, t.name, t.description, t.lead_id, l.name AS lead_name, t.created_at,
    COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name, 'role', u.role, 'title', u.title) ORDER BY u.name)
              FROM team_members tm JOIN users u ON u.id = tm.user_id WHERE tm.team_id = t.id), '[]') AS members,
    (SELECT count(*)::int FROM tasks k WHERE k.team_id = t.id AND k.status <> 'Done') AS open_tasks
  FROM teams t LEFT JOIN users l ON l.id = t.lead_id`;

router.get('/', requirePerm('teams.view.all', 'teams.view.own'), ah(async (req, res) => {
  const all = can(req.user, 'teams.view.all');
  const rows = await many(
    `${SELECT} ${all ? '' : 'WHERE EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.id AND m.user_id = $1)'} ORDER BY t.name`,
    all ? [] : [req.user.id],
  );
  res.json(rows);
}));

async function checkUsers(client, ids) {
  if (!ids.length) return;
  const r = await client.query('SELECT id FROM users WHERE id = ANY($1) AND is_active', [ids]);
  if (r.rows.length !== ids.length) throw bad('One or more selected people do not exist or are inactive.');
}

async function save(req, id) {
  const d = clean(req.body, spec, { partial: !!id });
  return tx(async (c) => {
    const dup = await c.query('SELECT id FROM teams WHERE lower(name) = lower($1) AND id <> $2', [d.name ?? '', id || 0]);
    if (d.name && dup.rows.length) throw bad('A team with this name already exists.');
    let team;
    if (id) {
      const cur = (await c.query('SELECT * FROM teams WHERE id = $1', [id])).rows[0];
      if (!cur) throw notFound('Team');
      const name = d.name ?? cur.name, desc = d.description ?? cur.description;
      const lead = 'lead_id' in d ? d.lead_id : cur.lead_id;
      team = (await c.query('UPDATE teams SET name = $1, description = $2, lead_id = $3 WHERE id = $4 RETURNING *', [name, desc, lead, id])).rows[0];
    } else {
      team = (await c.query(
        'INSERT INTO teams (name, description, lead_id, created_by) VALUES ($1,$2,$3,$4) RETURNING *',
        [d.name, d.description || '', d.lead_id ?? null, req.user.id],
      )).rows[0];
    }
    if (d.member_ids || 'lead_id' in d) {
      let members = d.member_ids;
      if (!members) members = (await c.query('SELECT user_id FROM team_members WHERE team_id = $1', [team.id])).rows.map((r) => r.user_id);
      if (team.lead_id && !members.includes(team.lead_id)) members.push(team.lead_id);
      await checkUsers(c, members);
      await c.query('DELETE FROM team_members WHERE team_id = $1', [team.id]);
      for (const uid of members) await c.query('INSERT INTO team_members (team_id, user_id) VALUES ($1,$2)', [team.id, uid]);
    }
    return team.id;
  });
}

router.post('/', requirePerm('teams.manage'), ah(async (req, res) => {
  const id = await save(req, null);
  res.status(201).json(await one(`${SELECT} WHERE t.id = $1`, [id]));
}));

router.put('/:id', requirePerm('teams.manage'), ah(async (req, res) => {
  const id = await save(req, idParam(req));
  res.json(await one(`${SELECT} WHERE t.id = $1`, [id]));
}));

router.delete('/:id', requirePerm('teams.manage'), ah(async (req, res) => {
  const r = await one('DELETE FROM teams WHERE id = $1 RETURNING id', [idParam(req)]);
  if (!r) throw notFound('Team');
  res.json({ ok: true });
}));

export default router;
