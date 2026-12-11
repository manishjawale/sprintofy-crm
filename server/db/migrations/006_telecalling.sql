-- Telecalling: telecallers work a calling queue of leads, log every call, schedule call-backs
-- and book meetings for the sales team. Salespeople record how each meeting went.

-- A lead can be given to a telecaller (who calls it) separately from its owner (the salesperson).
ALTER TABLE leads ADD COLUMN telecaller_id INT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE leads ADD COLUMN call_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE leads ADD COLUMN last_call_at TIMESTAMPTZ;
ALTER TABLE leads ADD COLUMN last_call_outcome TEXT NOT NULL DEFAULT '';
ALTER TABLE leads ADD COLUMN callback_at TIMESTAMPTZ;
CREATE INDEX leads_telecaller_idx ON leads (telecaller_id);
CREATE INDEX leads_callback_idx ON leads (callback_at);

-- New lead status between Follow-up and Qualified.
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_status_check;
ALTER TABLE leads ADD CONSTRAINT leads_status_check
  CHECK (status IN ('New','Contacted','Follow-up','Meeting booked','Qualified','Converted','Lost'));

CREATE TABLE meetings (
  id            SERIAL PRIMARY KEY,
  lead_id       INT REFERENCES leads(id) ON DELETE CASCADE,
  customer_id   INT REFERENCES customers(id) ON DELETE CASCADE,
  title         TEXT NOT NULL DEFAULT '',
  starts_at     TIMESTAMPTZ NOT NULL,
  duration_min  INT NOT NULL DEFAULT 60 CHECK (duration_min BETWEEN 15 AND 480),
  mode          TEXT NOT NULL DEFAULT 'Client visit' CHECK (mode IN ('Client visit','Office visit','Video call','Phone call')),
  location      TEXT NOT NULL DEFAULT '',
  brief         TEXT NOT NULL DEFAULT '',
  assigned_to   INT NOT NULL REFERENCES users(id),
  booked_by     INT REFERENCES users(id) ON DELETE SET NULL,
  status        TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled','Done','No-show','Cancelled')),
  outcome       TEXT NOT NULL DEFAULT '',
  completed_at  TIMESTAMPTZ,
  reschedules   INT NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (lead_id IS NOT NULL OR customer_id IS NOT NULL)
);
CREATE INDEX meetings_assigned_idx ON meetings (assigned_to, starts_at);
CREATE INDEX meetings_booked_idx ON meetings (booked_by, starts_at);
CREATE INDEX meetings_lead_idx ON meetings (lead_id);

CREATE TABLE calls (
  id            SERIAL PRIMARY KEY,
  lead_id       INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  user_id       INT REFERENCES users(id) ON DELETE SET NULL,
  outcome       TEXT NOT NULL CHECK (outcome IN ('Meeting booked','Interested','Call back','No answer','Busy','Switched off','Not interested','Wrong number')),
  connected     BOOLEAN NOT NULL DEFAULT FALSE,
  notes         TEXT NOT NULL DEFAULT '',
  duration_sec  INT NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  callback_at   TIMESTAMPTZ,
  meeting_id    INT REFERENCES meetings(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX calls_lead_idx ON calls (lead_id);
CREATE INDEX calls_user_idx ON calls (user_id, created_at);

-- Roles: a new Telecaller role (unless one already exists), and meeting access for managers and sales.
INSERT INTO roles (key, name, description, permissions, is_system, sort)
SELECT 'telecaller', 'Telecaller', 'Calls leads from the calling queue, schedules call-backs and books meetings for the sales team.',
       '{calls.make,meetings.view.own}', TRUE, 35
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE key = 'telecaller' OR lower(name) = 'telecaller');

UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || '{calls.view.all,meetings.view.all,meetings.manage}'::text[]))
 WHERE key = 'manager';
UPDATE roles SET permissions = array(SELECT DISTINCT unnest(permissions || '{meetings.view.own}'::text[]))
 WHERE key = 'sales';
