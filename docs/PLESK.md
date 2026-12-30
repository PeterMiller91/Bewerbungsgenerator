# Auf Plesk betreiben

Voraussetzungen: Plesk auf Linux mit den Erweiterungen **Git** und **Node.js Toolkit**, darin Node.js 22.13 oder neuer, dazu eine (Sub-)Domain mit gültigem HTTPS-Zertifikat (z. B. Let's Encrypt).

Im Beispiel heißt die Domain `bewerbung.example.de`. Passe Pfade und Adresse an.

## Einmal einrichten

1. **Git:** Domain > Git > Repository hinzufügen, die Adresse von GitHub eintragen. Ist das Repository privat, die SSH-Adresse (`git@github.com:…`) nehmen und den Schlüssel, den Plesk anzeigt, bei GitHub unter Settings > Deploy keys eintragen (nur Lesen).
   - Branch: der, den du veröffentlichen willst
   - Bereitstellungspfad: `/bewerbung.example.de`
   - „Zusätzliche Bereitstellungsaktionen“ einschalten und eintragen:

     ```bash
     sh deploy/plesk.sh
     ```
2. **Hosting-Einstellungen:** Dokumentenstamm auf `bewerbung.example.de/public` setzen.
   **Wichtig:** Der Ordner `public` ist absichtlich leer. Zeigt der Dokumentenstamm auf den Hauptordner, liefert der Webserver dessen Dateien aus, auch `.env` und Datenbank.
3. **Node.js** für die Domain einschalten:

   | Feld | Wert |
   | --- | --- |
   | Node.js-Version | 22.13 oder neuer |
   | Anwendungsmodus | production |
   | Anwendungsstamm | `/bewerbung.example.de` |
   | Dokumentenstamm | `/bewerbung.example.de/public` |
   | Anwendungsstartdatei | `app.cjs` |

4. **Umgebungsvariablen** auf derselben Seite:

   | Name | Wert |
   | --- | --- |
   | `PUBLIC_URL` | `https://bewerbung.example.de`, genau so wie im Browser |
   | `ANTHROPIC_API_KEY` | Schlüssel von https://platform.claude.com |
   | `DATA_DIR` | `/var/www/vhosts/<Abo>/bewerbung-daten`, also außerhalb des Git-Ordners |

   Weitere stehen in `.env.example`. `PORT`, `HOST` und `TRUST_PROXY` brauchst du hier nicht.
5. In Git auf **Jetzt bereitstellen** klicken.
6. `https://bewerbung.example.de/login?neu` öffnen. Der Einrichtungscode steht in `einrichtungscode.txt` im Datenordner (Dateimanager). Das erste Konto bekommt Adminrechte, danach verschwindet die Datei.
7. **Prüfen:** `https://bewerbung.example.de/.env` und `/package.json` müssen „Diese Seite gibt es nicht.“ zeigen.

## Aktualisieren

In Plesk auf **Pull** (und je nach Einstellung **Bereitstellen**) klicken. Automatisch geht es mit der Webhook-Adresse aus den Repository-Einstellungen in Plesk, eingetragen bei GitHub unter Settings > Webhooks.

Oder per SSH, wenn du das Repository selbst mit `git clone` geholt hast:

```bash
git pull && sh deploy/plesk.sh
```

Konten, Profile und Bewerbungen liegen in `DATA_DIR` und bleiben erhalten. Neue Tabellen legt die App beim Start selbst an.

## Sichern

Den ganzen Ordner `DATA_DIR` kopieren, während die App in Plesk deaktiviert ist.

## Wenn etwas nicht geht

| Anzeichen | Ursache |
| --- | --- |
| „Node.js 22.13 oder neuer fehlt“ | Version im Node.js Toolkit nachinstallieren. Ist sie da, läuft die Aktion abgeschottet: Hosting-Einstellungen > SSH-Zugriff auf `/bin/bash` stellen. |
| Passenger-Fehlerseite | Domain > Protokolle ansehen. Meist fehlt `PUBLIC_URL`, oder die Pakete sind nicht installiert. |
| „Diese Adresse passt nicht“ beim Anmelden | `PUBLIC_URL` weicht von der Adresse im Browser ab (`www`, `http`). |
| Roher Quelltext oder App ohne Anmeldung | Der Dokumentenstamm zeigt nicht auf `public`. |
