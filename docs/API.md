# API

Adresse: `https://<deine-domain>/api/v1`. Alles ist JSON.

## Anmelden

Schlüssel in der App unter **Konto > API-Zugang** erstellen. Er wird nur einmal angezeigt und gilt für das eigene Konto. Bei jeder Anfrage mitschicken:

```
Authorization: Bearer bw_…
```

Alternativ `X-Api-Key: bw_…`. Den Schlüssel nur auf Servern verwenden, nicht in Webseiten: Aufrufe aus dem Browser von fremden Seiten sind nicht freigegeben.

## Wege

| Weg | Wirkung |
| --- | --- |
| `GET /me` | Konto, heute verbrauchte Claude-Anfragen, Tageslimit (`null` = unbegrenzt) |
| `GET /profiles` | Liste der Profile |
| `POST /profiles` | Profil anlegen (201), höchstens 20 |
| `GET /profiles/{id}` | Profil mit allen Feldern |
| `PATCH /profiles/{id}` | Nur die geschickten Felder ändern. `stations` wird als Ganzes ersetzt |
| `DELETE /profiles/{id}` | Profil löschen |
| `GET /applications` | Liste der Bewerbungen, neueste zuerst, mit `status` (`entwurf`, `beworben`, `gespraech`, `zusage`, `absage`), `applied` und `note` |
| `POST /applications` | Bewerbung schreiben lassen |
| `GET /applications/{id}` | Bewerbung mit allen Texten |
| `DELETE /applications/{id}` | Bewerbung löschen |

## Profil

Pflicht ist nur `name`. Für Bewerbungen braucht es außerdem eine Station oder Kenntnisse.

```json
{
  "label": "Projektleitung",
  "active": true,
  "name": "Eva Muster",
  "headline": "Projektleiterin",
  "street": "", "city": "20095 Hamburg", "phone": "", "email": "", "web": "",
  "birth": "", "start": "", "salary": "",
  "photo": "data:image/jpeg;base64,…",
  "stations": [
    { "kind": "work", "period": "01/2020 – heute", "title": "Projektleitung", "org": "Museum, Hamburg", "text": "Budget geplant\nTeam geführt" }
  ],
  "skills": "Excel\nEnglisch",
  "languages": "Deutsch\nEnglisch C1",
  "interests": "", "notes": ""
}
```

- `label`: Bezeichnung in der App, steht in keiner Bewerbung
- `active: true`: dieses Profil gilt, wenn keins angegeben ist
- `kind`: `work`, `edu` oder `other`
- Listen in `skills`, `languages` und `text`: ein Eintrag pro Zeile

## Bewerbung erstellen

`link` oder `text` (Anzeigentext, mindestens 120 Zeichen) angeben, `profile` ist freiwillig. Stehen beide da, zählt der Text.

```bash
curl --max-time 600 https://bewerbung.example.de/api/v1/applications \
  -H "Authorization: Bearer $BW_KEY" -H "Content-Type: application/json" \
  -d '{"link": "https://example.com/stelle/123"}'
```

- Das kann mehrere Minuten dauern, die Verbindung muss so lange offen bleiben. Bricht sie ab, wird nichts gespeichert.
- Es verbraucht drei Claude-Anfragen vom Tageslimit. Ist die Anzeige nicht lesbar, nur eine.
- **Sobald das Schreiben begonnen hat, ist der Status immer 200.** Prüfe deshalb, ob die Antwort `error` enthält.
- Die Texte stehen unter `docs.cover`, `docs.letter` und `docs.cv`, die Anzeige unter `job`, der Abgleich unter `fit`.
- Die Bewerbung erscheint nach dem Neuladen auch in der App. PDF und Word entstehen dort, nicht über die API.

## Fehler

`{ "error": "Text auf Deutsch" }` mit Status 400 (Eingabe), 401 (Schlüssel), 404, 409 (Profil fehlt oder zu viele), 413 (Speicher voll), 429 (Limit; höchstens 120 Aufrufe je Minute und Schlüssel).

Ist die App gleichzeitig im Browser offen, gewinnt die zuletzt gespeicherte Fassung.
