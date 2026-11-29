# Nordic Quiz Arena V1.5 – Spieler-Rangliste

Änderung gegenüber V1.4:
- Der rechte Bereich der Spielerlobby zeigt jetzt eine Rangliste statt Raum-Info.
- Tabelle: Platz, Spieler, Punkte.
- Spielernamen werden aus der Live-Spielerliste des Raums übernommen.
- Punkte starten aktuell bei 0; echte Punktevergabe und Sortierung nach Quiz-Ergebnissen
  werden mit dem Quiz- und Wertungssystem implementiert.

Unverändert:
- Master-Dashboard und Master-Anmeldung
- Lobby-Erstellung und Beitritt per Code/Einladungslink
- Live-Verbindungsstatus
- Original-Logos

Render:
- Build Command: `npm install`
- Start Command: `npm start`
- Environment: `MASTER_PASSWORD`, `SESSION_SECRET`, `NODE_ENV=production`
