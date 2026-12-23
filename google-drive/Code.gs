const FILE_NAME = "NordicQuizArena_Fragenbibliothek.json";
const FILE_ID_PROPERTY = "NQA_QUESTIONS_FILE_ID";
const TOKEN_PROPERTY = "SYNC_TOKEN";
const QUIZ_RUNS_FILE_NAME = "NordicQuizArena_Quizabend_Historie.json";
const QUIZ_RUNS_FILE_ID_PROPERTY = "NQA_QUIZ_RUNS_FILE_ID";
const QUESTION_DELTAS_FOLDER_PROPERTY = "NQA_QUESTION_DELTAS_FOLDER_ID";
const QUESTION_DELTAS_FOLDER_NAME = "NordicQuizArena_Fragen_Aenderungen";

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
    if (request.action === "saveQuestion") return saveSingleQuestion(request.data);
    if (request.action === "deleteQuestion") return deleteSingleQuestion(request.questionId);
    if (request.action === "saveQuizRun") return saveQuizRun(request.data);
    if (request.action === "loadQuizRuns") return loadQuizRuns();
    if (request.action === "replaceQuizRuns") return replaceQuizRuns(request.data);
    return jsonResponse({ success: false, error: "Unbekannte Aktion" });
  } catch (error) {
    return jsonResponse({ success: false, error: String(error.message || error) });
  }
}

// Einzelne Fragen werden als kleine Delta-Dateien gespeichert. Die bisherige
// Gesamtbibliothek bleibt als unveränderte Basisdatei erhalten.
function getQuestionDeltasFolder(createIfMissing) {
  const props = PropertiesService.getScriptProperties();
  let folderId = props.getProperty(QUESTION_DELTAS_FOLDER_PROPERTY);
  if (folderId) {
    try { return Drive.Files.get(folderId, { fields: "id,name,mimeType" }); }
    catch (_) { props.deleteProperty(QUESTION_DELTAS_FOLDER_PROPERTY); folderId = null; }
  }
  if (!createIfMissing) return null;
  const folder = Drive.Files.create({
    name: QUESTION_DELTAS_FOLDER_NAME,
    mimeType: "application/vnd.google-apps.folder",
    appProperties: { application: "NordicQuizArena", contentType: "question-deltas" }
  }, null, { fields: "id,name" });
  props.setProperty(QUESTION_DELTAS_FOLDER_PROPERTY, folder.id);
  return folder;
}

function listQuestionDeltaFiles(folderId) {
  const out = [];
  let pageToken;
  do {
    const options = { q: "'" + folderId + "' in parents and trashed=false", pageSize: 1000, fields: "nextPageToken,files(id,name,appProperties)" };
    if (pageToken) options.pageToken = pageToken;
    const page = Drive.Files.list(options);
    out.push.apply(out, page.files || []);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return out;
}

function readDriveJsonFile(fileId) {
  const response = UrlFetchApp.fetch(
    "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media",
    { method: "get", headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }
  );
  if (response.getResponseCode() !== 200) throw new Error("Google Drive Fehler beim Lesen einer Frage: " + response.getResponseCode());
  return JSON.parse(response.getContentText("UTF-8"));
}

function writeQuestionDelta(questionId, questionOrNull) {
  if (!questionId) throw new Error("Fragen-ID fehlt");
  const folder = getQuestionDeltasFolder(true);
  const files = listQuestionDeltaFiles(folder.id);
  const existing = files.find(file => file.appProperties && file.appProperties.questionId === String(questionId));
  const isDelete = questionOrNull === null;
  const name = "question_" + String(questionId).replace(/[^a-zA-Z0-9_-]/g, "_") + ".json";
  const data = isDelete ? { questionId: String(questionId), deleted: true, updatedAt: new Date().toISOString() } : { questionId: String(questionId), deleted: false, question: questionOrNull };
  const blob = Utilities.newBlob(JSON.stringify(data), "application/json", name);
  if (existing) {
    Drive.Files.update({ mimeType: "application/json", appProperties: { application: "NordicQuizArena", questionId: String(questionId), contentType: "question-delta" } }, existing.id, blob, { fields: "id,name" });
  } else {
    Drive.Files.create({ name: name, mimeType: "application/json", parents: [folder.id], appProperties: { application: "NordicQuizArena", questionId: String(questionId), contentType: "question-delta" } }, blob, { fields: "id,name" });
  }
  return jsonResponse({ success: true, message: isDelete ? "Frage gelöscht" : "Frage einzeln gespeichert", questionId: String(questionId) });
}

function saveSingleQuestion(question) {
  if (!question || !question.id || typeof question !== "object") return jsonResponse({ success: false, error: "Ungültige Frage erhalten" });
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); return writeQuestionDelta(question.id, question); }
  finally { if (lock.hasLock()) lock.releaseLock(); }
}

function deleteSingleQuestion(questionId) {
  if (!questionId) return jsonResponse({ success: false, error: "Fragen-ID fehlt" });
  const lock = LockService.getScriptLock();
  try { lock.waitLock(20000); return writeQuestionDelta(questionId, null); }
  finally { if (lock.hasLock()) lock.releaseLock(); }
}

function applyQuestionDeltas(baseData) {
  const folder = getQuestionDeltasFolder(false);
  if (!folder) return baseData;
  const files = listQuestionDeltaFiles(folder.id);
  const byId = new Map((baseData.questions || []).map(question => [String(question.id), question]));
  files.forEach(file => {
    const delta = readDriveJsonFile(file.id);
    if (!delta || !delta.questionId) return;
    if (delta.deleted) byId.delete(String(delta.questionId));
    else if (delta.question && delta.question.id) byId.set(String(delta.questionId), delta.question);
  });
  baseData.questions = Array.from(byId.values());
  return baseData;
}

function clearQuestionDeltas() {
  const folder = getQuestionDeltasFolder(false);
  if (!folder) return;
  listQuestionDeltaFiles(folder.id).forEach(file => Drive.Files.delete(file.id));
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
    clearQuestionDeltas();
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
  const data = JSON.parse(response.getContentText("UTF-8"));
  return jsonResponse({ success: true, data: applyQuestionDeltas(data) });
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
