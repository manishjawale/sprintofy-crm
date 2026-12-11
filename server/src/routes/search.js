// Quick search across leads, customers and tasks, limited to what the person may already see.
import express from 'express';
import { many } from '../db.js';
import { can } from '../auth.js';
import { ah } from '../util.js';
import { customerScope } from '../access.js';

const router = express.Router();

router.get('/', ah(async (req, res) => {
  const term = String(req.query.q || '').trim().slice(0, 100);
  if (term.length < 2 || req.user.role === 'customer') return res.json([]);
  const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const u = req.user, jobs = [];

  if (can(u, 'leads.view.all') || can(u, 'leads.view.own')) {
    const all = can(u, 'leads.view.all');
    jobs.push(many(`SELECT 'lead' AS type, id, name AS title, concat_ws(' · ', NULLIF(company, ''), NULLIF(phone, ''), status) AS sub
      FROM leads WHERE (name ILIKE $1 OR company ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1) ${all ? '' : 'AND owner_id = $2'}
      ORDER BY updated_at DESC LIMIT 6`, all ? [like] : [like, u.id]));
  }
  if (can(u, 'customers.view.all') || can(u, 'customers.view.own')) {
    const params = [like];
    const scope = customerScope(u, 'c', params);
    jobs.push(many(`SELECT 'customer' AS type, id, name AS title, concat_ws(' · ', NULLIF(contact_name, ''), NULLIF(city, '')) AS sub
      FROM customers c WHERE (name ILIKE $1 OR contact_name ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1) ${scope ? `AND ${scope}` : ''}
      ORDER BY name LIMIT 6`, params));
  }
  if (can(u, 'tasks.view.all') || can(u, 'tasks.view.assigned')) {
    const all = can(u, 'tasks.view.all');
    jobs.push(many(`SELECT 'task' AS type, id, title, concat_ws(' · ', status, priority) AS sub FROM tasks t
      WHERE title ILIKE $1 ${all ? '' : `AND (EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = $2)
        OR t.team_id IN (SELECT team_id FROM team_members WHERE user_id = $2))`}
      ORDER BY (status = 'Done'), id DESC LIMIT 6`, all ? [like] : [like, u.id]));
  }
  res.json((await Promise.all(jobs)).flat());
}));

export default router;
