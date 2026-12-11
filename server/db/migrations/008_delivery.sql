-- Delivery calendar: what each package promises per day / week / month, who does it, and one row per piece of work.

CREATE TABLE package_deliverables (
  id         SERIAL PRIMARY KEY,
  package_id INT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  frequency  TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly')),
  quantity   INT NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 50),
  weekdays   INT[] NOT NULL DEFAULT '{1,2,3,4,5,6}',   -- daily only: 1 = Monday … 7 = Sunday
  sort       INT NOT NULL DEFAULT 0,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,            -- removed lines are kept for history
  created_on DATE NOT NULL DEFAULT current_date        -- no work is generated before this
);
CREATE INDEX package_deliverables_pkg_idx ON package_deliverables (package_id);

-- Who does each line for one customer.
CREATE TABLE delivery_assignments (
  customer_package_id INT NOT NULL REFERENCES customer_packages(id) ON DELETE CASCADE,
  deliverable_id      INT NOT NULL REFERENCES package_deliverables(id) ON DELETE CASCADE,
  assignee_id         INT REFERENCES users(id) ON DELETE SET NULL,
  team_id             INT REFERENCES teams(id) ON DELETE SET NULL,
  PRIMARY KEY (customer_package_id, deliverable_id)
);

CREATE TABLE delivery_items (
  id                  SERIAL PRIMARY KEY,
  customer_package_id INT NOT NULL REFERENCES customer_packages(id) ON DELETE CASCADE,
  deliverable_id      INT NOT NULL REFERENCES package_deliverables(id) ON DELETE CASCADE,
  period_start        DATE NOT NULL,
  period_end          DATE NOT NULL,                    -- the due date
  seq                 INT NOT NULL,                     -- "2 of 3"
  assignee_id         INT REFERENCES users(id) ON DELETE SET NULL,
  team_id             INT REFERENCES teams(id) ON DELETE SET NULL,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','created','approved','rejected','posted')),
  note                TEXT NOT NULL DEFAULT '',
  created_by          INT REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ,
  reviewed_by         INT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at         TIMESTAMPTZ,
  posted_by           INT REFERENCES users(id) ON DELETE SET NULL,
  posted_at           TIMESTAMPTZ,
  UNIQUE (customer_package_id, deliverable_id, period_start, seq)
);
CREATE INDEX delivery_items_period_idx ON delivery_items (period_start, period_end);

-- Set when a paused package is resumed, so the paused weeks are not filled in afterwards.
ALTER TABLE customer_packages ADD COLUMN delivery_from DATE;

UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || '{delivery.view.all,delivery.update,delivery.approve,delivery.plan}'::text[]))
 WHERE key = 'manager';
UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || '{delivery.view.own,delivery.update}'::text[]))
 WHERE key = 'operations';
UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || '{delivery.view.own}'::text[]))
 WHERE key = 'sales';
