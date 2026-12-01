/** Nordic Quiz Arena – Google Drive Speicherbrücke
 * Einmalig in https://script.google.com/ einfügen.
 * SYNC_TOKEN durch einen eigenen langen Zufallswert ersetzen.
 * Danach als Web-App bereitstellen: Ausführen als "Ich"; Zugriff: "Jeder".
 * Der Zugriff wird zusätzlich mit SYNC_TOKEN geschützt.
 */
const SYNC_TOKEN = "HIER_EINEN_LANGEN_EIGENEN_GEHEIMSCHLUESSEL_EINTRAGEN";
const FILE_NAME = "Nordic_Quiz_Arena_Fragenbibliothek.json";

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (!SYNC_TOKEN || SYNC_TOKEN.startsWith("HIER_") || body.token !== SYNC_TOKEN) {
      return json({ ok: false, error: "Zugriff verweigert: Sync-Schlüssel stimmt nicht." });
    }
    if (body.action === "save") {
      if (!body.data || !Array.isArray(body.data.categories) || !Array.isArray(body.data.questions)) {
        return json({ ok: false, error: "Ungültige Fragenbibliothek." });
      }
      const files = DriveApp.getFilesByName(FILE_NAME);
      const content = JSON.stringify(body.data, null, 2);
      if (files.hasNext()) {
        const file = files.next();
        file.setContent(content);
        while (files.hasNext()) files.next().setTrashed(true);
      } else {
        DriveApp.createFile(FILE_NAME, content, MimeType.PLAIN_TEXT);
      }
      return json({ ok: true, savedAt: new Date().toISOString() });
    }
    if (body.action === "load") {
      const files = DriveApp.getFilesByName(FILE_NAME);
      if (!files.hasNext()) return json({ ok: false, error: "Noch keine Fragenbibliothek in Google Drive gefunden." });
      const data = JSON.parse(files.next().getBlob().getDataAsString("UTF-8"));
      return json({ ok: true, data: data });
    }
    return json({ ok: false, error: "Unbekannte Aktion." });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}
function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
