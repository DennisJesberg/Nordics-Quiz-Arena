# Nordic Quiz Arena V1.6.67 – Spielerstatistik PDF-Export

## Änderungen
- Bilderrätsel decken das Bild in kleinen, lokal scharfen Bildfeldern auf.
- Die Feldreihenfolge wird aus der Frage-ID abgeleitet und ist dadurch für alle Spieler identisch.
- Die Aufdeckrate steigt zum Ende deutlich an: mindestens rund 60 % der Bildfläche sind bei 2 Sekunden sichtbar, bei 1 Sekunde nahezu das gesamte Bild und bei 0 Sekunden das unveränderte Original vollständig scharf.
- Die vier Antwortbuttons und ihre Anordnung bleiben unverändert.
- Die übrigen Quiztypen, Wertungen und Google-Drive-Speicherwege wurden nicht geändert.

## Prüfung
- JavaScript-Syntaxprüfung und ZIP-Integritätsprüfung durchgeführt.
- Die Synchronität folgt aus der deterministischen Reihenfolge pro Frage-ID; ein Live-Test mit mehreren Render-Spielern wurde nicht durchgeführt.

# Nordic Quiz Arena V1.6.64 – Schätzfragen-Sortierung bei gleicher Punktzahl

## Grundlage
V1.6.44 bleibt die technische Ausgangsbasis. Die synchronisierte Rundenankündigung wurde nicht verändert.

## Änderungen
- Jeder Quizstart erzeugt einen eigenen Quizabend-Datensatz.
- Nach jeder ausgewerteten Frage werden Frage, Fragetyp, Kategorie, Spielerantworten, Punkte und Antwortzeiten gespeichert.
- Beim Beenden wird der Quizabend als abgeschlossen markiert und erneut gespeichert.
- Die Quizabend-Historie wird lokal zwischengespeichert und – wenn die Google-Drive-Anbindung aktiv ist – zusätzlich in einer separaten Datei `NordicQuizArena_Quizabend_Historie.json` gespeichert.
- Die Master-Navigation „Statistiken“ zeigt zunächst die gespeicherten Quizabende an. Die Detailstatistiken werden in den nächsten Versionen ergänzt.

## Google Apps Script – erforderlich
`google-drive/Code.gs` wurde um `saveQuizRun` und `loadQuizRuns` erweitert. Diese aktualisierte Datei muss in das bestehende Apps-Script-Projekt übernommen und als neue Web-App-Version bereitgestellt werden. Die vorhandene Fragenbibliothek bleibt in ihrer eigenen Drive-Datei; die Quizhistorie erhält eine separate Datei.

## Hinweise
- Ohne konfigurierte Google-Drive-Anbindung werden Quizabende nur im lokalen Dateisystem gespeichert. Auf Render ist dies kein dauerhafter Ersatz für Google Drive.
- Google-Drive-Speicherfehler unterbrechen das laufende Quiz nicht; der lokale Zwischenstand bleibt erhalten und kann später erneut synchronisiert werden.
- Für die vollständige dauerhafte Speicherung muss die aktualisierte Apps-Script-Version deployed sein.


## V1.6.52.2 – Multiple-Choice-Zeilenumbruch-Fix
- Korrigiert das Einlesen der Antwortmöglichkeiten anhand echter Zeilenumbrüche.
- Korrigiert das Wiederbefüllen des Antwortfeldes beim Bearbeiten einer Frage.
- Leerzeilen werden weiterhin ignoriert; die serverseitige Mindestanzahlprüfung bleibt bestehen.


## V1.6.46.3 – Quizabend-Detailansicht
- Einträge in der Quizabend-Historie sind anklickbar.
- Detailansicht zeigt Gesamtergebnis mit Rangfolge sowie Einzelauswertungen je Frage.
- Die Daten werden aus den bereits geladenen Quizabend-Datensätzen angezeigt; keine Änderung an der Google-Drive-Speicherlogik.


## V1.6.47 – Spielerstatistik und Profilverwaltung
- Quizabende mit 0 Punkten bleiben als Teilnahme im Verlauf sichtbar, erzeugen aber keine erste oder Podiumsplatzierung.
- Einzelne Spielerprofile können aus der zentralen Spielerübersicht vollständig gelöscht werden.
- Beim Löschen werden die Spielerzusammenfassungen und zugehörigen Antworten aus allen gespeicherten Quizabenden entfernt; andere Spieler bleiben erhalten.
- Löschvorgang mit Sicherheitsabfrage im Detailprofil.
- Neue Google-Apps-Script-Aktion `replaceQuizRuns` speichert die bereinigte Quizhistorie zentral in Google Drive.
- Die zentrale Löschung wird bei aktivierter Google-Drive-Anbindung nur bestätigt, wenn die Historie geladen und die Änderung erfolgreich gespeichert werden konnte.
- Versionsnummer auf 1.6.47 aktualisiert.

### Google Apps Script – erforderlich für zentrale Löschung
Die aktualisierte `google-drive/Code.gs` muss in das bestehende Apps-Script-Projekt übernommen und als neue Web-App-Version bereitgestellt werden. Danach verwendet Render die Aktion `replaceQuizRuns`, um gelöschte Spieler auch aus der zentralen Quizabend-Historie zu entfernen.


## V1.6.48 – Quizabend einzeln löschen
- Einzelne gespeicherte Quizabende können direkt in der Quizabend-Historie gelöscht werden.
- Die Löschung entfernt den vollständigen Quizabend-Datensatz einschließlich Spielerergebnissen, Fragenauswertungen und Antworten.
- Bei eingerichteter Google-Drive-Synchronisation wird die zentrale Historie zuerst aktualisiert; bei einem Synchronisationsfehler bleibt der lokale Datensatz erhalten und die Löschung wird nicht als erfolgreich gemeldet.
- Andere Quizabende und Spielerprofile bleiben erhalten. Die Spielerstatistik wird nach dem Neuladen aus den verbleibenden Quizabenden neu aufgebaut.


## V1.6.49 – Ergebnispräsentation
- Ergebniszeit je Spieler ist in den Master-Spiel-Einstellungen vor dem Quiz einstellbar (3 bis 15 Sekunden, Standard 8 Sekunden).
- Die zeitgesteuerte Einzelpräsentation wird ausschließlich für Städteraten/Kartenfragen und Schätzfragen ausgelöst.
- Ergebnisse werden synchron für alle Teilnehmer von hinten nach vorne eingeblendet; angezeigt werden Entfernung bzw. prozentuale Abweichung und Punkte.
- Normale Fragen behalten die bisherige schlanke Auswertung und Master-Freigabe der nächsten Frage.
- Beim Beenden des Quiz wird eine Abschlussrangliste mit Rang und Gesamtpunkten eingeblendet.

## V1.6.50
- Städteraten-Auflösung: Spieler werden nach Entfernung vom größten zum kleinsten Abstand eingeblendet.
- Schätzfragen-Auflösung: Spieler werden nach prozentualer Abweichung von der größten zur kleinsten Abweichung eingeblendet.
- Nicht abgegebene Antworten erscheinen jeweils zuerst; die Punkteplatzierung bleibt unabhängig von der Einblendungsreihenfolge.


## V1.6.51 – Abschlussauswertung zuverlässig öffnen
- Der Server erstellt die Abschlussrangliste beim Beenden des Quiz und übergibt sie direkt in der Bestätigung an den Master.
- Die Master-Ansicht öffnet die Abschlussanzeige unmittelbar aus dieser Rückmeldung; sie ist nicht mehr ausschließlich vom separaten Socket-Broadcast abhängig.
- Die Abschlussrangliste wird weiterhin zusätzlich an alle Teilnehmer der Lobby übertragen.
- Server- und Client-JavaScript wurden mit `node --check` auf Syntaxfehler geprüft. Ein vollständiger Live-Test mit mehreren Browsern steht noch aus.


## V1.6.52 – Ergebnisenthüllung und Platzierungsanzeige
- Städte- und Schätzfragen: Platzierungen werden anhand der erreichten Punkte berechnet und vom letzten bis zum ersten Platz eingeblendet. Gleichplatzierte erscheinen gemeinsam; die nächste Platznummer wird übersprungen.
- Städteraten: Zielort erhält einen goldenen Z-Marker; alle Spielerpositionen werden direkt angezeigt und mit ihrer tatsächlichen Platzierungsnummer markiert.
- Abschlussrangliste: Enthüllung vom letzten bis zum ersten Platz mit synchronem Timer (Standard 8 Sekunden, einstellbar 3–15 Sekunden).
- Eigener Spielername wird in den Ergebnislisten hervorgehoben.
- Master kann die Abschlussansicht schließen; alle Spieler kehren gleichzeitig zur normalen Quizansicht zurück. Das gespeicherte Quiz bleibt abgeschlossen.


## V1.6.53 – Master-Login-Initialisierung korrigiert
- Fehler behoben: Die App-Skripte werden erst nach den Ergebnis- und Rundeneinblendungs-Elementen geladen.
- Dadurch ist der Button `revealClose` beim Setzen seines Event-Handlers bereits im DOM vorhanden; ein JavaScript-Abbruch bei der Seiteninitialisierung wird vermieden.
- Die Passwortprüfung und Sitzungsverwaltung auf dem Server wurden nicht verändert.


## V1.6.55 – Abschlussrangliste sortiert
- Die zeitliche Enthüllung läuft weiterhin vom letzten bis zum ersten Platz.
- Die sichtbare Tabelle wird unabhängig davon in korrekter Rangfolge angezeigt: 1. Platz oben, danach die weiteren Plätze.
- Gleichplatzierte bleiben gemeinsam auf demselben Rang.


## V1.6.55 – Kartenlösung verborgen
- Der richtige Standort wird nicht mehr an die öffentliche Spielerfrage übertragen.
- Die Spieler-Auswahlkarte zeigt während und nach der Tippabgabe keine Lösungsmarkierung und kein Popup.
- Die Lösung bleibt in der separaten Auswertung mit goldenem Z sichtbar.


## V1.6.57 – Neutrale Spielerkarte
- Die Spieler-Auswahlkarte verwendet jetzt eine neutrale Relief-Grundkarte ohne Städte-, Orts- oder Straßennamen.
- Deutschlandumriss und Bundesländergrenzen bleiben als separate Geometrien sichtbar.
- Tippmarker, feste Deutschlandansicht und Koordinatenübertragung bleiben unverändert.
- Die separate Auswertungskarte wird nicht verändert.


## V1.6.57 – Gleichstände und eigene Spielerposition
- Spieler einer geteilten Platzierung werden in der Ergebnisliste gemeinsam dezent goldfarben hervorgehoben.
- Der eigene Spielereintrag erhält zusätzlich einen deutlich stärkeren goldenen Rahmen und Hintergrund.
- Änderungen betreffen nur die Darstellung der Ergebnislisten; Punkte- und Platzierungsberechnung bleiben unverändert.


## V1.6.58 – Rangfolge der Ergebnistabelle
- Ergebnistabelle bei Städte- und Schätzfragen dauerhaft nach Platzierung sortiert: Platz 1 oben, letzter Platz unten.
- Noch nicht enthüllte Plätze bleiben als neutrale Platzhalter sichtbar; die Enthüllung läuft weiterhin vom letzten zum ersten Platz.
- Gleichplatzierte Spieler werden gemeinsam enthüllt und zusammenhängend angezeigt.


## V1.6.60 – Eigener Spieler und Städtewertung
- In Live-Rangliste, Master-Rangliste und Ergebnislisten wird ausschließlich der eigene Spielername mit einem goldenen Rahmen markiert. Andere Spielernamen erhalten keinen Rahmen.
- Bei Städteraten entscheidet bei gleicher Punktzahl die exakte Entfernung zum Zielort über die Reihenfolge; geringere Entfernung bedeutet bessere Platzierung. Die angezeigte Entfernung bleibt auf eine Nachkommastelle gerundet.
- Gleichstand bei Städteraten besteht nur bei gleicher Punktzahl und gleicher exakter Entfernung.
- Schätzfragen und normale Quizfragen behalten ihre bisherige Punkte-/Gleichstandslogik.


## V1.6.60
- Der goldene Rahmen umfasst in der Spieler- und Master-Rangliste die komplette eigene Zeile inklusive Platz, Name und Punkten.
- Schätzfragen erkennen Zahlen mit angehängten Einheiten (z. B. `13223km`) sowie Leerzeichen als Tausendertrennung und Dezimalkommas.
- Die vereinbarte Prozentwertung bleibt bestehen: bis 10 % = 100 Punkte, danach je weitere 10 Prozentpunkte 10 Punkte weniger; über 100 % = 0 Punkte.


## V1.6.61 – Sortierung bei Schätzfragen

- Bei gleicher Punktzahl werden Ergebnisse von Schätzfragen nach prozentualer Abweichung aufsteigend sortiert (kleinste Abweichung zuerst).
- Die Platzierung richtet sich weiterhin ausschließlich nach Punkten: Spieler mit gleicher Punktzahl behalten denselben Rang.
- Andere Fragetypen und deren Sortier-/Platzierungsregeln bleiben unverändert.


## V1.6.62
- Bilderrätsel können vom Master am PC mit PNG-, JPG- oder WebP-Dateien bis 4 MB angelegt werden.
- Das Bild wird als Teil der Fragenbibliothek gespeichert und dadurch über die bestehende Google-Drive-Synchronisation dauerhaft gesichert.
- Spieler erhalten dasselbe Bild und sehen während des Countdowns einen synchronen Schärfeverlauf.
- Bilderrätsel erhalten fest 30 Sekunden Antwortzeit; alle anderen Fragetypen behalten die bisherige Zeitbegrenzung von maximal 20 Sekunden.
- Nach Ablauf wird die richtige Antwort eingeblendet.


## V1.6.63
- Bilderrätsel: genau vier Antwortmöglichkeiten; richtige Lösung muss eine dieser Optionen sein.
- Spieler geben ihre Auswahl mit dem ersten Klick verbindlich ab.
- Bild wird während der 30 Sekunden in zufällig verteilten, für alle Clients deterministischen Bereichen scharf; der übrige Bereich bleibt weichgezeichnet.
- Andere Fragetypen und ihre Zeitlimits bleiben unverändert.


## V1.6.64 – Bilderquiz: Vier Antwortbuttons und sauberes Schlussbild
- Bilderrätsel verwenden ausschließlich die vier hinterlegten Antwortmöglichkeiten; die Freitext-Eingabe wird nicht mehr als Fallback angezeigt.
- Die erste Auswahl wird direkt verbindlich abgesendet (bestehendes Verhalten).
- Am Ende der 30 Sekunden wird das Originalbild direkt und ohne Unschärfe- oder Masken-Compositing auf das Canvas gezeichnet. Dadurch bleiben keine punktuell unscharfen Restbereiche zurück.
- Punktuelle, deterministische Schärfeverteilung und 30-Sekunden-Zeit bleiben erhalten.
- Alle anderen Fragetypen und Zeitlimits bleiben unverändert.


## V1.6.67
- Neuer Bereich „PDF & Export“ im Mastermenü.
- Spielerstatistik als Gesamtbericht oder einzelnes Spielerprofil druckfertig aufbereiten.
- Enthält Gesamtpunkte, Quizabende, Platzierungen, Trefferquote, Antwortzahlen, durchschnittliche Antwortzeit, Kategorieauswertung und Quizabend-Verlauf.
- PDF-Erstellung erfolgt über den Browser-Druckdialog („Als PDF speichern“); keine zusätzlichen Server- oder Google-Drive-Einstellungen erforderlich.
