-- Sprintofy CRM — initial schema (PostgreSQL 14+)

CREATE TABLE users (
  id             SERIAL PRIMARY KEY,
  name           TEXT NOT NULL,
  email          TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('admin','manager','sales','operations')),
  title          TEXT NOT NULL DEFAULT '',
  phone          TEXT NOT NULL DEFAULT '',
  monthly_target NUMERIC(14,2) NOT NULL DEFAULT 0,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));

-- Teams are optional groupings of users (e.g. "Web delivery", "SEO squad").
CREATE TABLE teams (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  lead_id     INT REFERENCES users(id) ON DELETE SET NULL,
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX teams_name_uq ON teams (lower(name));

CREATE TABLE team_members (
  team_id INT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE deals (
  id             SERIAL PRIMARY KEY,
  title          TEXT NOT NULL,
  client_name    TEXT NOT NULL,
  contact_name   TEXT NOT NULL DEFAULT '',
  contact_phone  TEXT NOT NULL DEFAULT '',
  contact_email  TEXT NOT NULL DEFAULT '',
  service        TEXT NOT NULL CHECK (service IN ('Website development','Digital marketing','Custom software','Mobile app')),
  source         TEXT NOT NULL DEFAULT '',
  value          NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (value >= 0),
  stage          TEXT NOT NULL DEFAULT 'Lead' CHECK (stage IN ('Lead','Qualified','Proposal sent','Negotiation','Won','Lost')),
  expected_close DATE,
  closed_on      DATE,
  lost_reason    TEXT NOT NULL DEFAULT '',
  notes          TEXT NOT NULL DEFAULT '',
  owner_id       INT NOT NULL REFERENCES users(id),
  created_by     INT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX deals_owner_idx ON deals (owner_id);
CREATE INDEX deals_stage_idx ON deals (stage);
CREATE INDEX deals_closed_idx ON deals (closed_on);

CREATE TABLE deal_notes (
  id         SERIAL PRIMARY KEY,
  deal_id    INT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
  user_id    INT REFERENCES users(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL DEFAULT 'Note' CHECK (kind IN ('Call','Email','Meeting','WhatsApp','Note','Stage change')),
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX deal_notes_deal_idx ON deal_notes (deal_id);

CREATE TABLE projects (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  client_name TEXT NOT NULL DEFAULT '',
  service     TEXT NOT NULL CHECK (service IN ('Website development','Digital marketing','Custom software','Mobile app')),
  deal_id     INT REFERENCES deals(id) ON DELETE SET NULL,
  manager_id  INT REFERENCES users(id) ON DELETE SET NULL,
  team_id     INT REFERENCES teams(id) ON DELETE SET NULL,
  status      TEXT NOT NULL DEFAULT 'Planning' CHECK (status IN ('Planning','Design','Development','Testing','Ongoing','On hold','Completed')),
  progress    INT NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  start_date  DATE,
  due_date    DATE,
  budget      NUMERIC(14,2) NOT NULL DEFAULT 0,
  notes       TEXT NOT NULL DEFAULT '',
  created_by  INT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A task can be assigned to any number of people, and optionally tagged with a team.
CREATE TABLE tasks (
  id           SERIAL PRIMARY KEY,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  project_id   INT REFERENCES projects(id) ON DELETE SET NULL,
  team_id      INT REFERENCES teams(id) ON DELETE SET NULL,
  priority     TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low','Medium','High','Urgent')),
  status       TEXT NOT NULL DEFAULT 'To do' CHECK (status IN ('To do','In progress','Review','Done')),
  due_date     DATE,
  completed_at TIMESTAMPTZ,
  created_by   INT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tasks_team_idx ON tasks (team_id);
CREATE INDEX tasks_project_idx ON tasks (project_id);

CREATE TABLE task_assignees (
  task_id INT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX task_assignees_user_idx ON task_assignees (user_id);

CREATE TABLE task_comments (
  id         SERIAL PRIMARY KEY,
  task_id    INT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id    INT REFERENCES users(id) ON DELETE SET NULL,
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX task_comments_task_idx ON task_comments (task_id);
