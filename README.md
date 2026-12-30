# Bewerbungsgenerator

Browser-App: Link zur Stellenanzeige einfügen, Deckblatt, Anschreiben und Lebenslauf bekommen. Alle Texte bleiben direkt im Blatt bearbeitbar. Ausgabe als PDF oder Word, zehn Designvorlagen.

Es gibt zwei Fassungen mit demselben Code:

- **Eigener Server** (`server/`): Anmeldung mit E-Mail und Passwort, Benutzerverwaltung, Daten je Konto getrennt.
- **Claude-Artifact**: nur die Dateien im Hauptordner, Anmeldung über das Claude-Konto.

## Auf dem eigenen Rechner starten

Voraussetzung: Node.js 22.13 oder neuer.

1. `npm ci --omit=optional --ignore-scripts`
2. `cp .env.example .env` und den `ANTHROPIC_API_KEY` eintragen (aus https://platform.claude.com)
3. `npm start`
4. Den Einrichtungscode aus der Ausgabe kopieren, http://localhost:3000 öffnen und das erste Konto anlegen. Es bekommt Adminrechte.

Ohne API-Schlüssel geht alles außer dem automatischen Schreiben und Einlesen.

## Ins Internet stellen

Nötig ist ein Anbieter, der Docker-Container **mit dauerhaftem Speicher** und HTTPS betreibt. Reine Webspace- oder Functions-Angebote reichen nicht.

1. Repository als Docker-Dienst anlegen (`Dockerfile` ist dabei).
2. Dauerhaften Speicher unter `/data` einhängen, beschreibbar für Benutzer-ID 1000 (bei Railway stattdessen `RAILWAY_RUN_UID=0` setzen). Ohne ihn sind nach jedem Neustart alle Konten weg.
3. Variablen setzen: `ANTHROPIC_API_KEY`, `PUBLIC_URL` (die genaue `https://`-Adresse), `TRUST_PROXY=1`, wenn genau ein Proxy davor steht.
4. Starten und den Einrichtungscode aus dem Protokoll verwenden.

Nur eine Instanz betreiben. Zum Sichern den Dienst anhalten und den Ordner `/data` kopieren. Wer die App für andere öffnet, braucht Impressum und Datenschutzerklärung und muss angeben, dass Texte zur Verarbeitung an Anthropic gehen.

Alle Einstellungen stehen in `.env.example`. Mit `CLAUDE_MODEL` lässt sich das Modell wechseln.

## Benutzerverwaltung

Unter `/admin`: freischalten, sperren, löschen, Adminrechte, Tageslimit für Claude-Anfragen, Protokoll (90 Tage). E-Mails verschickt die App nicht. Neue Personen und vergessene Passwörter laufen über einen Link, der 24 Stunden und einmal gilt. Admins sehen in der App keine Inhalte anderer Konten; wer Zugriff auf den Server hat, kann die Datenbank lesen.

## Sicherheit

- Passwörter: scrypt mit eigenem Salt, mindestens 12 Zeichen
- Sitzung: zufälliges Token, nur als Hash gespeichert, Cookie `HttpOnly`, `Secure`, `SameSite`; endet nach 7 Tagen ohne Nutzung, spätestens nach 30
- Begrenzte Anmeldeversuche, gleiche Antwort bei bekannter und unbekannter Adresse
- Herkunftsprüfung bei jeder Änderung, strenge Content-Security-Policy, keine Inhalte von Dritten im Browser
- Der API-Schlüssel bleibt auf dem Server
- `npm audit` meldet pdf.js 3.11 (Codeausführung über präparierte PDFs). Der betroffene Weg ist mit `isEvalSupported: false` und der Content-Security-Policy abgeschaltet.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html`, `style.css`, `app.js` | Oberfläche und Ablauf |
| `templates.js`, `doc.css`, `fonts/` | Designvorlagen, Seitenumbruch, Schriften (OFL, siehe `fonts/LICENSE.txt`) |
| `export.js` | PDF, Word, Lebenslauf einlesen |
| `server/index.js` | Wege, Konten, Verwaltung |
| `server/security.js`, `server/db.js`, `server/ai.js` | Passwörter und Limits, SQLite, Claude |
| `server/web/` | Anmeldung, Konto, Benutzerverwaltung |
| `server/test.js` | Tests: `npm test` |
