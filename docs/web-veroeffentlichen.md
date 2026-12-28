# Chalk online stellen

Einmal einrichten, danach läuft Chalk unter `https://chalk.hermann-aust.com` auf jedem Gerät.
Gebraucht wird ein Mac mit [Node.js](https://nodejs.org) (Version 22 oder neuer) und das Cloudflare-Konto,
in dem `hermann-aust.com` schon liegt. Alles unten läuft im Ordner `web`.

Soll Chalk unter einer anderen Adresse laufen, ändere sie **vor** Schritt 2 in `web/wrangler.jsonc` unter
`routes`. Die Passkeys hängen an der Adresse: Wer sie später ändert, muss neue anlegen.

## 1. Vorbereiten

```bash
cd web
```

```bash
npm ci
```

```bash
npx wrangler login
```

Es öffnet sich der Browser. Dort Cloudflare den Zugriff erlauben.

## 2. Veröffentlichen

```bash
npm run deploy
```

Das baut die Seite, legt beim ersten Mal die Datenbank `chalk` an, richtet die Adresse samt Zertifikat ein
und erstellt die Tabellen. Fragt Wrangler nach dem Anlegen der Datenbank oder nach den Migrationen, beides
bestätigen. Bis die Adresse zum ersten Mal erreichbar ist, können ein paar Minuten vergehen.

## 3. Einrichtungscode festlegen

Nur wer diesen Code kennt, kann einen Passkey anlegen. Ein guter Code entsteht so:

```bash
openssl rand -hex 16
```

Den Code im Passwortmanager ablegen und dann hier eintragen, wenn danach gefragt wird:

```bash
npx wrangler secret put SETUP_CODE
```

Oder ohne Terminal: im Cloudflare-Dashboard unter **Workers & Pages → chalk → Settings → Variables and Secrets**
mit **Add** ein **Secret** namens `SETUP_CODE` anlegen und mit **Deploy** übernehmen.

Er muss mindestens 16 Zeichen haben. Du brauchst ihn nur noch, wenn du einmal keinen Passkey mehr hast.

## 4. Auf dem iPhone einrichten

1. `https://chalk.hermann-aust.com` in Safari öffnen.
2. **Teilen → Zum Home-Bildschirm** wählen und Chalk ab jetzt über das neue Symbol öffnen. Safari und das
   Symbol merken sich die Anmeldung getrennt, deshalb zuerst dieser Schritt.
3. **Setup code…** antippen, den Code eingeben, **Create a passkey**, Face ID bestätigen.

Auf jedem weiteren Gerät, das denselben iCloud-Schlüsselbund nutzt, genügt **Sign in with a passkey**.

## 5. Bisherige Daten übernehmen

1. In der iPhone-App: **Settings → Make a backup** und die Datei in *Dateien* sichern. Ein frisches Backup
   nehmen, damit nichts fehlt.
2. In der Web-App auf der Seite *Pick your units* **Restore from a backup…** antippen (später auch unter
   **Settings**) und die Datei auswählen.
3. Vergleichen, ob ein paar Übungen dieselben Zahlen zeigen, und erst danach die alte App löschen.

Ein Restore ersetzt alles, was in der Web-App steht, auf allen Geräten.

## Neue Versionen

Nach jeder Änderung wieder:

```bash
npm run deploy
```

Offene Geräte suchen bei jedem Zurückkehren nach einer neuen Version und übernehmen sie von selbst, sobald kein
Fenster offen ist und gerade niemand tippt.

### Aus einer Claude-Sitzung

In einer Cloud-Sitzung mit gespeichertem Cloudflare-Token geht der normale Weg nicht, weil der Upload der
Seitendateien einen eigenen Schlüssel braucht, den der Token dort überschreibt. Dafür gibt es:

```bash
npm run deploy:bundled
```

Das packt die Seitendateien mit in den Worker. Beide Wege dürfen sich abwechseln.

### Automatisch von GitHub

Wer nicht jedes Mal das Terminal öffnen will: im Cloudflare-Dashboard beim Worker `chalk` unter
**Settings → Builds** das Repository verbinden, mit Root directory `web`, leerem Build command und Deploy command
`npm run deploy`. Meldet der Build bei den Migrationen fehlende Rechte, fehlt dem Build-Token **D1 → Edit**. Das
lässt sich im Cloudflare-Profil unter **API Tokens** ergänzen.

## Claude nach dem Training fragen

1. In Chalk **Settings → Access for Claude → Make a link** und den Link kopieren. Er wird nur einmal angezeigt.
2. Auf claude.ai unter **Settings → Connectors** einen eigenen Connector hinzufügen und den Link als Adresse
   einsetzen. Eine Anmeldung ist nicht nötig.
3. Im Chat den Connector einschalten und fragen, zum Beispiel: *Wo stagniere ich seit zwei Monaten?*

Der Link kann nur lesen. Wer ihn hat, sieht aber alles, was geloggt wurde: nicht weitergeben. Mit **Turn off** ist
er sofort ungültig.

## Andere einladen

1. Vorher einmal **Settings → Privacy** lesen und prüfen, ob alles stimmt. Der Text steht in `web/src/ui/privacy.tsx`.
2. **Settings → People → Invite someone…**, den Namen eingeben und die Nachricht mit **Share…** oder **Copy message**
   weitergeben. Der Link gilt einmal und sieben Tage. Darin steht auch, wie Chalk auf den Home-Bildschirm kommt.
3. Wer eingeladen ist, legt damit einen Passkey an und hat dann einen eigenen Bestand.

Du siehst die Namen und wann jemand Chalk zuletzt benutzt hat, sonst nichts. Hat jemand den Passkey verloren: den
Namen antippen und **Make a new link**. Mit **Remove…** werden das Konto und alles darin sofort gelöscht. Den
Einrichtungscode nie weitergeben, er öffnet dein eigenes Konto.

## Wenn etwas klemmt

| Was | Was hilft |
| --- | --- |
| „No setup code is in place.“ | Schritt 3 fehlt, oder der Code hat weniger als 16 Zeichen. |
| Passkey verloren | Du selbst: mit dem Einrichtungscode einen neuen anlegen. Alle anderen: über einen neuen Link von dir. Die Daten bleiben. |
| „Something went wrong.“ gleich nach dem Veröffentlichen | Die Tabellen fehlen: `npx wrangler d1 migrations apply chalk --remote` |
| Gerät verloren | **Settings → Devices** und es dort abmelden. Was schon darauf liegt, bleibt dort, bis Chalk gelöscht ist. |
| Daten versehentlich gelöscht oder überschrieben | **Settings → Nightly backups** und die Nacht davor wählen. Cloudflare kann die Datenbank außerdem auf einen früheren Zeitpunkt der letzten Tage zurücksetzen (D1 *Time Travel*). |
