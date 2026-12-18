# Nordic Quiz Arena V1.6.70

## Änderungen gegenüber V1.6.69
- Städteverwaltung: Jede gespeicherte Stadt erhält automatisch eine Statusanzeige. Ein Häkchen erscheint, sobald eine Kartenfrage mit genau dieser Stadt als Ziel in der Fragenbibliothek vorhanden ist. Nach dem Speichern oder Löschen einer Frage wird die Anzeige aktualisiert; sie wird aus den gespeicherten Daten abgeleitet.
- Quizverwaltung: Fragen können bei der Zusammenstellung nach Bundesland gefiltert werden. „Alle Bundesländer“ zeigt wieder die gesamte Fragenbibliothek. Die bereits in einer Runde gespeicherten Fragen und ihre Reihenfolge bleiben beim Filtern unangetastet.
- Quizleiter außer Konkurrenz: Der Quizleiter kann vor Beginn des Quizabends in den Spieleinstellungen die Teilnahme außer Konkurrenz aktivieren. Die Einstellung wird beim Start für den gesamten Quizabend übernommen und während des laufenden Abends gesperrt. Der Quizleiter beantwortet Fragen normal und sammelt persönliche Punkte, erscheint aber nicht in der offiziellen Live- oder Abschlussrangliste und wird nicht in die regulären Spielerstatistiken aufgenommen. Die persönlichen Punkte werden im Masterbereich und am Quizabend-Ende separat ausgewiesen.

## Beibehaltung aus V1.6.69
- Übungsfragen und zufällige Antwortmischung bleiben erhalten.

## Prüfung
- JavaScript-Syntaxprüfung für `server.js` und `public/app.js`.
- ZIP-Integritätsprüfung.
- Statische Funktionsprüfungen für die neuen UI-Elemente und Serverlogik.
- Kein Live-Test mit mehreren Render-Spielern oder Google-Drive-Deployment durchgeführt.
