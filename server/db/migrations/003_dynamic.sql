-- Sprintofy CRM — dynamic roles & permissions, master lists, expenses

-- ---------- Roles (editable by the super admin) ----------
CREATE TABLE roles (
  key         TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  permissions TEXT[] NOT NULL DEFAULT '{}',
  is_system   BOOLEAN NOT NULL DEFAULT FALSE,   -- system roles can't be deleted
  locked      BOOLEAN NOT NULL DEFAULT FALSE,   -- locked roles' permissions can't be changed (super admin, customer)
  sort        INT NOT NULL DEFAULT 100,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX roles_name_uq ON roles (lower(name));

INSERT INTO roles (key, name, description, permissions, is_system, locked, sort) VALUES
 ('admin', 'Super admin', 'Owner. Everything, including roles, people, packages and settings.', '{*}', TRUE, TRUE, 1),
 ('manager', 'Manager', 'Sales head / delivery head. All leads, deals, customers, billing, projects and tasks.', '{
    dashboard.view,finance.view,
    leads.create,leads.view.all,leads.edit.all,leads.delete,leads.assign,
    deals.create,deals.view.all,deals.edit.all,deals.delete,deals.reassign,
    customers.create,customers.view.all,customers.edit.all,customers.portal,customers.assign,
    packages.view,subscriptions.manage,
    invoices.view,invoices.manage,
    expenses.view,expenses.manage,
    performance.view.own,performance.view.all,targets.set,
    projects.view,projects.manage,
    tasks.view.all,tasks.manage,tasks.update.status,
    teams.view.all,teams.manage,
    users.view}', TRUE, FALSE, 2),
 ('sales', 'Sales', 'Own leads, deals and customers. Creates customers and chooses packages.', '{
    leads.create,leads.view.own,leads.edit.own,
    deals.create,deals.view.own,deals.edit.own,
    customers.create,customers.view.own,customers.edit.own,customers.portal,
    packages.view,subscriptions.manage,
    performance.view.own,
    tasks.view.assigned,tasks.update.status}', TRUE, FALSE, 3),
 ('operations', 'Operations', 'Delivery team. Projects, customer contacts and their own tasks.', '{
    projects.view,customers.view.all,tasks.view.assigned,tasks.update.status,teams.view.own}', TRUE, FALSE, 4),
 ('customer', 'Customer', 'Customer portal login.', '{portal.view}', TRUE, TRUE, 99);

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_fk FOREIGN KEY (role) REFERENCES roles(key) ON UPDATE CASCADE;
-- Per-person adjustments on top of the role.
ALTER TABLE users ADD COLUMN extra_permissions TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN revoked_permissions TEXT[] NOT NULL DEFAULT '{}';

-- ---------- Master lists ----------
CREATE TABLE lookups (
  id         SERIAL PRIMARY KEY,
  type       TEXT NOT NULL CHECK (type IN ('service','lead_source','industry','lost_reason','expense_category','payment_mode')),
  value      TEXT NOT NULL CHECK (length(value) BETWEEN 1 AND 80),
  sort       INT NOT NULL DEFAULT 100,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX lookups_uq ON lookups (type, lower(value));

INSERT INTO lookups (type, value, sort)
SELECT 'service', v, n FROM unnest(ARRAY['Website development','Digital marketing','Custom software','Mobile app']) WITH ORDINALITY AS t(v, n);
INSERT INTO lookups (type, value, sort)
SELECT 'lead_source', v, n FROM unnest(ARRAY['Website','Referral','LinkedIn','Google Ads','Meta Ads','Instagram','JustDial / IndiaMART','Cold outreach','Event','Clutch / Upwork','Other']) WITH ORDINALITY AS t(v, n);
INSERT INTO lookups (type, value, sort)
SELECT 'industry', v, n FROM unnest(ARRAY['Retail','E-commerce','Real estate','Healthcare','Education','Hospitality','Manufacturing','Finance','IT / SaaS','Professional services','Other']) WITH ORDINALITY AS t(v, n);
INSERT INTO lookups (type, value, sort)
SELECT 'lost_reason', v, n FROM unnest(ARRAY['Not interested','Budget too low','Went with a competitor','No response','Not a real enquiry','Other']) WITH ORDINALITY AS t(v, n);
INSERT INTO lookups (type, value, sort)
SELECT 'payment_mode', v, n FROM unnest(ARRAY['Bank transfer','UPI','Cheque','Cash','Card','Other']) WITH ORDINALITY AS t(v, n);
INSERT INTO lookups (type, value, sort)
SELECT 'expense_category', v, n FROM unnest(ARRAY['Salaries','Office rent','Software & tools','Hosting & domains','Ad spend (client)','Marketing','Freelancers / outsourcing','Travel','Utilities & internet','Taxes & fees','Other']) WITH ORDINALITY AS t(v, n);

-- Keep any service names already used in existing data.
INSERT INTO lookups (type, value)
SELECT DISTINCT 'service', s FROM (
  SELECT service AS s FROM packages UNION SELECT service FROM deals UNION SELECT service FROM projects UNION SELECT service FROM customer_packages
) x WHERE s <> '' ON CONFLICT DO NOTHING;

-- Services are now a master list, not a fixed set.
ALTER TABLE packages DROP CONSTRAINT IF EXISTS packages_service_check;
ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_service_check;
ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_service_check;

-- ---------- Expenses ----------
CREATE TABLE recurring_expenses (
  id           SERIAL PRIMARY KEY,
  name         TEXT NOT NULL,
  category     TEXT NOT NULL,
  vendor       TEXT NOT NULL DEFAULT '',
  amount       NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  gst_amount   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (gst_amount >= 0),
  day_of_month INT NOT NULL DEFAULT 1 CHECK (day_of_month BETWEEN 1 AND 28),
  payment_mode TEXT NOT NULL DEFAULT '',
  start_date   DATE NOT NULL DEFAULT current_date,
  end_date     DATE,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  notes        TEXT NOT NULL DEFAULT '',
  created_by   INT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE expenses (
  id           SERIAL PRIMARY KEY,
  expense_date DATE NOT NULL DEFAULT current_date,
  category     TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  vendor       TEXT NOT NULL DEFAULT '',
  amount       NUMERIC(14,2) NOT NULL CHECK (amount > 0),        -- before GST
  gst_amount   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (gst_amount >= 0),
  payment_mode TEXT NOT NULL DEFAULT '',
  reference    TEXT NOT NULL DEFAULT '',
  project_id   INT REFERENCES projects(id) ON DELETE SET NULL,
  customer_id  INT REFERENCES customers(id) ON DELETE SET NULL,
  recurring_id INT REFERENCES recurring_expenses(id) ON DELETE SET NULL,
  period       TEXT,                                            -- 'YYYY-MM' for entries created from a recurring expense
  created_by   INT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX expenses_date_idx ON expenses (expense_date);
CREATE UNIQUE INDEX expenses_recurring_uq ON expenses (recurring_id, period) WHERE recurring_id IS NOT NULL;
