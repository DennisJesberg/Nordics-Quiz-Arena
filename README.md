# Nordic Quiz Arena V1.6.69

## Änderungen
- In jeder vorbereiteten Runde kann eine der ausgewählten Fragen als Übungsfrage markiert werden. Sie wird beim Laden des Quizabends an den Anfang ihrer Runde gestellt.
- Übungsfragen laufen mit normalem Timer und normaler Antwort-/Auflösungsphase, vergeben aber keine Punkte und werden nicht in Quizabend-Historie, Spielerstatistiken oder PDF-Auswertungen aufgenommen.
- Die Übungsmarkierung liegt ausschließlich im jeweiligen Quizplan. Die gespeicherte Frage in der Fragenbibliothek bleibt unverändert und kann später wieder als Wertungsfrage verwendet werden.
- Für jeden Quizabend kann „Antwortmöglichkeiten zufällig mischen“ aktiviert werden. Die Reihenfolge wird beim Freigeben der Frage serverseitig neu gemischt; die gespeicherte Antwort und die Frage in der Bibliothek bleiben unverändert.
- Die Antwortmischung umfasst Multiple Choice, Bilderrätsel und Richtig/Falsch (einschließlich der Standardauswahl Richtig/Falsch, wenn keine Optionen explizit gespeichert sind). Schätz- und Kartenfragen haben keine Auswahlantworten und bleiben unverändert.

## Prüfung
- JavaScript-Syntaxprüfung für `server.js` und `public/app.js` durchgeführt.
- ZIP-Integritätsprüfung durchgeführt.
- Kein Live-Test mit mehreren Render-Spielern oder Google-Drive-Deployment durchgeführt.
