import pg from 'pg';
import { config } from './config.js';

// NUMERIC -> number, BIGINT (counts) -> number, DATE -> 'YYYY-MM-DD' string (no timezone shifting)
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
pool.on('connect', (client) => client.query(`SET TIME ZONE '${config.tz}'`));
pool.on('error', (err) => console.error('Postgres pool error', err));

export const query = (text, params) => pool.query(text, params);
export const many = async (text, params) => (await pool.query(text, params)).rows;
export const one = async (text, params) => (await pool.query(text, params)).rows[0] || null;

/** Run fn(client) inside a transaction. */
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Build "UPDATE table SET a=$1, b=$2, updated_at=now() WHERE id=$3 RETURNING *". */
export function updateSql(table, fields, id, { touch = true } = {}) {
  const keys = Object.keys(fields);
  const sets = keys.map((k, i) => `${k} = $${i + 1}`);
  if (touch) sets.push('updated_at = now()');
  return {
    text: `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $${keys.length + 1} RETURNING *`,
    values: [...keys.map((k) => fields[k]), id],
  };
}
