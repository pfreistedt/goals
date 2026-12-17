# Goals

Eine schlichte Habit- und Ziel-App (PWA) ohne Abhängigkeiten: reines HTML, CSS und JavaScript.

## Lokal starten

```bash
python3 -m http.server 8765
```

Dann http://localhost:8765 öffnen.

## Aufbau

- `store.js`: Daten (Habits, Einträge, Pausen) im Browser-Speicher, Backup als JSON
- `scoring.js`: Bewertung. Teilerfolge zählen anteilig, pausierte Tage zählen nicht, Ziele haben einen Verlauf
- `app.js`: Ansichten Heute, Woche, Verlauf und Einstellungen
- `sync.js` und `config.js`: Sync mit Supabase (Einrichtung: siehe `EINRICHTUNG.md`, Datenbank: `supabase.sql`)
- `sw.js`: Offline-Cache. Bei Änderungen `VERSION` erhöhen
