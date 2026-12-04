# Nordic Quiz Arena V1.6.28 – Städteverwaltung und Google-Drive-Synchronisierung

Diese Version basiert auf dem bereitgestellten V1.6.8-Projekt. Der freigegebene 325-px-Header und die vorhandene Fragenverwaltung bleiben erhalten.

## Änderungen in V1.6.27

- Kleine rote Fehlsegmente innerhalb Deutschlands entfernt.
- Die rote Außenlinie wird aus einer separaten Deutschland-GeoJSON-Geometrie gezeichnet.
- Kartenausschnitt, feste Zoomstufe, nicht verschiebbare Karte und Klickfunktion bleiben wie in V1.6.26.
- Die Bundesländer-Geometrie dient nur noch zur Ermittlung des Kartenausschnitts; Bundesländergrenzen werden nicht angezeigt.

## Änderungen in V1.6.28

- Fehler in der Ladefunktion der separaten Deutschland-Außenlinie behoben.
- GeoJSON-Lader für die Länderumrandung vollständig eingebunden.
- Kartendarstellung und übrige Funktionen bleiben unverändert.

## Lokal starten

1. Node.js 20 oder neuer installieren.
2. Im Projektordner `npm install` ausführen.
3. Unter Windows in CMD: `set PORT=3001`
4. `set MASTER_PASSWORD=DEIN_TESTPASSWORT`
5. `npm start`
6. Im Browser `http://localhost:3001` öffnen.

## Google Drive für Render konfigurieren

In Render unter Environment folgende Variablen setzen:

- `GOOGLE_DRIVE_SCRIPT_URL` = veröffentlichte Google-Apps-Script-Web-App-URL (endet auf `/exec`)
- `GOOGLE_DRIVE_SYNC_TOKEN` = exakt derselbe geheime Wert wie in den Apps-Script-Einstellungen unter Script Properties → `SYNC_TOKEN`
- `MASTER_PASSWORD` = dein Master-Passwort
- `SESSION_SECRET` = ein eigener langer zufälliger Wert

Danach den Service neu deployen. Den geheimen Token niemals in den Browsercode, GitHub oder öffentliche Dateien eintragen.

## Wichtiger erster Import

Die Synchronisierung ist absichtlich nicht automatisch beim Serverstart als Download eingerichtet. Prüfe zuerst, ob die Google-Drive-Datei bereits existiert. Verwende im Masterbereich „Jetzt synchronisieren“, um die Datei aus Drive zu laden. Anschließend werden Änderungen an Fragen/Kategorien im Hintergrund nach Drive gespeichert.

## Google Apps Script

Die Datei `google-drive/Code.gs` ist die Referenzfassung für die Apps-Script-Brücke. Der geheime Schlüssel wird ausschließlich in Script Properties unter `SYNC_TOKEN` gespeichert, nicht im Quellcode.

Die Server-Schnittstelle erwartet die Antwortfelder `success: true` und beim Laden `data`. Die Serverlogik akzeptiert zusätzlich `ok: true` für ältere Bridge-Versionen. Die aktuelle Apps-Script-Fassung mit `Drive.Files.create`, `Drive.Files.update`, `Drive.Files.get` und `Drive.Files.remove` ist damit kompatibel.

## Hinweis zur Sicherheit und zum Betrieb

Die Web-App ist öffentlich erreichbar, aber jede Speicher-/Ladeanfrage muss den geheimen `SYNC_TOKEN` enthalten. Bewahre ihn ausschließlich in Apps-Script Script Properties und den Render Environment Variables auf. Die Google-Berechtigung bleibt auf `drive.file` beschränkt.

Diese Version ist zunächst lokal zu testen. Erst nach erfolgreichem Speichern und Laden über Google Drive sollte sie auf Render veröffentlicht werden.


## V1.6.9 – Datensicherung
Der Masterbereich enthält jetzt eine eigene Datensicherungsseite mit getrennten Aktionen zum Sichern des lokalen Fragenbestands in Google Drive und zum Wiederherstellen aus Google Drive. Eine Wiederherstellung fragt ausdrücklich nach Bestätigung und überschreibt die lokale Fragenbibliothek erst nach erfolgreichem Laden und Validieren. Beim erstmaligen Einrichten bitte zuerst „Jetzt zu Google Drive sichern“ verwenden.


## V1.6.10 – echter Google-Drive-Verbindungstest

„Status aktualisieren“ führt jetzt eine schreibgeschützte Anfrage an die Apps-Script-Bridge aus (Aktion `load`). Dabei wird nichts in Google Drive verändert. Die Anzeige unterscheidet zwischen erreichbarem Drive ohne Sicherungsdatei, erreichbarem Drive mit Fragenbibliothek und einem Verbindungs-/Bridge-Fehler. Erst die separate Schaltfläche „Jetzt zu Google Drive sichern“ schreibt den lokalen Fragenbestand in die Cloud.


## V1.6.15 – Städteverwaltung

- Neue Master-Navigation „Städteverwaltung“.
- Alle 16 Bundesländer sind fest hinterlegt.
- Städte und Gemeinden können je Bundesland gespeichert und gelöscht werden.
- Die Ortsposition wird per Kartensuche (OpenStreetMap/Nominatim) oder direkt durch Anklicken der Karte festgelegt; Koordinaten müssen nicht manuell eingegeben werden.
- Ortsdaten liegen im selben Fragenbibliotheks-Datensatz und werden mit der bestehenden Google-Drive-Sicherung synchronisiert.
- Beim ersten Hinzufügen/Löschen eines Orts versucht der Server, eine vorhandene Cloud-Fragenbibliothek zu laden, falls die lokale Fragenliste leer ist. Damit wird verhindert, dass eine leere frische Render-Instanz die Cloud-Fragen überschreibt.

**Hinweis:** Für die Kartendarstellung und Ortssuche ist eine Internetverbindung erforderlich. Die Kartenkacheln stammen von OpenStreetMap; die Ortssuche nutzt Nominatim. Bitte Suchanfragen nicht automatisiert oder in großen Mengen ausführen.


## V1.6.15
- Lädt die Google-Drive-Bibliothek automatisch über die Master-API, wenn auf dem Server noch kein lokaler Fragenbestand vorhanden ist.
- Zeigt für jedes Bundesland eine interaktive Karte mit den gespeicherten Stadt- und Gemeindestandorten.
- Klick auf eine Bundesland-Zeile zeigt die zugehörigen Markierungen; Klick auf eine Markierung zeigt den Ortsnamen.


## V1.6.15 – Städtefragen-Anbindung
- Kartenfragen können ein gespeichertes Ziel aus der Städteverwaltung auswählen.
- Auswahl erfolgt nach Bundesland und Stadt/Gemeinde.
- Zielname und gespeicherte Koordinaten werden an der Frage hinterlegt.
- Beim Bearbeiten einer Kartenfrage bleibt der ausgewählte Zielort erhalten.
- Die bestehende Städteverwaltung, Bundesländerkarten und der Header bleiben unverändert.


## V1.6.15 – Quizsteuerung
- Serverseitige Quizstatus-Steuerung: Start, Pause, Fortsetzen und Beenden.
- Status wird an alle verbundenen Spieler synchronisiert und in der Lobby angezeigt.
- Die Steuerung bildet die Grundlage für die anschließende Fragenfreigabe.


## V1.6.26 – Fragenfreigabe
- Master kann nach Quizstart eine gespeicherte Frage auswählen und für alle Spieler freigeben.
- Alle Spieler sehen dieselbe Frage und denselben serverseitig synchronisierten Countdown (1–20 Sekunden).
- Countdown pausiert und läuft beim Fortsetzen weiter; nach Ablauf wird die Frage als beendet markiert.
- Die Antwortabgabe und automatische Auswertung sind noch nicht Bestandteil dieser Version.


## V1.6.17 – Spieleransicht: Fragenkarte neben der Lobby
- Die aktuelle Quizfrage wird auf Desktop und breiteren Tablet-Ansichten direkt rechts neben der Spielerlobby angezeigt.
- Die Frage belegt nicht länger eine komplette Zeile unterhalb der Lobby.
- Auf schmalen Mobilgeräten bleibt die einspaltige Ansicht erhalten; die Frage erscheint unter der Spielerlobby.
- Quizsteuerung, Fragenfreigabe, Countdown, Karten und Header bleiben unverändert.


V1.6.26: Spieleransicht mit drei Bereichen: links Spielerlobby, mittig aktuelle Frage mit Countdown, rechts Live-Rangliste. Tablet: Rangliste darunter. Mobil: Bereiche untereinander.


V1.6.26: Spieleransicht blendet den Spielcode aus. Antwortabgabe für Multiple Choice, Richtig/Falsch, Schätzfragen und Textantworten bei Bilderrätseln; Antworten werden serverseitig angenommen und nach Ablauf der Frage ausgewertet. Kartenfragen bleiben bis zur Kartenantwort-Implementierung ohne Abgabe. Punkte werden anschließend in der Live-Rangliste aktualisiert.


V1.6.26: Spielercode in der Spieleransicht wird ausgeblendet. Antwortauswahl per direktem Klick für Multiple Choice und Richtig/Falsch; Kartenfragen zeigen eine interaktive Leaflet-Karte mit Klick-/Touch-Auswahl. Kartenantworten werden serverseitig angenommen, Entfernung wird berechnet und die festgelegten Distanzstufen vergeben. Nach Ende der Frage wird der Zielpunkt eingeblendet. Schätzfragen und Freitextantworten bleiben über Eingabefeld plus Absenden.
\n\nV1.6.26: Kartenfragen verwenden eine beschriftungsfreie Kartenebene (Voyager no labels). Städte-, Orts- und Straßennamen werden nicht angezeigt; die geografische Orientierung und Klick-/Touch-Auswahl bleiben erhalten.\n

V1.6.26: Wechsel der Kartenkacheln auf Esri World Physical Map. Kein CARTO-API-Schlüssel erforderlich; physische Kartenebene ohne typische Straßenkarten-Ortsbeschriftungen. Tile-Zoom auf 1–8 begrenzt entsprechend dem öffentlichen Dienst. Attribution: Tiles © Esri — Sources: US National Park Service.
\n\nV1.6.26: Kartenfragen verwenden immer dieselbe feste Deutschlandansicht (zentriert, Zoomstufe 6). Zoom-Steuerung, Mausrad-/Doppelklick-/Touch-Zoom, Tastatursteuerung und Verschieben sind deaktiviert. Standortmarkierung per Klick/Fingertipp bleibt möglich.\n

V1.6.26: Ergänzt eine rote, deutlich sichtbare deutsche Außengrenze und dezente Grenzen zwischen den 16 Bundesländern über ein GeoJSON-Overlay. Die feste, nicht zoombare Deutschlandkarte und die Standortauswahl bleiben unverändert. GeoJSON-Datenquelle: isellsoap/deutschlandGeoJSON (GIS-DATA; Unlicense).
\n\nV1.6.26: Deutschlandkarte wird anhand der Bundesländer-Geometrie mit Innenabstand automatisch vollständig ins Kartenfeld eingepasst. Zoomstufe wird anschließend festgesetzt. Außengrenze dünner (2.1 px), Bundesländerlinien dezenter (0.85 px). Standortauswahl bleibt aktiv.


V1.6.26: Kartenansicht etwas näher herangezoomt (fitBounds maxZoom 7, Innenabstand 8 px). Bundesländer-Innengrenzen werden nicht mehr angezeigt; nur die rote deutsche Außengrenze bleibt sichtbar. Karte bleibt fest und nicht zoombar.


## V1.6.34 – Master spielt mit
- Master kann einen eigenen Spielernamen festlegen und als Spieler teilnehmen.
- Der Master belegt einen der regulären Spielerplätze und erscheint in Lobby sowie Rangliste.
- Antworten des Masters laufen über denselben Antwort- und Bewertungspfad wie bei anderen Spielern.
- Master-Steuerung und Spielerrolle bleiben getrennt.


## V1.6.34 – Antworten farbig markieren
- Ausgewählte Antwort wird rot hervorgehoben.
- Nach Auswertung wird die richtige Antwort grün markiert.
- Eine falsch gewählte Antwort bleibt rot markiert.


## V1.6.34 – Fragen nach Kategorien
- Fragenbibliothek gruppiert gespeicherte Fragen nach Kategorie.
- Jede Kategorie zeigt die Gesamtzahl ihrer gespeicherten Fragen.
- Suche und Kategorienfilter bleiben erhalten.


## V1.6.34 – Aufklappbare Fragenkategorien
- Fragen bleiben zunächst verborgen.
- Klick auf eine Kategorie (z. B. Allgemeinwissen) klappt deren Fragen auf bzw. zu.
- Fragenanzahl je Kategorie bleibt sichtbar.


## V1.6.34 – Städteraten nach Bundesländern
- Kartenfragen werden innerhalb ihrer Kategorie nach Bundesland gruppiert.
- Jedes Bundesland ist aufklappbar und zeigt die Anzahl der Fragen.
- Fragen ohne Bundesland werden unter „Bundesland nicht angegeben“ geführt.


## V1.6.34 – Quizverwaltung Grundmodul
- Quizabende anlegen, benennen, speichern und löschen.
- Runden innerhalb eines Quizabends anlegen, umbenennen, löschen und sortieren.
- Fragen aus der bestehenden Bibliothek einer Runde hinzufügen, entfernen und sortieren.
- Quizpläne werden im bestehenden Fragenbibliotheks-Store mit Google-Drive-Synchronisierung gespeichert.


## V1.6.36 – Quizabendname-Fix
- Der eingegebene Quizabendname bleibt erhalten, wenn Runden hinzugefügt, sortiert oder bearbeitet werden.
- Beim Wechsel zwischen gespeicherten Quizabenden wird der jeweilige Name korrekt ins Eingabefeld geladen.
- Grundlage bleibt V1.6.34 NAVFIX einschließlich der Master-Teilnahme aus V1.6.29.


## V1.6.39 – Vorbereiteter Quizabend im Livebetrieb
- Master kann in der Quizsteuerung einen gespeicherten Quizabend laden.
- Beim Quizstart wird die erste Überkategorie für alle verbundenen Clients synchron angekündigt (5 Sekunden).
- Anschließend startet die erste Frage automatisch.
- Nach Ablauf jeder Frage wird automatisch die nächste vorbereitete Frage freigegeben; nach der letzten Frage einer Runde folgt die nächste Rundenankündigung.
- Nach der letzten vorbereiteten Frage endet das Quiz automatisch.
- Manuelle Fragenfreigabe bleibt für Räume ohne geladenen Quizabend verfügbar.


## V1.6.40 – Master-gesteuerter Quizablauf
- Die erste Frage startet nach der synchronen 5-Sekunden-Rundenankündigung automatisch.
- Nach jeder Frage erfolgt die Auswertung; danach wartet der vorbereitete Quizabend auf die Freigabe durch den Master.
- Der Button „Nächste Frage starten“ gibt genau den nächsten Schritt frei.
- Nach der letzten Frage einer Runde erscheint die nächste Überkategorie für 5 Sekunden; anschließend startet die erste Frage der neuen Runde automatisch.
- Nach der letzten vorbereiteten Frage bleibt das Quiz offen, bis der Master es beendet.
- Räume ohne vorbereiteten Quizabend behalten die manuelle Fragenfreigabe.


## V1.6.42 – Korrekturen Spieleransicht und Master

- Rangliste der Spieleransicht wird zuverlässig nach Punkten absteigend sortiert.
- Bei Punktgleichstand wird derselbe Rang angezeigt; der nächste Rang wird übersprungen.
- Gold-, Silber- und Bronzemedaillen folgen dem tatsächlichen Rang.
- Master-Spieler werden in Spielerliste und Ranglisten mit „👑 QL“ hinter dem Namen gekennzeichnet.
- Countdown und Rundenankündigung gleichen die lokale Geräteuhr mit der Serverzeit ab.
- Spielerentfernung löscht den Spielersitz vor dem Trennen der Socket-Verbindung und verhindert so, dass der Spieler als Offline-Spieler zurückbleibt. Der Name bleibt für einen erneuten Beitritt in derselben Lobby gesperrt.

Diese Änderungen wurden syntaktisch geprüft. Der vollständige Multiplayer-Test mit zwei realen Geräten muss nach dem Deployment erfolgen.
