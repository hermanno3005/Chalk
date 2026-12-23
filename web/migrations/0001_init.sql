-- One row per account. Its revision counts every push, and is what a device's cursor points into.
CREATE TABLE account (
  id TEXT PRIMARY KEY,
  rev INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE passkey (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  transports TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- What a passkey is asked to sign, good once and for a few minutes.
CREATE TABLE challenge (
  value TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- The cookie holds the token; only its hash is kept.
CREATE TABLE session (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- Every row of every record. No data is a row that was deleted.
CREATE TABLE record (
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT,
  changed_at INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  PRIMARY KEY (account_id, collection, id)
) WITHOUT ROWID;

CREATE INDEX record_by_rev ON record (account_id, rev);
