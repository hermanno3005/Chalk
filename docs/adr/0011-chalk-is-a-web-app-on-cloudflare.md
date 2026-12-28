# Chalk is a web app on Cloudflare

This replaces the App Store posture of SPEC §15, and *No backend, no accounts* in SPEC §1.
Chalk was built so that a paid developer account was the only thing between it and the App
Store. That goal is dropped: Chalk is hosted and runs in the browser, so nothing about it
depends on Apple's signing, its review or its seven-day profiles. It keeps its look, its words
and its derivations.

SwiftUI and SwiftData have no web target, so the app is written again in TypeScript under
`web/`, on one Cloudflare Worker that serves the page and a small API over a D1 database.
Cloudflare already hosts Hermann's site, so there is no new provider.

- **The database is authoritative, and every device holds a full copy.** Gyms have bad
  reception, so an entry is written to the device first and **synced** when it can be.
- **A passkey signs you in.** There is no password and no mail. A setup code, held as a Worker
  secret, is what lets a first passkey be made, or a new one when every passkey is lost.
- **One account today, more later.** Every row carries its account. Nothing else is built for
  other people: no sign-up, no sharing, no roles. (Amended by ADR-0014: people join by invite.)

## Considered options

- **Local-only in the browser.** Rejected. It is the phone-only store again, and worse: a
  browser may clear a site's storage.
- **Online only.** Rejected. A log that fails at the rack is a lift not recorded.
- **Supabase.** Rejected. A free project is paused after about a week without activity.
- **Cloudflare Access with mailed codes.** Rejected for comfort, in favour of passkeys. It would
  have meant less security code of our own.
- **Swift compiled to WebAssembly.** Rejected. SwiftUI, Charts and SwiftData do not come along,
  so only the derivations would survive, behind a much larger download.

## Consequences

- **The last write to a row wins, by row.** Two devices changing the same entry keep the later
  change. A merge and a change to gym-bound leave an **alias** behind, so an entry logged offline
  against the old machine still lands on the right one.
- **A convert is not safe against an entry logged offline on a second device.** That entry
  arrives still on the old scale. Sync the other device before converting.
- **ADR-0001 is retired** with the Swift app. Its rule that identity is a UUID and uniqueness is
  the app's job carries over, because sync needs it for the same reason.
- **ADR-0010 stands**, and ADR-0012 adds nightly backups to it. The backup file is the same file, byte for byte, and it is how the phone's
  history moves over.
- **Gone with the platform**: Siri, Spotlight, Shortcuts, rep-max cards, haptics and audio
  graphs.
- **The Swift app is archived, never deleted.** It was moved to `archive/ios/` on 2026-12-23, unchanged, once
  its numbers and the web app's had been found to agree. CI no longer builds it.
