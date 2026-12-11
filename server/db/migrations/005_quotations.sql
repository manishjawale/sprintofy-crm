-- Quotations (estimates / proposals with prices). A quote is for a customer or a lead, can be sent,
-- accepted or rejected (by staff or by the customer in the portal) and turned into an invoice.

CREATE TABLE quotations (
  id             SERIAL PRIMARY KEY,
  number         TEXT NOT NULL UNIQUE,
  title          TEXT NOT NULL DEFAULT '',
  customer_id    INT REFERENCES customers(id) ON DELETE CASCADE,
  lead_id        INT REFERENCES leads(id) ON DELETE SET NULL,
  deal_id        INT REFERENCES deals(id) ON DELETE SET NULL,
  -- Who the quote is addressed to, copied when it is created so it prints the same later.
  client_name    TEXT NOT NULL,
  contact_name   TEXT NOT NULL DEFAULT '',
  email          TEXT NOT NULL DEFAULT '',
  phone          TEXT NOT NULL DEFAULT '',
  address        TEXT NOT NULL DEFAULT '',
  gstin          TEXT NOT NULL DEFAULT '',
  issue_date     DATE NOT NULL DEFAULT current_date,
  valid_until    DATE NOT NULL,
  status         TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft','Sent','Accepted','Rejected')),
  tax_rate       NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  discount_pct   NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  subtotal       NUMERIC(14,2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  tax_amount     NUMERIC(14,2) NOT NULL DEFAULT 0,
  total          NUMERIC(14,2) NOT NULL DEFAULT 0,
  one_time_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  monthly_total  NUMERIC(14,2) NOT NULL DEFAULT 0,
  intro          TEXT NOT NULL DEFAULT '',
  terms          TEXT NOT NULL DEFAULT '',
  notes          TEXT NOT NULL DEFAULT '',
  owner_id       INT NOT NULL REFERENCES users(id),
  created_by     INT REFERENCES users(id) ON DELETE SET NULL,
  sent_at        TIMESTAMPTZ,
  responded_at   TIMESTAMPTZ,
  responded_by   TEXT NOT NULL DEFAULT '',
  response_note  TEXT NOT NULL DEFAULT '',
  invoice_id     INT REFERENCES invoices(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (customer_id IS NOT NULL OR lead_id IS NOT NULL)
);
CREATE INDEX quotations_customer_idx ON quotations (customer_id);
CREATE INDEX quotations_lead_idx ON quotations (lead_id);
CREATE INDEX quotations_owner_idx ON quotations (owner_id);

CREATE TABLE quotation_items (
  id            SERIAL PRIMARY KEY,
  quotation_id  INT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  package_id    INT REFERENCES packages(id) ON DELETE SET NULL,
  kind          TEXT NOT NULL DEFAULT 'one_time' CHECK (kind IN ('one_time','monthly')),
  description   TEXT NOT NULL,
  details       TEXT NOT NULL DEFAULT '',
  quantity      NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  rate          NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (rate >= 0),
  amount        NUMERIC(14,2) NOT NULL DEFAULT 0,
  sort          INT NOT NULL DEFAULT 0
);
CREATE INDEX quotation_items_q_idx ON quotation_items (quotation_id);

-- Default access: managers handle every quote, sales handle their own.
UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || '{quotes.view.all,quotes.manage.all}'::text[]))
 WHERE key = 'manager';
UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || '{quotes.view.own,quotes.manage.own}'::text[]))
 WHERE key = 'sales';
