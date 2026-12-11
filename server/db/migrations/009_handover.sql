-- Moving work between people (someone leaves, is away, or has too much).
CREATE TABLE work_handovers (
  id       SERIAL PRIMARY KEY,
  from_id  INT REFERENCES users(id) ON DELETE SET NULL,
  to_id    INT REFERENCES users(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  count    INT NOT NULL,
  note     TEXT NOT NULL DEFAULT '',
  done_by  INT REFERENCES users(id) ON DELETE SET NULL,
  done_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || '{work.reassign}'::text[])) WHERE key = 'manager';
