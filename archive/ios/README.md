# The iPhone app, archived

Chalk as it was before it became the web app in [`web/`](../../web)
([ADR-0011](../../docs/adr/0011-chalk-is-a-web-app-on-cloudflare.md)): SwiftUI and SwiftData, version 3.0.0 of
the store, backups of version 3. Archived on 23 December 2026, once the numbers in the web app had been checked
against it. It is kept, not maintained: nothing here is changed, and nothing outside depends on it.

| Path | What it is |
|---|---|
| `Chalk/` | The Xcode project, the app and its tests |
| `scripts/check` | Builds it and runs the tests on a simulator. CI ran this too, with Xcode 27.1 on an `xcode-27` runner |
| `scripts/screenshots` | Took the App Store screenshots |
| `docs/store-listing/` | The App Store listing that was never submitted |

## Running it again

On a Mac with Xcode 27, open `Chalk/Chalk.xcodeproj` and run it on the phone, or run `scripts/check` here. The
project stands on its own, so it works from this folder as it did from the root. SPEC §2 says how signing works.

A backup made in either app restores in the other, as long as the web app still writes version 3.
