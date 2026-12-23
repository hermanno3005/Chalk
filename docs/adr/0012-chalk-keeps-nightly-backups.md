# Chalk keeps nightly backups in the account

This amends ADR-0010, which had Chalk keep no backup of its own and rejected making one before a
restore. Both rested on there being nowhere but the phone's own files to put them. There is a server
now, and it brought a new way to lose everything: a restore by mistake, or a convert that is
regretted, reaches every device within seconds.

Each night the account's record is copied aside, unless nothing has changed since the last copy. The
last 30 are kept. A restore over a library that is not empty first puts what it replaces among them.
Settings lists them, and restoring one goes through the same file, the same question and the same
code as a backup of your own.

## Considered options

- **Cloudflare's own Time Travel.** Not enough alone. It turns the whole database back, for every
  account, from a terminal, for 7 days on the free plan. It stays the way out when Chalk itself breaks.
- **Every earlier version of every row.** Rejected. It could go back to any minute, but it needs rules
  of its own for reading the past. A copy is the record, and is restored like any other.
- **Files in object storage.** Rejected for now. It would survive the loss of the database, but it is
  another service to set up, for a few hundred kilobytes a night.

## Consequences

- **The backups live in the same database as the record.** They guard against mistakes, not against
  losing the Cloudflare account. The file you make yourself is still the one that does.
- **The database does the copying**, in one statement, so it takes no time in the worker however long
  the history gets.
- **A restore made offline puts nothing aside**, since it can't be known what the account holds. The
  last nightly backup is then the way back.
