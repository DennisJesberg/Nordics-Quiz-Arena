# Nordic Quiz Arena V1.6 – Ranglistenanzeige korrigiert

Fehlerbehebung gegenüber V1.5:
- Die Spielerlobby hat seit V1.4 keine Raum-Info-Felder `infoCount` und `infoCode` mehr.
- Veraltete JavaScript-Zugriffe auf diese entfernten Elemente wurden entfernt.
- Dadurch läuft `updatePlayerLobby()` weiter und rendert die Spielerliste sowie die Rangliste.
- Die Server-Raumdaten liefern für jeden Spieler einen Punktewert (anfangs 0).

Unverändert:
- Masterbereich und Master-Anmeldung
- Lobby-Erstellung, Beitritt per Code/Einladungslink
- Live-Spielerzahl und Verbindungsstatus
- Layout und Original-Logos

Hinweis:
- Punkte starten bei 0. Die echte Punktevergabe nach Quizfragen wird mit dem Quizsystem ergänzt.

Render:
- Build Command: `npm install`
- Start Command: `npm start`
- Environment: `MASTER_PASSWORD`, `SESSION_SECRET`, `NODE_ENV=production`
