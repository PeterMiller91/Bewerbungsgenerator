# Bewerbungsgenerator

Browser-App: Link zur Stellenanzeige einfügen, Deckblatt, Anschreiben und Lebenslauf bekommen. Alle Texte bleiben direkt im Blatt bearbeitbar. Ausgabe als PDF oder Word, zehn Designvorlagen.

Es gibt zwei Fassungen mit demselben Code:

- **Eigener Server** (`server/`): Anmeldung mit E-Mail und Passwort, Benutzerverwaltung, mehrere Profile je Konto, API für andere Programme, Daten je Konto getrennt.
- **Claude-Artifact**: nur die Dateien im Hauptordner, Anmeldung über das Claude-Konto.

## Auf dem eigenen Rechner starten

Voraussetzung: Node.js 22.13 oder neuer.

1. `npm ci --omit=optional --ignore-scripts`
2. `cp .env.example .env` und den `ANTHROPIC_API_KEY` eintragen (aus https://platform.claude.com)
3. `npm start`
4. Den Einrichtungscode aus der Ausgabe kopieren, http://localhost:3000 öffnen und das erste Konto anlegen. Es bekommt Adminrechte.

Ohne API-Schlüssel geht alles außer dem automatischen Schreiben und Einlesen.

## Ins Internet stellen

**Plesk mit Git:** Schritt für Schritt in [docs/PLESK.md](docs/PLESK.md).

**Docker:** Nötig ist ein Anbieter, der Docker-Container **mit dauerhaftem Speicher** und HTTPS betreibt. Reine Webspace- oder Functions-Angebote reichen nicht.

1. Repository als Docker-Dienst anlegen (`Dockerfile` ist dabei).
2. Dauerhaften Speicher unter `/data` einhängen, beschreibbar für Benutzer-ID 1000 (bei Railway stattdessen `RAILWAY_RUN_UID=0` setzen). Ohne ihn sind nach jedem Neustart alle Konten weg.
3. Variablen setzen: `ANTHROPIC_API_KEY`, `PUBLIC_URL` (die genaue `https://`-Adresse), `TRUST_PROXY=1`, wenn genau ein Proxy davor steht.
4. Starten und den Einrichtungscode aus dem Protokoll verwenden.

Nur einen Container betreiben. Zum Sichern den Dienst anhalten und den Ordner `/data` kopieren. Wer die App für andere öffnet, braucht Impressum und Datenschutzerklärung und muss angeben, dass Texte zur Verarbeitung an Anthropic gehen.

Alle Einstellungen stehen in `.env.example`. Mit `CLAUDE_MODEL` lässt sich das Modell wechseln.

## Profile

Unter „Mein Profil“ lassen sich bis zu 20 Profile anlegen, kopieren und löschen, etwa für verschiedene Berufsziele. Bei mehreren steht die Auswahl über „Bewerbung erstellen“. Jede Bewerbung merkt sich ihr Profil für Foto und Umschreiben.

## Historie

Jede Bewerbung bleibt gespeichert, bis sie gelöscht wird (auf dem eigenen Server höchstens 2000 Bewerbungen oder 60 MB je Konto). Unter „Historie“ lassen sie sich durchsuchen und öffnen, dazu gibt es Stand, Bewerbungsdatum und Notiz. Die Liste lässt sich als CSV speichern.

## Mehrere Stellen aus einer CSV-Datei

„Mehrere Stellen aus einer CSV-Datei“ nimmt bis zu 500 Links und schreibt die Bewerbungen nacheinander:

```
Firma;Link
Museum am Hafen;https://example.com/stelle/123
```

- Eine Spalte „Link“ oder „URL“ wird bevorzugt, sonst zählt der erste Link der Zeile. Trennzeichen: Semikolon, Komma oder Tabulator.
- Spalten wie „Stelle“ und „Firma“ erscheinen auf den Kacheln.
- Jede Stelle lässt sich über eine Checkbox an- und abwählen. Erstellt werden nur die ausgewählten.
- Vorschau mit Aufgaben und Anforderungen: beim Überfahren, ein Klick hält sie fest. Dafür muss die Anzeige einmal gelesen werden. Das kostet eine Claude-Anfrage, die beim Erstellen angerechnet wird.
- Doppelte Links und solche, die schon in der Historie stehen, werden übersprungen.
- Die Seite muss offen bleiben. Der Stand wird gespeichert und lässt sich später fortsetzen, auch wenn das Tageslimit erreicht war.
- Nicht lesbare Anzeigen werden markiert. Ihr Text lässt sich von Hand einfügen.

## API

Profile verwalten und Bewerbungen schreiben lassen, mit Schlüsseln aus „Konto > API-Zugang“. Beschreibung in [docs/API.md](docs/API.md).

## Benutzerverwaltung

Unter `/admin`: freischalten, sperren, löschen, Adminrechte, Protokoll (90 Tage) und Tageslimits für Claude-Anfragen: je Konto, für neue Konten und für die ganze App, jeweils auch unbegrenzt. Admins haben kein Limit, können sich aber eins setzen. Konten ohne Limit zählen beim Limit der App nicht mit; die Kosten begrenzt dann nur das Ausgabenlimit im Anthropic-Konto. E-Mails verschickt die App nicht. Neue Personen und vergessene Passwörter laufen über einen Link, der 24 Stunden und einmal gilt. Admins sehen in der App keine Inhalte anderer Konten; wer Zugriff auf den Server hat, kann die Datenbank lesen.

## Anmeldung in zwei Schritten (2FA)

Unter „Konto“ einschalten, mit jeder Authenticator-App. Dazu gibt es zehn Ersatzcodes für den Fall, dass das Handy fehlt. Unter `/admin` lässt sich 2FA für Admins oder für alle vorschreiben und für andere Konten zurücksetzen.

Kommt die einzige Admin-Person nicht mehr hinein, hilft auf dem Server `npm run 2fa-aus -- name@example.com` (im Docker-Container `node server/2fa-aus.js name@example.com`).

## Sicherheit

- Passwörter: scrypt mit eigenem Salt, mindestens 12 Zeichen
- Sitzung: zufälliges Token, nur als Hash gespeichert, Cookie `HttpOnly`, `Secure`, `SameSite`; endet nach 7 Tagen ohne Nutzung, spätestens nach 30
- 2FA mit Einmalcodes (TOTP): jeder Code gilt nur einmal, begrenzte Versuche, Ersatzcodes nur als Hash gespeichert. Das gemeinsame Geheimnis liegt lesbar in der Datenbank, der Datenordner muss also geschützt bleiben. API-Schlüssel gelten ohne 2FA-Code
- Begrenzte Anmeldeversuche, gleiche Antwort bei bekannter und unbekannter Adresse
- Herkunftsprüfung bei jeder Änderung, strenge Content-Security-Policy, keine Inhalte von Dritten im Browser
- Der Anthropic-Schlüssel bleibt auf dem Server
- Eigene API-Schlüssel: nur als Hash gespeichert, Erstellen nur mit Passwort, gelten nur für `/api/v1` und sind dort der einzige Zugang
- `npm audit` meldet pdf.js 3.11 (Codeausführung über präparierte PDFs). Der betroffene Weg ist mit `isEvalSupported: false` und der Content-Security-Policy abgeschaltet.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html`, `style.css`, `app.js` | Oberfläche und Ablauf |
| `templates.js`, `doc.css`, `fonts/` | Designvorlagen, Seitenumbruch, Schriften (OFL, siehe `fonts/LICENSE.txt`) |
| `generate.js` | Kern des Generators: Prompts und Aufbau, für Browser und Server |
| `export.js` | PDF, Word, Lebenslauf einlesen |
| `server/index.js` | Wege, Konten, Verwaltung |
| `server/api.js` | Schnittstelle `/api/v1` |
| `app.cjs`, `deploy/plesk.sh`, `public/` | Start, Aktualisierung und leerer Dokumentenstamm für Plesk |
| `server/twofa.js`, `server/2fa-aus.js` | Einmalcodes, Ersatzcodes, Notausgang |
| `server/security.js`, `server/db.js`, `server/ai.js` | Passwörter und Limits, SQLite, Claude |
| `server/web/` | Anmeldung, Konto, Benutzerverwaltung |
| `server/*test*.js` | Tests: `npm test` |
