const FILE_NAME = "NordicQuizArena_Fragenbibliothek.json";
const FILE_ID_PROPERTY = "NQA_QUESTIONS_FILE_ID";
const TOKEN_PROPERTY = "SYNC_TOKEN";
const QUIZ_RUNS_FILE_NAME = "NordicQuizArena_Quizabend_Historie.json";
const QUIZ_RUNS_FILE_ID_PROPERTY = "NQA_QUIZ_RUNS_FILE_ID";

function doGet() {
  return jsonResponse({ success: true, service: "Nordic Quiz Arena", status: "online" });
}

function doPost(e) {
  try {
    const request = JSON.parse(e && e.postData ? e.postData.contents : "{}");
    const savedToken = PropertiesService.getScriptProperties().getProperty(TOKEN_PROPERTY);
    if (!savedToken || request.token !== savedToken) {
      return jsonResponse({ success: false, error: "Zugriff verweigert" });
    }
    if (request.action === "save") return saveQuestions(request.data);
    if (request.action === "load") return loadQuestions();
    if (request.action === "status") return questionLibraryStatus();
    if (request.action === "saveQuizRun") return saveQuizRun(request.data);
    if (request.action === "loadQuizRuns") return loadQuizRuns();
    if (request.action === "replaceQuizRuns") return replaceQuizRuns(request.data);
    return jsonResponse({ success: false, error: "Unbekannte Aktion" });
  } catch (error) {
    return jsonResponse({ success: false, error: String(error.message || error) });
  }
}

function saveQuestions(data) {
  if (data === undefined || data === null) {
    return jsonResponse({ success: false, error: "Keine Fragendaten erhalten" });
  }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const properties = PropertiesService.getScriptProperties();
    const fileId = properties.getProperty(FILE_ID_PROPERTY);
    const blob = Utilities.newBlob(JSON.stringify(data, null, 2), "application/json", FILE_NAME);
    let file;
    if (fileId) {
      file = Drive.Files.update({ mimeType: "application/json" }, fileId, blob, { fields: "id,name" });
    } else {
      file = Drive.Files.create({
        name: FILE_NAME,
        mimeType: "application/json",
        appProperties: { application: "NordicQuizArena" }
      }, blob, { fields: "id,name" });
      properties.setProperty(FILE_ID_PROPERTY, file.id);
    }
    return jsonResponse({ success: true, message: "Fragenbibliothek gespeichert", fileName: file.name });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}


// Liefert nur den Verbindungs- und Dateistatus. Der Dateiinhalt wird nicht gelesen.
function questionLibraryStatus() {
  const fileId = PropertiesService.getScriptProperties().getProperty(FILE_ID_PROPERTY);
  if (!fileId) {
    return jsonResponse({ success: true, reachable: true, libraryExists: false });
  }
  try {
    // Metadatenprüfung statt alt=media: dadurch wird keine JSON-Fragenbibliothek
    // übertragen und kein großer Dateiinhalt im Apps-Script-RAM aufgebaut.
    const file = Drive.Files.get(fileId, { fields: "id,name,mimeType" });
    return jsonResponse({
      success: true,
      reachable: true,
      libraryExists: Boolean(file && file.id),
      fileName: file && file.name ? file.name : FILE_NAME
    });
  } catch (error) {
    throw new Error("Google Drive ist erreichbar, aber die gespeicherte Fragenbibliothek konnte nicht geprüft werden: " + String(error.message || error));
  }
}

function loadQuestions() {
  const fileId = PropertiesService.getScriptProperties().getProperty(FILE_ID_PROPERTY);
  if (!fileId) return jsonResponse({ success: true, data: null, message: "Noch keine Fragenbibliothek vorhanden" });
  const response = UrlFetchApp.fetch(
    "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media",
    {
      method: "get",
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    }
  );
  if (response.getResponseCode() !== 200) throw new Error("Google Drive Fehler: " + response.getResponseCode());
  return jsonResponse({ success: true, data: JSON.parse(response.getContentText("UTF-8")) });
}

function saveQuizRun(run) {
  if (!run || !run.id || !run.startedAt || !Array.isArray(run.questionResults)) {
    return jsonResponse({ success: false, error: "Ungültiger Quizabend-Datensatz" });
  }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const properties = PropertiesService.getScriptProperties();
    const fileId = properties.getProperty(QUIZ_RUNS_FILE_ID_PROPERTY);
    let runs = [];
    if (fileId) {
      const response = UrlFetchApp.fetch(
        "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media",
        { method: "get", headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }
      );
      if (response.getResponseCode() !== 200) {
        throw new Error("Google Drive Fehler beim Lesen der Quizhistorie: " + response.getResponseCode());
      }
      const parsed = JSON.parse(response.getContentText("UTF-8"));
      if (!Array.isArray(parsed)) throw new Error("Die vorhandene Quizhistorie hat ein ungültiges Format. Sie wurde nicht überschrieben.");
      runs = parsed;
    }
    const index = runs.findIndex(item => item && item.id === run.id);
    if (index >= 0) runs[index] = run; else runs.push(run);
    const blob = Utilities.newBlob(JSON.stringify(runs, null, 2), "application/json", QUIZ_RUNS_FILE_NAME);
    let file;
    if (fileId) {
      file = Drive.Files.update({ mimeType: "application/json" }, fileId, blob, { fields: "id,name" });
    } else {
      file = Drive.Files.create({
        name: QUIZ_RUNS_FILE_NAME,
        mimeType: "application/json",
        appProperties: { application: "NordicQuizArena", contentType: "quiz-history" }
      }, blob, { fields: "id,name" });
      properties.setProperty(QUIZ_RUNS_FILE_ID_PROPERTY, file.id);
    }
    return jsonResponse({ success: true, message: "Quizabend gespeichert", fileName: file.name, count: runs.length });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function loadQuizRuns() {
  const fileId = PropertiesService.getScriptProperties().getProperty(QUIZ_RUNS_FILE_ID_PROPERTY);
  if (!fileId) return jsonResponse({ success: true, data: [], message: "Noch keine Quizabende gespeichert" });
  const response = UrlFetchApp.fetch(
    "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media",
    { method: "get", headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }
  );
  if (response.getResponseCode() !== 200) throw new Error("Google Drive Fehler beim Laden der Quizhistorie: " + response.getResponseCode());
  const data = JSON.parse(response.getContentText("UTF-8"));
  if (!Array.isArray(data)) throw new Error("Die Quizhistorie hat ein ungültiges Format.");
  return jsonResponse({ success: true, data });
}


function replaceQuizRuns(runs) {
  if (!Array.isArray(runs)) {
    return jsonResponse({ success: false, error: "Ungültige Quizhistorie erhalten" });
  }
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const properties = PropertiesService.getScriptProperties();
    const fileId = properties.getProperty(QUIZ_RUNS_FILE_ID_PROPERTY);
    const blob = Utilities.newBlob(JSON.stringify(runs, null, 2), "application/json", QUIZ_RUNS_FILE_NAME);
    let file;
    if (fileId) {
      file = Drive.Files.update({ mimeType: "application/json" }, fileId, blob, { fields: "id,name" });
    } else {
      file = Drive.Files.create({
        name: QUIZ_RUNS_FILE_NAME,
        mimeType: "application/json",
        appProperties: { application: "NordicQuizArena", contentType: "quiz-history" }
      }, blob, { fields: "id,name" });
      properties.setProperty(QUIZ_RUNS_FILE_ID_PROPERTY, file.id);
    }
    return jsonResponse({ success: true, message: "Spielerbereinigte Quizhistorie gespeichert", fileName: file.name, count: runs.length });
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
