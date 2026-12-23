# Nordic Quiz Arena V1.6.71 – Entwicklungsstand 1

## Änderungen in diesem Entwicklungsstand
- Google-Drive-Verbindungsprüfung lädt nicht mehr die vollständige Fragenbibliothek.
- Neue Apps-Script-Aktion `status` prüft die gespeicherte Datei ausschließlich über Metadaten.
- Vollständige Bibliotheksdaten werden weiterhin nur über die vorhandenen Lade- und Wiederherstellungsaktionen übertragen.

## Grundlage
- Nordic Quiz Arena V1.6.70 Fix 1

## Prüfungen
- ZIP-Integrität und JavaScript-Syntaxprüfung nach Erstellung.
- Kein Live-Test gegen das produktive Google Apps Script oder Render durchgeführt.

## Noch offen für V1.6.71
- RAM-Diagnose und Speicheroptimierung
- Datenübertragungen und Synchronisierungsabläufe weiter prüfen
- Fragehäufigkeiten (Wertung/Übung) und Gesamtzahl
- Quizleiter außer Konkurrenz vollständig prüfen/ergänzen


DEV2: Serielle Google-Drive-Sicherung mit bestätigtem Speichern bei neuen/geänderten Fragen, RAM- und Warteschlangen-Diagnose sowie Bereinigung vollständig verwaister Lobbys nach 12 Stunden.


## V1.6.72 – inkrementelle Fragen-Synchronisierung

- Neue und bearbeitete Fragen werden lokal geschrieben und anschließend einzeln als Delta-Datei in Google Drive synchronisiert.
- Gelöschte Fragen werden als Löschmarkierung gespeichert, damit sie beim nächsten Laden nicht aus der alten Basisbibliothek zurückkehren.
- Die bestehende Fragenbibliothek bleibt als unveränderte Basisdatei erhalten. Der erste Delta-Speichervorgang legt lediglich den Delta-Ordner an; es ist keine sofortige Masseneinzelmigration nötig.
- Beim Laden werden Basisbibliothek und Änderungen zusammengeführt.
- Der manuelle vollständige Backup-Vorgang schreibt weiterhin die komplette Bibliothek und entfernt danach die Delta-Dateien.

**Wichtig für den Einsatz:** `google-drive/Code.gs` muss ebenfalls im vorhandenen Apps-Script-Projekt ersetzt und als neue Web-App-Version bereitgestellt werden. Erst danach die ZIP auf Render deployen.
