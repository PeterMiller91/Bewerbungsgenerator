# Bewerbungsgenerator

Browser-App: Link zur Stellenanzeige einfügen, Deckblatt, Anschreiben und Lebenslauf bekommen. Alle Texte bleiben direkt im Blatt bearbeitbar. Ausgabe als PDF oder Word.

## Starten

Die App läuft als Artifact in claude.ai. Dort liest Claude den Lebenslauf ein, sucht die Anzeige und schreibt die Texte.

Lokal geht alles außer dem automatischen Schreiben und Einlesen (Vorlagen, Bearbeiten, PDF, Word):

```sh
python3 -m http.server 8000
```

Danach http://localhost:8000 öffnen. Für PDF und Word lädt die App Bibliotheken von cdnjs und jsDelivr.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html`, `style.css` | Oberfläche |
| `app.js` | Ablauf, Speicher, Profil, Aufträge an Claude |
| `templates.js`, `doc.css` | zehn Designvorlagen, Seitenumbruch |
| `export.js` | PDF (jsPDF), Word (docx), Lebenslauf einlesen |
| `fonts/` | Schriften unter SIL Open Font License, siehe `fonts/LICENSE.txt` |

Die Vorlagen zeichnen Bildschirm, Miniatur und PDF mit demselben Code. Die Word-Datei hat ein einfacheres Layout in den Farben der Vorlage.
