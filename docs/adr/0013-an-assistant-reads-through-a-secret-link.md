# An assistant reads the record through a secret link

Chalk answers what you have proven, and deliberately draws no trends and plans nothing (SPEC §11).
Questions such as *where am I stuck* are better put to an assistant that can read the entries. So an
account can have one **reader link**: an address under `/mcp/` that speaks the Model Context Protocol
and offers two tools, an overview and the entries. It can only read.

The key is part of the address. Whoever has the link has the record, so it is shown once, only its hash
is kept, making a new one ends the old, and it can be turned off. Requests are not logged, since the
log would hold the key.

## Considered options

- **OAuth.** The proper way for a service with strangers in it. Rejected for one account: it needs a
  client registry, a consent screen and token refresh, all of them security code of our own, to guard
  a list of lifts. It is the thing to build when Chalk has other people.
- **Pasting a backup into a chat.** Works today and stays possible, but it is stale by the next session.
- **An assistant inside Chalk.** Rejected. It would need an API key and a bill of its own, and a
  place on the screen, for something that is better asked where the conversation already is.

## Consequences

- **The overview is worked out by the same code the app draws from**, so the two can't disagree, with
  one exception: the worker counts days in UTC, so training between midnight and two may fall on
  another visit than it does on the phone.
- **What the assistant reads leaves Chalk**, for whichever service the link was given to.
