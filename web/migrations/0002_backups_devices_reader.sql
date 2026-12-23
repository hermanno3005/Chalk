-- What Chalk copies aside each night, whole (ADR-0012). Its rows are in parts, as JSON lists.
CREATE TABLE backup (
  account_id TEXT NOT NULL REFERENCES account (id) ON DELETE CASCADE,
  made_at INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  entries INTEGER NOT NULL,
  PRIMARY KEY (account_id, made_at)
) WITHOUT ROWID;

CREATE TABLE backup_part (
  account_id TEXT NOT NULL,
  made_at INTEGER NOT NULL,
  part INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (account_id, made_at, part),
  FOREIGN KEY (account_id, made_at) REFERENCES backup (account_id, made_at) ON DELETE CASCADE
);

-- What the list of devices says of each. Sessions from before have neither until they are next used.
ALTER TABLE session ADD COLUMN name TEXT;
ALTER TABLE session ADD COLUMN seen_at INTEGER;

-- What signs a challenge, so handing one out writes nothing. From now on `challenge` holds the spent ones.
CREATE TABLE signing_key (value TEXT NOT NULL);
INSERT INTO signing_key (value) VALUES (hex(randomblob(32)));

-- The one link an account can be read through (ADR-0013). Only its hash is kept.
CREATE TABLE reader (
  account_id TEXT PRIMARY KEY REFERENCES account (id) ON DELETE CASCADE,
  key_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  seen_at INTEGER
);
