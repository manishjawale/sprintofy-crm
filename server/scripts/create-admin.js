// Creates (or resets the password of) an admin account.
// Usage: ADMIN_EMAIL=you@company.com ADMIN_PASSWORD='long-password' ADMIN_NAME='Your Name' npm run db:create-admin
import { pool, one } from '../src/db.js';
import { hashPassword, validatePassword, revokeSessions } from '../src/auth.js';

async function main() {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const name = process.env.ADMIN_NAME || 'Administrator';
  if (!email) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD.');
  validatePassword(password);
  const hash = await hashPassword(password);
  const existing = await one('SELECT id FROM users WHERE lower(email) = $1', [email]);
  if (existing) {
    await pool.query(`UPDATE users SET password_hash = $1, role = 'admin', is_active = TRUE, must_change_password = FALSE, updated_at = now() WHERE id = $2`, [hash, existing.id]);
    await revokeSessions(existing.id);
    console.log(`Updated ${email}: role admin, password reset.`);
  } else {
    await pool.query(`INSERT INTO users (name, email, password_hash, role, title) VALUES ($1,$2,$3,'admin','Administrator')`, [name, email, hash]);
    console.log(`Created admin ${email}.`);
  }
}

main().then(() => pool.end()).catch((e) => { console.error(e.message || e); process.exit(1); });
