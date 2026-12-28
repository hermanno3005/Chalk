-- People the owner invites (ADR-0014). The owner has no name here; the account that is there already is theirs.
ALTER TABLE account ADD COLUMN name TEXT;
ALTER TABLE account ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0;
UPDATE account SET is_owner = 1 WHERE id = (SELECT id FROM account ORDER BY created_at LIMIT 1);
CREATE UNIQUE INDEX one_owner ON account (is_owner) WHERE is_owner = 1;

-- A link that makes one passkey, for an account that is there or for the one it will make. So it names an
-- account without referring to it, and a newer link for the same one takes its place. Only its hash is kept.
CREATE TABLE invite (
  account_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
