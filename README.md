# Nordic Quiz Arena V1.6.7 – Fragenverwaltung

Basiert auf V1.6.6 mit unverändertem, freigegebenem 325-px-Header und bestehender Lobby-/Master-Anmeldung.

## Neu in V1.6.7
- Fragenbibliothek im Masterbereich
- Fragen erstellen, bearbeiten, löschen und suchen
- Kategorien hinzufügen und Fragen zuordnen
- Fragetypen: Multiple Choice, Bilderrätsel, Städte auf Karte markieren, Schätzfrage, Richtig oder falsch
- Daten werden in `data/questions.json` gespeichert

Hinweis: Bei Render muss `data/` auf einem persistenten Datenträger liegen, wenn Fragen Deployments überstehen sollen.

## Start
1. ZIP entpacken.
2. `npm install`
3. `MASTER_PASSWORD` setzen.
4. `npm start`
