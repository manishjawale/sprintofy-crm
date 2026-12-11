-- People given a temporary password (new accounts, admin resets) must choose their own at next sign-in.
ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
