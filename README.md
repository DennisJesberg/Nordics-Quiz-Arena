# Nordic Quiz Arena V1.3 – Master-Dashboard

V1.3 ergänzt das neue Master-Dashboard im abgestimmten schwarz-roten Premium-Gaming-Stil.
Die Original-Logos wurden unverändert übernommen.

Enthalten:
- Master-Anmeldung (unverändert)
- Quizraum-Erstellung mit 1–20 Spielerplätzen
- Automatischer Wechsel vom Erstellen zum Master-Dashboard
- Live-Spielerliste mit Online-/Offline-Status und Entfernen-Funktion
- Einstellungen für Spielerlimit, Master-Teilnahme, Antwortzeit (max. 20 Sekunden) und Punkte pro Frage
- Raum zurücksetzen und Spieler entfernen
- Bestehende Spielerlobby und Beitritt per Code/Einladungslink

Noch nicht implementiert: Fragenverwaltung, Kategorien, Ereigniskarten und der eigentliche Quizablauf.
Der Button „Quiz starten“ und die vier Verwaltungs-Kacheln sind deshalb sichtbar, aber noch deaktiviert.

Render:
- Build Command: `npm install`
- Start Command: `npm start`
- Environment: `MASTER_PASSWORD`, `SESSION_SECRET`, `NODE_ENV=production`
