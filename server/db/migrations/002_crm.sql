-- Sprintofy CRM — leads, customers, packages, billing, customer portal

-- Deals now start at "Qualified" (raw enquiries live in Leads).
ALTER TABLE deals DROP CONSTRAINT IF EXISTS deals_stage_check;
UPDATE deals SET stage = 'Qualified' WHERE stage = 'Lead';
ALTER TABLE deals ALTER COLUMN stage SET DEFAULT 'Qualified';
ALTER TABLE deals ADD CONSTRAINT deals_stage_check CHECK (stage IN ('Qualified','Proposal sent','Negotiation','Won','Lost'));

-- Customers can sign in to the portal.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin','manager','sales','operations','customer'));

-- ---------- Leads ----------
CREATE TABLE leads (
  id                SERIAL PRIMARY KEY,
  name              TEXT NOT NULL,
  company           TEXT NOT NULL DEFAULT '',
  phone             TEXT NOT NULL DEFAULT '',
  email             TEXT NOT NULL DEFAULT '',
  city              TEXT NOT NULL DEFAULT '',
  source            TEXT NOT NULL DEFAULT '',
  service           TEXT NOT NULL DEFAULT '',
  requirement       TEXT NOT NULL DEFAULT '',
  budget            NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (budget >= 0),
  status            TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New','Contacted','Follow-up','Qualified','Converted','Lost')),
  lost_reason       TEXT NOT NULL DEFAULT '',
  owner_id          INT REFERENCES users(id) ON DELETE SET NULL,
  next_follow_up    DATE,
  last_contacted_at TIMESTAMPTZ,
  converted_at      TIMESTAMPTZ,
  deal_id           INT REFERENCES deals(id) ON DELETE SET NULL,
  created_by        INT REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX leads_owner_idx ON leads (owner_id);
CREATE INDEX leads_status_idx ON leads (status);
CREATE INDEX leads_follow_idx ON leads (next_follow_up);

-- ---------- Customers ----------
CREATE TABLE customers (
  id                 SERIAL PRIMARY KEY,
  name               TEXT NOT NULL,
  contact_name       TEXT NOT NULL DEFAULT '',
  email              TEXT NOT NULL DEFAULT '',
  phone              TEXT NOT NULL DEFAULT '',
  alt_phone          TEXT NOT NULL DEFAULT '',
  website            TEXT NOT NULL DEFAULT '',
  industry           TEXT NOT NULL DEFAULT '',
  gstin              TEXT NOT NULL DEFAULT '',
  address            TEXT NOT NULL DEFAULT '',
  city               TEXT NOT NULL DEFAULT '',
  state              TEXT NOT NULL DEFAULT '',
  status             TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),
  account_manager_id INT REFERENCES users(id) ON DELETE SET NULL,
  lead_id            INT REFERENCES leads(id) ON DELETE SET NULL,
  notes              TEXT NOT NULL DEFAULT '',
  created_by         INT REFERENCES users(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX customers_am_idx ON customers (account_manager_id);

ALTER TABLE leads ADD COLUMN customer_id INT REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN customer_id INT REFERENCES customers(id) ON DELETE CASCADE;
ALTER TABLE users ADD CONSTRAINT users_customer_link CHECK ((role = 'customer') = (customer_id IS NOT NULL));
ALTER TABLE deals ADD COLUMN customer_id INT REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE deals ADD COLUMN lead_id INT REFERENCES leads(id) ON DELETE SET NULL;

-- ---------- Package catalogue (defined by the super admin) ----------
CREATE TABLE packages (
  id             SERIAL PRIMARY KEY,
  name           TEXT NOT NULL,
  service        TEXT NOT NULL CHECK (service IN ('Website development','Digital marketing','Custom software','Mobile app')),
  billing_type   TEXT NOT NULL CHECK (billing_type IN ('one_time','monthly','monthly_plus_one_time')),
  one_time_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (one_time_price >= 0),
  monthly_price  NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monthly_price >= 0),
  description    TEXT NOT NULL DEFAULT '',
  features       TEXT NOT NULL DEFAULT '',
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX packages_name_uq ON packages (lower(name));

-- ---------- Packages a customer has taken (prices copied so later catalogue changes don't rewrite history) ----------
CREATE TABLE customer_packages (
  id             SERIAL PRIMARY KEY,
  customer_id    INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  package_id     INT REFERENCES packages(id) ON DELETE SET NULL,
  name           TEXT NOT NULL,
  service        TEXT NOT NULL,
  billing_type   TEXT NOT NULL CHECK (billing_type IN ('one_time','monthly','monthly_plus_one_time')),
  one_time_price NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (one_time_price >= 0),
  monthly_price  NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monthly_price >= 0),
  start_date     DATE NOT NULL DEFAULT current_date,
  end_date       DATE,
  status         TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Paused','Cancelled','Completed')),
  notes          TEXT NOT NULL DEFAULT '',
  created_by     INT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX customer_packages_cust_idx ON customer_packages (customer_id);

ALTER TABLE projects ADD COLUMN customer_id INT REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE projects ADD COLUMN customer_package_id INT REFERENCES customer_packages(id) ON DELETE SET NULL;
CREATE INDEX projects_customer_idx ON projects (customer_id);

-- Tasks can be shown to the customer in their portal; comments can be internal-only.
ALTER TABLE tasks ADD COLUMN client_visible BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE task_comments ADD COLUMN is_internal BOOLEAN NOT NULL DEFAULT FALSE;

-- ---------- Activity log for leads and customers ----------
CREATE TABLE activities (
  id          SERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('lead','customer')),
  entity_id   INT NOT NULL,
  user_id     INT REFERENCES users(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL DEFAULT 'Note',
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX activities_entity_idx ON activities (entity_type, entity_id);

-- ---------- Billing ----------
CREATE TABLE invoices (
  id          SERIAL PRIMARY KEY,
  number      TEXT NOT NULL UNIQUE,
  customer_id INT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  issue_date  DATE NOT NULL DEFAULT current_date,
  due_date    DATE NOT NULL DEFAULT current_date,
  status      TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Sent','Partially paid','Paid','Cancelled')),
  subtotal    NUMERIC(14,2) NOT NULL DEFAULT 0,
  tax_rate    NUMERIC(5,2) NOT NULL DEFAULT 18 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  tax_amount  NUMERIC(14,2) NOT NULL DEFAULT 0,
  total       NUMERIC(14,2) NOT NULL DEFAULT 0,
  paid_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  notes       TEXT NOT NULL DEFAULT '',
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX invoices_customer_idx ON invoices (customer_id);
CREATE INDEX invoices_status_idx ON invoices (status);

CREATE TABLE invoice_items (
  id                  SERIAL PRIMARY KEY,
  invoice_id          INT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  customer_package_id INT REFERENCES customer_packages(id) ON DELETE SET NULL,
  kind                TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('one_time','monthly','other')),
  period              TEXT,                      -- 'YYYY-MM' for monthly charges
  description         TEXT NOT NULL,
  quantity            NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  rate                NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  amount              NUMERIC(14,2) NOT NULL DEFAULT 0,
  sort                INT NOT NULL DEFAULT 0
);
CREATE INDEX invoice_items_cp_idx ON invoice_items (customer_package_id, kind, period);

CREATE TABLE payments (
  id          SERIAL PRIMARY KEY,
  invoice_id  INT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount      NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  paid_on     DATE NOT NULL DEFAULT current_date,
  mode        TEXT NOT NULL DEFAULT 'Bank transfer',
  reference   TEXT NOT NULL DEFAULT '',
  recorded_by INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX payments_invoice_idx ON payments (invoice_id);

-- ---------- Company settings (invoice header, tax, bank details) ----------
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);
INSERT INTO settings (key, value) VALUES ('company', '{
  "name": "Sprintofy",
  "address": "",
  "gstin": "",
  "phone": "",
  "email": "",
  "website": "",
  "bank_details": "",
  "invoice_prefix": "INV",
  "default_tax_rate": 18,
  "invoice_due_days": 7,
  "invoice_footer": "Thank you for your business."
}');
