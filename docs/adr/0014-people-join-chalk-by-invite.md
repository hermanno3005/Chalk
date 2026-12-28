# People join Chalk by invite

This amends ADR-0011, under which Chalk had one account and nothing was built for other people. Chalk
is now for its owner and the people the owner invites. Each has an account and a record of their own.

The owner makes an **invite**: a link for one named person, good once and for seven days. Opening it
makes a passkey, and with it the account. The same kind of link, made again for someone who is already
there, gives them a new passkey when they have lost theirs. The setup code stays, for the owner alone.

## Considered options

- **Open sign-up.** Rejected for now. It needs limits against abuse, a way back in without anyone to
  ask, and OAuth in place of the reader link. An invite needs none of these, because the owner knows
  who is there.
- **Handing out the setup code.** Rejected. It is one secret for everyone, it can't be taken back from
  one person, and it opens the owner's own account.
- **Recovery by mail.** Rejected. Chalk stores no addresses and sends no mail. The owner is the way back.

## Consequences

- **The owner can remove an account but not look into it from the app.** Whoever runs the database can
  still read it, and the privacy page says so.
- **Deleting an account is immediate and complete**: record, passkeys, devices, reader link and nightly
  backups. Cloudflare's own Time Travel still holds the database's past for some days.
- **Whoever has an unused recovery link can get into that account**, so it is good once, is replaced by
  a newer one, and only its hash is kept.
- **ADR-0013 stands.** Each account has its own reader link, off until made. OAuth remains the thing to
  build before strangers can join.
