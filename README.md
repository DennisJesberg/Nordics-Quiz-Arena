# Nordic Quiz Arena V1.6.1 – Master-Dashboard-Test

Diese Testversion basiert auf der unveränderten Serverversion V1.6. Die Originaldateien von V1.6 wurden nicht überschrieben.

## Änderungen in V1.6.1
- Nach erfolgreicher Master-Anmeldung wird das Master-Dashboard direkt angezeigt – auch ohne zuvor erstellten Quizraum.
- Linke Master-Navigation mit den vereinbarten Bereichen ergänzt.
- Nicht fertig entwickelte Menüpunkte zeigen einen klaren Hinweis, statt eine nicht vorhandene Funktion vorzutäuschen.
- Die bestehende Lobby- und Einladungslogik bleibt erhalten.
- Maximale Lobbygröße bleibt bei 20 Spielern.

## Unverändert / noch nicht fertig
- Quizstart und Spielsteuerung sind weiterhin noch nicht implementiert.
- Fragenverwaltung, Kategorien, Teams und Statistiken sind noch nicht implementiert.
- Die Navigationspunkte außer Dashboard sind zunächst Platzhalter für die nächsten Entwicklungsschritte.

## Start
1. ZIP entpacken.
2. Im Projektordner `npm install` ausführen.
3. `MASTER_PASSWORD` als Umgebungsvariable setzen.
4. Optional `SESSION_SECRET` setzen.
5. Mit `npm start` starten.

Für Render müssen `MASTER_PASSWORD` und idealerweise `SESSION_SECRET` in den Environment-Variablen gesetzt sein.
