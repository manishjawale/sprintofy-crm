// Example delivery lines for the demo marketing packages. Used by db:demo; can also be run once on an existing demo database:
//   node --env-file-if-exists=.env scripts/demo-delivery.js
import { fileURLToPath } from 'node:url';
import { pool, tx } from '../src/db.js';
import { saveDeliverables, cleanDeliverables } from '../src/delivery.js';

const LINES = {
  'Social Media Management': [['Reel', 'daily', 1], ['Post', 'weekly', 3], ['Monthly report', 'monthly', 1]],
  'SEO Starter': [['Blog post', 'weekly', 1], ['SEO report', 'monthly', 1]],
  'SEO Growth': [['Blog post', 'weekly', 2], ['SEO report', 'monthly', 2]],
};

export async function addDemoDelivery(c) {
  const team = (await c.query(`SELECT id FROM teams WHERE name = 'Digital marketing'`)).rows[0];
  const person = (await c.query(`SELECT id FROM users WHERE email = 'meera@demo.sprintofy.local'`)).rows[0];
  for (const [name, lines] of Object.entries(LINES)) {
    const pkg = (await c.query('SELECT id FROM packages p WHERE name = $1 AND NOT EXISTS (SELECT 1 FROM package_deliverables d WHERE d.package_id = p.id)', [name])).rows[0];
    if (!pkg) continue; // missing, or already has its own lines
    await saveDeliverables(c, pkg.id, cleanDeliverables(lines.map(([title, frequency, quantity]) => ({ title, frequency, quantity }))));
    await c.query(
      `INSERT INTO delivery_assignments (customer_package_id, deliverable_id, assignee_id, team_id)
       SELECT cp.id, d.id, $2, $3 FROM customer_packages cp JOIN package_deliverables d ON d.package_id = cp.package_id WHERE cp.package_id = $1
       ON CONFLICT DO NOTHING`, [pkg.id, person?.id ?? null, team?.id ?? null]);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  tx(addDemoDelivery).then(() => console.log('Demo delivery lines added.')).then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
}
