# Nordic Quiz Arena – Version 1.0 Startpaket

Eigenständiges Projekt. PARZELLE 24 wird nicht verändert.

## Lokal starten
Benötigt Node.js 20+.
1. `npm install`
2. Master-Passwort setzen:
   - PowerShell: `$env:MASTER_PASSWORD="DeinSicheresPasswort"`
   - Linux/macOS: `export MASTER_PASSWORD="DeinSicheresPasswort"`
3. Sitzungsschlüssel setzen (empfohlen):
   - PowerShell: `$env:SESSION_SECRET="EinLangerZufaelligerGeheimerWert"`
   - Linux/macOS: `export SESSION_SECRET="EinLangerZufaelligerGeheimerWert"`
4. `npm start`
5. `http://localhost:3000` öffnen.

## Render
Neues Web Service aus diesem eigenen Projekt/Repository erstellen.
Build Command: `npm install`
Start Command: `npm start`
Environment Variables: `MASTER_PASSWORD`, `SESSION_SECRET`, `NODE_ENV=production`.

## In dieser ersten Version enthalten
Homepage, Master-Anmeldung, Lobby-Erstellung (1–20 Plätze), Spielcode, Einladungslink, Spielerbeitritt, eindeutige Spielernamen pro Lobby und Live-Spielerliste.

## Noch nicht produktionsfertig
Lobbys werden derzeit nur im Arbeitsspeicher gehalten und gehen bei Serverneustart verloren. Dauerhafte Speicherung, sichere Passwortänderung im Dashboard, Wiederverbindung mit stabiler Spielerkennung, Rate-Limits und vollständige Sicherheitstests folgen in späteren Schritten. Ein Serverneustart aus der Anwendung benötigt später eine gesicherte Hosting-Integration.