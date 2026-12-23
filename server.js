const express = require("express");
const http = require("http");
const session = require("express-session");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.set("trust proxy", 1);

const PORT = process.env.PORT || 3000;
const DRIVE_SYNC_URL = process.env.GOOGLE_DRIVE_SCRIPT_URL || "";
const DRIVE_SYNC_TOKEN = process.env.GOOGLE_DRIVE_SYNC_TOKEN || "";
let driveSyncState = { configured: !!(DRIVE_SYNC_URL && DRIVE_SYNC_TOKEN), status: "Nicht verbunden", lastSync: null, error: null };
const PASSWORD = process.env.MASTER_PASSWORD;

if (!PASSWORD) {
  console.error("FEHLER: MASTER_PASSWORD ist in Render nicht gesetzt.");
}

app.use(express.json({ limit: "6mb" }));

const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 8 * 60 * 60 * 1000
  }
});

app.use(sessionMiddleware);
io.engine.use(sessionMiddleware);
app.use(express.static("public"));

const rooms = new Map();
const ROOM_IDLE_TTL_MS = 12 * 60 * 60 * 1000;
const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCode() {
  let value;
  do {
    value = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  } while (rooms.has(value));
  return value;
}

function normalizeName(name) {
  return String(name || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("de-DE");
}


function normalizeQuizAnswer(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("de-DE");
}

function distanceKm(lat1, lon1, lat2, lon2) {
  const rad = value => value * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function parseEstimateValue(value) {
  // Erlaubt z. B. "13223km", "13 223 km" und Dezimalkommas.
  const normalized = String(value ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  const match = normalized.match(/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)/);
  return match ? Number(match[0]) : NaN;
}
function scoreSubmittedAnswer(question, submitted, pointsPerQuestion = 100) {
  const maxPoints = Math.max(1, Number(pointsPerQuestion) || 100);
  if (question.type === "map") {
    const lat = Number(submitted?.lat), lng = Number(submitted?.lng);
    const targetLat = Number(question.targetLat), targetLng = Number(question.targetLng);
    if (![lat, lng, targetLat, targetLng].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return 0;
    const distance = distanceKm(lat, lng, targetLat, targetLng);
    if (distance <= 50) return 100;
    if (distance <= 100) return 75;
    if (distance <= 200) return 50;
    if (distance <= 300) return 25;
    if (distance <= 400) return 15;
    return 0;
  }
  if (question.type === "estimate") {
    const guess = parseEstimateValue(submitted);
    const target = parseEstimateValue(question.answer);
    if (!Number.isFinite(guess) || !Number.isFinite(target)) return 0;
    const deviation = target === 0 ? (guess === 0 ? 0 : Infinity) : Math.abs(guess - target) / Math.abs(target) * 100;
    if (deviation <= 10) return 100;
    if (deviation <= 20) return 90;
    if (deviation <= 30) return 80;
    if (!Number.isFinite(deviation)) return 0;
    return Math.max(0, 80 - Math.ceil((deviation - 30) / 10) * 10);
  }
  return normalizeQuizAnswer(submitted) === normalizeQuizAnswer(question.answer) ? maxPoints : 0;
}
function publicQuestion(q) {
  if (!q) return null;
  return { serverTime: Date.now(), id: q.id, text: q.text, type: q.type, category: q.category, isPractice: Boolean(q.isPractice), targetState: q.targetState || null, options: q.options || [], answerTime: q.answerTime, startedAt: q.startedAt, endsAt: q.endsAt, remainingMs: q.remainingMs, status: q.status, ...(q.status !== "active" && ["multiple_choice", "true_false", "picture"].includes(q.type) ? { correctAnswer: q.answer } : {}), ...(q.type === "picture" && q.imageData ? { imageData: q.imageData } : {}) };
}
function buildQuestionReveal(room, question) {
  if (!question || !["map", "estimate"].includes(question.type)) return null;
  const results = [...room.players.entries()].map(([id, player]) => {
    const answered = Boolean(player.answerSubmitted && player.answerQuestionId === question.id);
    const submitted = answered ? player.submittedAnswer : null;
    const points = answered ? Number(player.lastQuestionPoints) || 0 : 0;
    let distanceKmValue = null, deviationPercent = null;
    if (question.type === "map" && answered && submitted && Number.isFinite(Number(submitted.lat)) && Number.isFinite(Number(submitted.lng))) {
      const exactDistance = distanceKm(Number(submitted.lat), Number(submitted.lng), Number(question.targetLat), Number(question.targetLng));
      distanceKmValue = Math.round(exactDistance * 10) / 10;
      var distanceKmExact = exactDistance;
    }
    if (question.type === "estimate" && answered) {
      const guess = parseEstimateValue(submitted);
      const target = parseEstimateValue(question.answer);
      if (Number.isFinite(guess) && Number.isFinite(target)) deviationPercent = target === 0 ? (guess === 0 ? 0 : null) : Math.round(Math.abs(guess-target) / Math.abs(target) * 1000) / 10;
    }
    return { playerId:id, playerName:player.name, answered, answer:submitted, points, distanceKm:distanceKmValue, ...(question.type === "map" ? { distanceKmExact: Number.isFinite(distanceKmExact) ? distanceKmExact : null } : {}), deviationPercent };
  }).sort((a,b) => a.points-b.points || a.playerName.localeCompare(b.playerName, "de"));
  return {
    questionType: question.type,
    questionText: question.text,
    correctAnswer: question.type === "estimate" ? question.answer : null,
    target: question.type === "map" ? { lat:question.targetLat, lng:question.targetLng, name:question.targetLocationName || "Zielort" } : null,
    results,
    revealSeconds: Math.max(3, Math.min(15, Number(room.settings?.resultRevealSeconds) || 8)),
    revealStartedAt: Date.now(),
    serverTime: Date.now()
  };
}
function stopQuestionTimer(room) {
  if (room.questionTimer) clearTimeout(room.questionTimer);
  room.questionTimer = null;
}
function scheduleQuestionTimer(room) {
  stopQuestionTimer(room);
  if (!room.currentQuestion || room.currentQuestion.status !== "active" || !room.currentQuestion.endsAt) return;
  const delay = Math.max(0, room.currentQuestion.endsAt - Date.now());
  room.questionTimer = setTimeout(() => {
    if (!room.currentQuestion || room.currentQuestion.status !== "active") return;
    room.currentQuestion.status = "time_up";
    room.currentQuestion.endsAt = null;
    const q = room.currentQuestion;
    for (const player of room.players.values()) {
      if (player.answerSubmitted && player.answerQuestionId === q.id) {
        const points = q.isPractice ? 0 : scoreSubmittedAnswer(q, player.submittedAnswer, 100);
        player.points = (Number(player.points) || 0) + points;
        player.lastQuestionPoints = points;
        if (q.type === "map") player.lastQuestionDistanceKm = Math.round(distanceKm(Number(player.submittedAnswer.lat), Number(player.submittedAnswer.lng), Number(q.targetLat), Number(q.targetLng)));
      } else {
        player.lastQuestionPoints = 0;
      }
    }
    q.endedAt = Date.now();
    if (!q.isPractice) {
      recordQuestionResult(room, q);
      persistQuizRun(room).then(result => {
        io.to(room.code).emit("quiz:history-save-status", { status: result.synced ? "synced" : result.localOnly ? "local_only" : result.ok ? "saved" : "error" });
      });
    }
    io.to(room.code).emit("quiz:question-ended", { reason: "time_up" });
    const reveal = buildQuestionReveal(room, q);
    if (reveal) io.to(room.code).emit("quiz:question-reveal", reveal);
    io.to(room.code).emit("room:update", roomView(room));
    if (room.preparedQuiz) {
      room.preparedQuiz.waitingForMaster = true;
      io.to(room.code).emit("quiz:awaiting-master", { message: "Auswertung abgeschlossen. Der Master kann die nächste Frage freigeben." });
      io.to(room.code).emit("room:update", roomView(room));
    }
  }, delay);
}
function clearPreparedTimers(room) {
  if (room.announcementTimer) clearTimeout(room.announcementTimer);
  if (room.autoAdvanceTimer) clearTimeout(room.autoAdvanceTimer);
  room.announcementTimer = null;
  room.autoAdvanceTimer = null;
}
function releasePreparedQuestion(room) {
  const plan = room.preparedQuiz;
  if (!plan || room.quiz?.status !== "running") return;
  const round = plan.rounds[plan.roundIndex];
  const questionId = round?.questionIds?.[plan.questionIndex];
  const store = readQuestionStore();
  const q = (store.questions || []).find(item => String(item.id) === String(questionId));
  if (!q) {
    io.to(room.code).emit("quiz:plan-error", { message: "Eine vorbereitete Frage wurde nicht gefunden. Bitte Quizabend prüfen." });
    return;
  }
  const answerTime = q.type === "picture" ? 30 : Math.max(1, Math.min(20, Number(room.settings?.answerTime) || 20));
  const isPractice=String(round.practiceQuestionId||"")===String(q.id);
  let options=Array.isArray(q.options)?[...q.options]:[];
  if(q.type==="true_false" && options.length===0) options=["Richtig","Falsch"];
  if(plan.shuffleAnswers && ["multiple_choice","true_false","picture"].includes(q.type) && options.length>1){for(let i=options.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[options[i],options[j]]=[options[j],options[i]];}}
  room.currentQuestion = { id:q.id, text:q.text, type:q.type, category:q.category||"Allgemein", roundName:round.name, roundIndex:plan.roundIndex, isPractice, options, answer:q.answer, imageData:q.imageData || null, targetLocationId:q.targetLocationId, targetLocationName:q.targetLocationName, targetLat:q.targetLat, targetLng:q.targetLng, answerTime, startedAt:Date.now(), endsAt:Date.now()+answerTime*1000, pausedDurationMs:0, pauseStartedAt:null, status:"active" };
  for (const player of room.players.values()) { player.answerSubmitted=false; player.submittedAnswer=null; player.answerQuestionId=q.id; player.answerSubmittedAt=null; player.answerResponseTimeMs=null; player.lastQuestionPoints=0; }
  scheduleQuestionTimer(room);
  io.to(room.code).emit("quiz:question", publicQuestion(room.currentQuestion));
  io.to(room.code).emit("room:update", roomView(room));
}
function announcePreparedRound(room) {
  const plan=room.preparedQuiz;
  if (!plan || room.quiz?.status !== "running") return;
  const round=plan.rounds[plan.roundIndex];
  if (!round) {
    plan.completed = true;
    plan.waitingForMaster = false;
    io.to(room.code).emit("quiz:plan-complete", { message: "Alle vorbereiteten Runden sind abgeschlossen. Der Master kann das Quiz jetzt beenden." });
    io.to(room.code).emit("room:update", roomView(room));
    return;
  }
  const title=String(round.category||round.name||"Nächste Runde");
  const payload={title,roundName:round.name,roundNumber:plan.roundIndex+1,totalRounds:plan.rounds.length,durationMs:5000,serverTime:Date.now(),endsAt:Date.now()+5000};
  io.to(room.code).emit("quiz:round-announcement",payload);
  room.announcementTimer=setTimeout(()=>{room.announcementTimer=null;releasePreparedQuestion(room);},5000);
}
function advancePreparedQuiz(room) {
  const plan=room.preparedQuiz;
  if (!plan || room.quiz?.status !== "running" || !plan.waitingForMaster) return;
  plan.waitingForMaster = false;
  const round=plan.rounds[plan.roundIndex];
  plan.questionIndex++;
  if (plan.questionIndex >= (round?.questionIds?.length||0)) { plan.roundIndex++; plan.questionIndex=0; announcePreparedRound(room); }
  else releasePreparedQuestion(room);
}
function roomView(room) {
  room.lastActivityAt = Date.now();
  return {
    serverTime: Date.now(),
    code: room.code,
    maxPlayers: room.maxPlayers,
    settings: room.settings || { masterPlays: true, quizLeaderOutOfCompetition: false, answerTime: 20, pointsPerQuestion: 100, resultRevealSeconds: 8 },
    quiz: room.quiz || { status: "lobby", startedAt: null, pausedAt: null, endedAt: null },
    currentQuestion: room.currentQuestion ? publicQuestion(room.currentQuestion) : null,
    preparedQuiz: room.preparedQuiz ? { planName: room.preparedQuiz.name, roundIndex: room.preparedQuiz.roundIndex, questionIndex: room.preparedQuiz.questionIndex, waitingForMaster: Boolean(room.preparedQuiz.waitingForMaster), completed: Boolean(room.preparedQuiz.completed) } : null,
    players: [...room.players.entries()].map(([id, player]) => ({
      id,
      name: player.name,
      isMasterPlayer: Boolean(player.isMasterPlayer),
      outOfCompetition: Boolean(player.outOfCompetition),
      connected: player.connected,
      points: Number.isFinite(Number(player.points)) ? Number(player.points) : 0,
      answered: Boolean(player.answerSubmitted && player.answerQuestionId === room.currentQuestion?.id),
      lastQuestionPoints: Number(player.lastQuestionPoints) || 0,
      lastQuestionDistanceKm: Number.isFinite(Number(player.lastQuestionDistanceKm)) ? Number(player.lastQuestionDistanceKm) : null
    }))
  };
}

const questionStorePath = path.join(__dirname, "data", "questions.json");
const quizHistoryPath = path.join(__dirname, "data", "quiz-history.json");

function readLocalQuizHistory() {
  try {
    const parsed = JSON.parse(fs.readFileSync(quizHistoryPath, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) { return []; }
}
function writeLocalQuizHistory(entries) {
  fs.mkdirSync(path.dirname(quizHistoryPath), { recursive: true });
  fs.writeFileSync(quizHistoryPath, JSON.stringify(entries, null, 2), "utf8");
}
function updateQuizRunPlayers(room) {
  const run = room.quizRun;
  if (!run) return;
  if (!run.players || typeof run.players !== "object" || Array.isArray(run.players)) run.players = {};
  for (const [id, player] of room.players.entries()) {
    if (player.outOfCompetition) {
      run.quizLeader = { name: player.name, points: Number(player.points) || 0, outOfCompetition: true };
      continue;
    }
    const prior = run.players[id] || { id, name: player.name, isMasterPlayer: Boolean(player.isMasterPlayer), answeredCount: 0, correctCount: 0, incorrectCount: 0, unansweredCount: 0, totalPoints: 0, responseTimesMs: [] };
    prior.name = player.name;
    prior.isMasterPlayer = Boolean(player.isMasterPlayer);
    prior.totalPoints = Number(player.points) || 0;
    run.players[id] = prior;
  }
  run.playerCount = Object.keys(run.players).length;
}
function recordQuestionResult(room, question) {
  const run = room.quizRun;
  if (!run || !question || run.questionResults.some(item => item.questionId === question.id && item.startedAt === new Date(question.startedAt).toISOString())) return;
  const answers = [];
  for (const [id, player] of room.players.entries()) {
    if (player.outOfCompetition) {
      run.quizLeader = { name: player.name, points: Number(player.points) || 0, outOfCompetition: true };
      continue;
    }
    const answered = Boolean(player.answerSubmitted && player.answerQuestionId === question.id);
    const points = answered ? Number(player.lastQuestionPoints) || 0 : 0;
    const responseTimeMs = answered && Number.isFinite(Number(player.answerResponseTimeMs))
      ? Math.max(0, Number(player.answerResponseTimeMs))
      : null;
    const distance = question.type === "map" && answered
      ? Math.round(distanceKm(Number(player.submittedAnswer.lat), Number(player.submittedAnswer.lng), Number(question.targetLat), Number(question.targetLng)) * 10) / 10
      : null;
    answers.push({
      playerId: id,
      playerName: player.name,
      answered,
      answer: answered ? player.submittedAnswer : null,
      points,
      isCorrect: answered ? points >= 100 : false,
      responseTimeMs,
      distanceKm: distance
    });
    if (!run.players[id]) run.players[id] = { id, name: player.name, isMasterPlayer: Boolean(player.isMasterPlayer), answeredCount: 0, correctCount: 0, incorrectCount: 0, unansweredCount: 0, totalPoints: 0, responseTimesMs: [] };
    const summary = run.players[id];
    summary.name = player.name;
    summary.totalPoints = Number(player.points) || 0;
    if (answered) {
      summary.answeredCount++;
      if (points >= 100) summary.correctCount++; else summary.incorrectCount++;
      if (responseTimeMs !== null) summary.responseTimesMs.push(responseTimeMs);
    } else summary.unansweredCount++;
  }
  run.questionResults.push({
    questionId: question.id,
    questionText: question.text,
    questionType: question.type,
    category: question.category || "Allgemein",
    roundName: question.roundName || "Freies Quiz",
    roundIndex: Number.isInteger(question.roundIndex) ? question.roundIndex : null,
    correctAnswer: question.answer,
    options: Array.isArray(question.options) ? question.options : [],
    startedAt: new Date(question.startedAt).toISOString(),
    endedAt: new Date(question.endedAt || Date.now()).toISOString(),
    answerTimeSeconds: question.answerTime,
    answers
  });
  run.questionCount = run.questionResults.length;
  updateQuizRunPlayers(room);
}
function persistQuizRun(room) {
  const run = room.quizRun;
  if (!run) return Promise.resolve({ ok: false, skipped: true });
  updateQuizRunPlayers(room);
  run.updatedAt = new Date().toISOString();
  const snapshot = JSON.parse(JSON.stringify(run));
  const local = readLocalQuizHistory();
  const index = local.findIndex(item => item.id === snapshot.id);
  if (index >= 0) local[index] = snapshot; else local.push(snapshot);
  writeLocalQuizHistory(local);

  room.quizRunSaveChain = (room.quizRunSaveChain || Promise.resolve()).then(async () => {
    if (!DRIVE_SYNC_URL || !DRIVE_SYNC_TOKEN) {
      run.saveStatus = "local_only";
      return { ok: true, localOnly: true };
    }
    try {
      await driveRequest({ action: "saveQuizRun", data: snapshot });
      run.saveStatus = "synced";
      run.saveError = null;
      return { ok: true, synced: true };
    } catch (error) {
      run.saveStatus = "drive_error";
      run.saveError = error.message;
      console.error("Quizabend-Speicherung in Google Drive:", error.message);
      return { ok: false, error: error.message };
    }
  }).catch(error => ({ ok: false, error: error.message }));
  return room.quizRunSaveChain;
}
function readQuestionStore() {
  try {
    const store = JSON.parse(fs.readFileSync(questionStorePath, "utf8"));
    if (!Array.isArray(store.categories)) store.categories = ["Allgemeinwissen", "Geografie", "Landwirtschaft", "Technik"];
    if (!Array.isArray(store.questions)) store.questions = [];
    if (!Array.isArray(store.locations)) store.locations = [];
    if (!Array.isArray(store.quizPlans)) store.quizPlans = [];
    return store;
  } catch {
    return { categories: ["Allgemeinwissen", "Geografie", "Landwirtschaft", "Technik"], questions: [], locations: [], quizPlans: [] };
  }
}
// Alle Bibliotheks-Sicherungen laufen strikt nacheinander. Jeder Eintrag erhält
// einen eigenen Snapshot, damit spätere Änderungen einen laufenden Upload nicht verändern.
let questionStoreSaveChain = Promise.resolve({ ok: true, localOnly: true });
let questionStoreSaveSequence = 0;
let questionStoreLastSavedSequence = 0;
let questionStoreSavePending = 0;

function writeQuestionStoreLocalOnly(store) {
  fs.mkdirSync(path.dirname(questionStorePath), { recursive: true });
  fs.writeFileSync(questionStorePath, JSON.stringify(store, null, 2), "utf8");
}

function writeQuestionStore(store) {
  fs.mkdirSync(path.dirname(questionStorePath), { recursive: true });
  const serialized = JSON.stringify(store, null, 2);
  fs.writeFileSync(questionStorePath, serialized, "utf8");
  const sequence = ++questionStoreSaveSequence;
  if (!DRIVE_SYNC_URL || !DRIVE_SYNC_TOKEN) {
    driveSyncState = { ...driveSyncState, configured: false, status: "Nur lokal gespeichert", error: "Google Drive ist nicht eingerichtet." };
    return Promise.resolve({ ok: false, localOnly: true, sequence });
  }
  const snapshot = JSON.parse(serialized);
  questionStoreSavePending++;
  questionStoreSaveChain = questionStoreSaveChain.catch(() => ({ ok: false })).then(async () => {
    try {
      await driveRequest({ action: "save", data: snapshot });
      questionStoreLastSavedSequence = sequence;
      driveSyncState = { configured: true, status: "Synchronisiert", lastSync: new Date().toISOString(), error: null, savedSequence: sequence };
      return { ok: true, synced: true, sequence };
    } catch (error) {
      driveSyncState = { ...driveSyncState, configured: true, status: "Synchronisierung fehlgeschlagen", error: error.message, failedSequence: sequence };
      console.error(`Google-Drive-Synchronisierung fehlgeschlagen (Speichervorgang ${sequence}):`, error.message);
      return { ok: false, error: error.message, sequence };
    } finally {
      questionStoreSavePending = Math.max(0, questionStoreSavePending - 1);
    }
  });
  return questionStoreSaveChain;
}

const FEDERAL_STATES = [
  "Baden-Württemberg", "Bayern", "Berlin", "Brandenburg", "Bremen", "Hamburg",
  "Hessen", "Mecklenburg-Vorpommern", "Niedersachsen", "Nordrhein-Westfalen",
  "Rheinland-Pfalz", "Saarland", "Sachsen", "Sachsen-Anhalt", "Schleswig-Holstein", "Thüringen"
];

async function loadCloudStoreIfLocalQuestionsMissing(store) {
  const localQuestionsExist = Array.isArray(store.questions) && store.questions.length > 0;
  const localLocationsExist = Array.isArray(store.locations) && store.locations.length > 0;
  if ((localQuestionsExist && localLocationsExist) || !DRIVE_SYNC_URL || !DRIVE_SYNC_TOKEN) return store;
  try {
    const result = await driveRequest({ action: "load" });
    if (result.data && Array.isArray(result.data.questions) && Array.isArray(result.data.categories)) {
      // Bei leerem lokalem Bestand die komplette Bibliothek wiederherstellen.
      // Sind lokale Fragen vorhanden, aber Orte fehlen, nur die Ortsliste ergänzen,
      // damit keine neueren lokalen Fragen durch einen älteren Cloud-Stand ersetzt werden.
      const restored = localQuestionsExist
        ? { ...store, locations: Array.isArray(result.data.locations) ? result.data.locations : [] }
        : { ...result.data, locations: Array.isArray(result.data.locations) ? result.data.locations : [] };
      fs.mkdirSync(path.dirname(questionStorePath), { recursive: true });
      fs.writeFileSync(questionStorePath, JSON.stringify(restored, null, 2), "utf8");
      return restored;
    }
  } catch (error) {
    console.error("Google-Drive-Laden vor Ortsänderung:", error.message);
  }
  return store;
}

async function driveRequest(payload) {
  if (!DRIVE_SYNC_URL || !DRIVE_SYNC_TOKEN) throw new Error("Google Drive ist noch nicht eingerichtet.");
  const response = await fetch(DRIVE_SYNC_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ ...payload, token: DRIVE_SYNC_TOKEN }),
    redirect: "follow"
  });
  if (!response.ok) throw new Error(`Google Drive antwortet mit HTTP ${response.status}.`);
  const result = await response.json();
  // Apps Script liefert success:true; ältere Bridge-Versionen nutzten ok:true.
  if (result.success === false || result.ok === false) {
    throw new Error(result.error || "Google Drive-Synchronisierung fehlgeschlagen.");
  }
  if (result.success !== true && result.ok !== true) {
    throw new Error("Google Drive hat keine gültige Erfolgsantwort zurückgegeben.");
  }
  return result;
}
app.get("/api/master/drive/status", requireMaster, async (req, res) => {
  const configured = !!(DRIVE_SYNC_URL && DRIVE_SYNC_TOKEN);
  if (!configured) {
    return res.json({ ...driveSyncState, configured: false, status: "Nicht eingerichtet", setupNeeded: true, reachable: false, libraryExists: false });
  }

  // Kleiner Verbindungstest: Nur Dateimetadaten abfragen, niemals die
  // komplette Fragenbibliothek herunterladen. Der eigentliche Bibliotheksabruf
  // bleibt ausschließlich den Lade-/Wiederherstellungsfunktionen vorbehalten.
  try {
    const result = await driveRequest({ action: "status" });
    const libraryExists = Boolean(result.libraryExists);
    const status = libraryExists
      ? "Verbunden – Fragenbibliothek vorhanden"
      : "Verbunden – noch keine Sicherung vorhanden";
    driveSyncState = { ...driveSyncState, configured: true, status, error: null, reachable: true, libraryExists };
    return res.json({ ...driveSyncState, configured: true, setupNeeded: false, reachable: true, libraryExists });
  } catch (error) {
    driveSyncState = { ...driveSyncState, configured: true, status: "Verbindungsfehler", error: error.message, reachable: false };
    return res.status(502).json({ ...driveSyncState, configured: true, setupNeeded: false, reachable: false, libraryExists: false });
  }
});
app.post("/api/master/drive/backup", requireMaster, async (req, res) => {
  try {
    const store = readQuestionStore();
    // Manueller Backup-Button nutzt dieselbe Warteschlange wie automatische Saves.
    const saved = await writeQuestionStore(store);
    if (!saved.ok) throw new Error(saved.error || "Google Drive hat die Sicherung nicht bestätigt.");
    driveSyncState = { configured: true, status: "Synchronisiert", lastSync: new Date().toISOString(), error: null };
    res.json({ ok: true, questionCount: store.questions.length, categoryCount: store.categories.length, status: driveSyncState });
  } catch (error) {
    driveSyncState = { ...driveSyncState, status: "Sicherung fehlgeschlagen", error: error.message };
    res.status(502).json({ error: error.message });
  }
});
app.post("/api/master/drive/restore", requireMaster, async (req, res) => {
  try {
    const result = await driveRequest({ action: "load" });
    if (!result.data) return res.status(404).json({ error: "In Google Drive ist noch keine Fragenbibliothek vorhanden. Sichere zuerst den lokalen Bestand." });
    if (!Array.isArray(result.data.categories) || !Array.isArray(result.data.questions)) {
      return res.status(422).json({ error: "Die Datei in Google Drive hat kein gültiges Fragenbibliothek-Format." });
    }
    // Erst nach erfolgreicher Validierung lokal ersetzen.
    fs.mkdirSync(path.dirname(questionStorePath), { recursive: true });
    fs.writeFileSync(questionStorePath, JSON.stringify(result.data, null, 2), "utf8");
    driveSyncState = { configured: true, status: "Aus Google Drive geladen", lastSync: new Date().toISOString(), error: null };
    res.json({ ok: true, store: result.data, questionCount: result.data.questions.length, status: driveSyncState });
  } catch (error) {
    driveSyncState = { ...driveSyncState, status: "Wiederherstellung fehlgeschlagen", error: error.message };
    res.status(502).json({ error: error.message });
  }
});
// Rückwärtskompatibilität für ältere Oberfläche-Versionen: synchronisieren bedeutete bisher laden.
app.post("/api/master/drive/sync", requireMaster, async (req, res) => {
  try {
    const result = await driveRequest({ action: "load" });
    if (!result.data || !Array.isArray(result.data.categories) || !Array.isArray(result.data.questions)) return res.status(404).json({ error: "Keine gültige Fragenbibliothek in Google Drive gefunden." });
    fs.writeFileSync(questionStorePath, JSON.stringify(result.data, null, 2), "utf8");
    driveSyncState = { configured: true, status: "Aus Google Drive geladen", lastSync: new Date().toISOString(), error: null };
    res.json({ ok: true, store: result.data, status: driveSyncState });
  } catch (error) { res.status(502).json({ error: error.message }); }
});
app.get("/api/master/quiz-history", requireMaster, async (req, res) => {
  const local = readLocalQuizHistory();
  if (!DRIVE_SYNC_URL || !DRIVE_SYNC_TOKEN) {
    return res.json({ quizEvenings: local.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))), source: "local", warning: "Google Drive ist für die Quizabend-Historie noch nicht eingerichtet." });
  }
  try {
    const result = await driveRequest({ action: "loadQuizRuns" });
    const cloud = Array.isArray(result.data) ? result.data : [];
    const merged = new Map();
    for (const item of [...cloud, ...local]) {
      const existing = merged.get(item.id);
      if (!existing || String(item.updatedAt || item.endedAt || item.startedAt) >= String(existing.updatedAt || existing.endedAt || existing.startedAt)) merged.set(item.id, item);
    }
    const quizEvenings = [...merged.values()].sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    return res.json({ quizEvenings, source: "google_drive", warning: null });
  } catch (error) {
    return res.json({ quizEvenings: local.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))), source: "local", warning: `Google Drive konnte nicht geladen werden: ${error.message}` });
  }
});

app.delete("/api/master/quiz-history/:id", requireMaster, async (req, res) => {
  const quizId = String(req.params.id || "").trim();
  if (!quizId) return res.status(400).json({ error: "Ungültige Quizabend-ID." });

  let runs;
  let source = "local";
  if (DRIVE_SYNC_URL && DRIVE_SYNC_TOKEN) {
    try {
      const result = await driveRequest({ action: "loadQuizRuns" });
      if (!Array.isArray(result.data)) throw new Error("Die Google-Drive-Quizhistorie hat ein ungültiges Format.");
      const merged = new Map();
      for (const item of [...result.data, ...readLocalQuizHistory()]) {
        if (!item || !item.id) continue;
        const existing = merged.get(item.id);
        const itemDate = String(item.updatedAt || item.endedAt || item.startedAt || "");
        const existingDate = String(existing?.updatedAt || existing?.endedAt || existing?.startedAt || "");
        if (!existing || itemDate >= existingDate) merged.set(item.id, item);
      }
      runs = [...merged.values()];
      source = "google_drive";
    } catch (error) {
      return res.status(502).json({ error: `Quizabend konnte nicht sicher gelöscht werden, weil die Google-Drive-Historie nicht geladen werden konnte: ${error.message}` });
    }
  } else {
    runs = readLocalQuizHistory();
  }

  const existing = runs.find(run => String(run?.id) === quizId);
  if (!existing) return res.status(404).json({ error: "Der ausgewählte Quizabend wurde nicht gefunden." });
  const updatedRuns = runs.filter(run => String(run?.id) !== quizId);
  try {
    if (source === "google_drive") await driveRequest({ action: "replaceQuizRuns", data: updatedRuns });
    writeLocalQuizHistory(updatedRuns);
    return res.json({ ok: true, source, deletedId: quizId, deletedName: existing.name || "Quizabend", remaining: updatedRuns.length,
      message: `Quizabend „${existing.name || "Quizabend"}“ wurde vollständig aus der Historie gelöscht.` });
  } catch (error) {
    return res.status(502).json({ error: `Die zentrale Quizhistorie konnte nicht aktualisiert werden: ${error.message}` });
  }
});

app.delete("/api/master/players/:name", requireMaster, async (req, res) => {
  const requestedName = String(req.params.name || "").trim().replace(/\\s+/g, " ");
  const targetKey = normalizeName(requestedName);
  if (!targetKey) return res.status(400).json({ error: "Ungültiger Spielername." });

  let runs;
  let source = "local";
  if (DRIVE_SYNC_URL && DRIVE_SYNC_TOKEN) {
    try {
      const result = await driveRequest({ action: "loadQuizRuns" });
      if (!Array.isArray(result.data)) throw new Error("Die Google-Drive-Quizhistorie hat ein ungültiges Format.");
      // Wie beim normalen Laden werden Cloud- und lokale Datensätze anhand ihrer
      // Aktualität zusammengeführt, damit noch nicht synchronisierte lokale Abende
      // bei der Profil-Löschung nicht verloren gehen.
      const merged = new Map();
      for (const item of [...result.data, ...readLocalQuizHistory()]) {
        if (!item || !item.id) continue;
        const existing = merged.get(item.id);
        const itemDate = String(item.updatedAt || item.endedAt || item.startedAt || "");
        const existingDate = String(existing?.updatedAt || existing?.endedAt || existing?.startedAt || "");
        if (!existing || itemDate >= existingDate) merged.set(item.id, item);
      }
      runs = [...merged.values()];
      source = "google_drive";
    } catch (error) {
      return res.status(502).json({ error: `Spieler konnte nicht sicher gelöscht werden, weil die Google-Drive-Historie nicht geladen werden konnte: ${error.message}` });
    }
  } else {
    runs = readLocalQuizHistory();
  }

  let removedEntries = 0;
  let removedAnswers = 0;
  const updatedRuns = runs.map(run => {
    if (!run || typeof run !== "object") return run;
    const next = { ...run };
    if (next.players && typeof next.players === "object" && !Array.isArray(next.players)) {
      for (const [id, player] of Object.entries(next.players)) {
        if (normalizeName(player?.name) === targetKey) {
          delete next.players[id];
          removedEntries++;
        }
      }
    }
    if (Array.isArray(next.questionResults)) {
      next.questionResults = next.questionResults.map(question => {
        if (!question || !Array.isArray(question.answers)) return question;
        const before = question.answers.length;
        const answers = question.answers.filter(answer => normalizeName(answer?.playerName) !== targetKey);
        removedAnswers += before - answers.length;
        return { ...question, answers };
      });
    }
    if (Number.isFinite(Number(next.playerCount))) {
      next.playerCount = Object.keys(next.players || {}).length;
    }
    next.updatedAt = new Date().toISOString();
    return next;
  });

  if (!removedEntries && !removedAnswers) {
    return res.status(404).json({ error: `Für „${requestedName}“ wurden keine gespeicherten Spielerdaten gefunden.` });
  }

  try {
    if (source === "google_drive") {
      // Erst die zentrale Historie erfolgreich aktualisieren, danach den lokalen Cache.
      await driveRequest({ action: "replaceQuizRuns", data: updatedRuns });
    }
    writeLocalQuizHistory(updatedRuns);
    return res.json({
      ok: true,
      source,
      removedEntries,
      removedAnswers,
      message: `Spieler „${requestedName}“ wurde aus ${removedEntries} Quizabend-Datensätzen und ${removedAnswers} Antwortdatensätzen entfernt.`
    });
  } catch (error) {
    return res.status(502).json({ error: `Die zentrale Quizhistorie konnte nicht aktualisiert werden: ${error.message}` });
  }
});

app.get("/api/master/locations", requireMaster, async (req, res) => {
  let store = readQuestionStore();
  store = await loadCloudStoreIfLocalQuestionsMissing(store);
  res.json({ states: FEDERAL_STATES, locations: store.locations || [] });
});

app.post("/api/master/locations", requireMaster, async (req, res) => {
  const state = String(req.body?.state || "").trim();
  const name = String(req.body?.name || "").trim().replace(/\\s+/g, " ");
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  if (!FEDERAL_STATES.includes(state)) return res.status(400).json({ error: "Bitte ein gültiges Bundesland auswählen." });
  if (name.length < 2 || name.length > 100) return res.status(400).json({ error: "Der Ortsname muss 2 bis 100 Zeichen lang sein." });
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 47 || lat > 56 || lng < 5 || lng > 16) {
    return res.status(400).json({ error: "Bitte einen gültigen Standort in Deutschland auf der Karte auswählen." });
  }
  let store = readQuestionStore();
  store = await loadCloudStoreIfLocalQuestionsMissing(store);
  if (!Array.isArray(store.locations)) store.locations = [];
  if (store.locations.some(x => x.state === state && x.name.toLocaleLowerCase("de-DE") === name.toLocaleLowerCase("de-DE"))) {
    return res.status(409).json({ error: "Dieser Ort ist in diesem Bundesland bereits gespeichert." });
  }
  const location = { id: crypto.randomUUID(), state, name, lat, lng, createdAt: new Date().toISOString() };
  store.locations.push(location);
  store.locations.sort((a,b) => FEDERAL_STATES.indexOf(a.state) - FEDERAL_STATES.indexOf(b.state) || a.name.localeCompare(b.name, "de"));
  writeQuestionStore(store);
  res.status(201).json({ location, states: FEDERAL_STATES, locations: store.locations, questionCount: store.questions.length });
});

app.delete("/api/master/locations/:id", requireMaster, async (req, res) => {
  let store = readQuestionStore();
  store = await loadCloudStoreIfLocalQuestionsMissing(store);
  const before = (store.locations || []).length;
  store.locations = (store.locations || []).filter(x => x.id !== req.params.id);
  if (store.locations.length === before) return res.status(404).json({ error: "Ort nicht gefunden." });
  writeQuestionStore(store);
  res.json({ states: FEDERAL_STATES, locations: store.locations });
});


app.get("/api/master/quiz-plans", requireMaster, async (req, res) => {
  let store = readQuestionStore();
  store = await loadCloudStoreIfLocalQuestionsMissing(store);
  res.json({ quizPlans: Array.isArray(store.quizPlans) ? store.quizPlans : [], questions: store.questions || [], categories: store.categories || [] });
});
app.post("/api/master/quiz-plans", requireMaster, async (req, res) => {
  let store = readQuestionStore();
  store = await loadCloudStoreIfLocalQuestionsMissing(store);
  const plans = Array.isArray(req.body?.quizPlans) ? req.body.quizPlans : null;
  if (!plans) return res.status(400).json({ error: "Ungültige Quizverwaltung." });
  const clean = plans.map(plan => ({
    id: String(plan.id || crypto.randomUUID()),
    name: String(plan.name || "").trim().slice(0,80),
    rounds: Array.isArray(plan.rounds) ? plan.rounds.map(round => ({
      id: String(round.id || crypto.randomUUID()),
      name: String(round.name || "").trim().slice(0,60),
      category: String(round.category || "").trim().slice(0,60),
      questionIds: Array.isArray(round.questionIds) ? round.questionIds.map(String) : [],
      practiceQuestionId: String(round.practiceQuestionId || "")
    })).filter(round => round.name) : [],
    shuffleAnswers: Boolean(plan.shuffleAnswers)
  })).filter(plan => plan.name);
  store.quizPlans = clean;
  writeQuestionStore(store);
  res.json({ quizPlans: clean });
});
app.get("/api/master/questions", requireMaster, async (req, res) => {
  let store = readQuestionStore();
  store = await loadCloudStoreIfLocalQuestionsMissing(store);
  res.json(store);
});
app.post("/api/master/categories", requireMaster, (req, res) => {
  const name = String(req.body?.name || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 40) return res.status(400).json({ error: "Kategorie muss 2 bis 40 Zeichen lang sein." });
  const store = readQuestionStore();
  if (store.categories.some(x => x.toLocaleLowerCase("de-DE") === name.toLocaleLowerCase("de-DE"))) return res.status(409).json({ error: "Diese Kategorie gibt es bereits." });
  store.categories.push(name); writeQuestionStore(store); res.json(store);
});
app.post("/api/master/questions", requireMaster, async (req, res) => {
  const b = req.body || {};
  const text = String(b.text || "").trim();
  const type = String(b.type || "");
  const allowed = ["multiple_choice", "picture", "map", "estimate", "true_false"];
  if (text.length < 5 || text.length > 500) return res.status(400).json({ error: "Die Frage muss 5 bis 500 Zeichen lang sein." });
  if (!allowed.includes(type)) return res.status(400).json({ error: "Ungültiger Fragetyp." });
  let store = readQuestionStore();
  store = await loadCloudStoreIfLocalQuestionsMissing(store);
  const category = String(b.category || "Allgemeinwissen").trim();
  if (!store.categories.includes(category)) return res.status(400).json({ error: "Bitte eine vorhandene Kategorie auswählen." });
  const options = Array.isArray(b.options) ? b.options.map(x => String(x).trim()).filter(Boolean).slice(0,4) : [];
  if (type === "multiple_choice" && options.length < 2) return res.status(400).json({ error: "Multiple Choice benötigt mindestens zwei Antwortmöglichkeiten." });
  if (type === "picture" && (options.length !== 4 || new Set(options).size !== 4)) return res.status(400).json({ error: "Das Bilderquiz benötigt genau vier unterschiedliche Antwortmöglichkeiten." });
  const imageData = type === "picture" ? String(b.imageData || "") : "";
  if (type === "picture" && !imageData) return res.status(400).json({ error: "Bitte ein Bild für das Bilderquiz auswählen." });
  if (imageData && (!/^data:image\/(png|jpeg|webp);base64,/.test(imageData) || imageData.length > 5600000)) return res.status(400).json({ error: "Bild ungültig oder zu groß. Erlaubt sind PNG, JPG und WebP bis 4 MB." });
  let answer = String(b.answer || "").trim();
  let target = null;
  if (type === "map") {
    target = (store.locations || []).find(item => item.id === String(b.targetLocationId || ""));
    if (!target) return res.status(400).json({ error: "Bitte einen gespeicherten Zielort auswählen." });
    answer = target.name;
  } else if (!answer) return res.status(400).json({ error: "Bitte die richtige Antwort eintragen." });
  if (type === "picture" && !options.includes(answer)) return res.status(400).json({ error: "Die richtige Antwort muss genau einer der vier Antwortmöglichkeiten entsprechen." });
  const question = {
    id: crypto.randomUUID(), text, type, category, options, answer,
    ...(target ? { targetLocationId: target.id, targetLocationName: target.name, targetState: target.state, targetLat: target.lat, targetLng: target.lng } : {}),
    ...(type === "picture" ? { imageData } : {}),
    createdAt: new Date().toISOString()
  };
  store.questions.unshift(question);
  writeQuestionStoreLocalOnly(store);
  try {
    if (!DRIVE_SYNC_URL || !DRIVE_SYNC_TOKEN) throw new Error("Google Drive ist nicht eingerichtet.");
    await driveRequest({ action: "saveQuestion", data: question });
    driveSyncState = { configured: true, status: "Frage einzeln synchronisiert", lastSync: new Date().toISOString(), error: null };
    res.status(201).json({ question, store, driveSaved: true, incremental: true });
  } catch (error) {
    driveSyncState = { ...driveSyncState, configured: true, status: "Frage lokal gespeichert – Drive-Sicherung fehlgeschlagen", error: error.message };
    console.error("Einzelspeicherung der Frage fehlgeschlagen:", error.message);
    res.status(502).json({ error: `Frage lokal gespeichert, aber Google Drive hat die Einzelsicherung nicht bestätigt: ${error.message}. Bitte nicht neu laden, bevor die Synchronisierung wiederhergestellt ist.` });
  }
});
app.put("/api/master/questions/:id", requireMaster, async (req, res) => {
  let store = readQuestionStore();
  store = await loadCloudStoreIfLocalQuestionsMissing(store);
  const q = store.questions.find(x => x.id === req.params.id);
  if (!q) return res.status(404).json({ error: "Frage nicht gefunden." });
  const b = req.body || {}; const text = String(b.text || "").trim(); const type = String(b.type || "");
  if (text.length < 5 || text.length > 500 || !["multiple_choice","picture","map","estimate","true_false"].includes(type)) return res.status(400).json({ error: "Bitte Frage und Fragetyp prüfen." });
  const category = String(b.category || "").trim(); if (!store.categories.includes(category)) return res.status(400).json({ error: "Kategorie nicht gefunden." });
  const options = Array.isArray(b.options) ? b.options.map(x=>String(x).trim()).filter(Boolean).slice(0,4) : [];
  const imageData = type === "picture" ? String(b.imageData || q.imageData || "") : "";
  if (type === "picture" && !imageData) return res.status(400).json({ error: "Bitte ein Bild für das Bilderquiz auswählen." });
  if (imageData && (!/^data:image\/(png|jpeg|webp);base64,/.test(imageData) || imageData.length > 5600000)) return res.status(400).json({ error: "Bild ungültig oder zu groß. Erlaubt sind PNG, JPG und WebP bis 4 MB." });
  if (type === "multiple_choice" && options.length < 2) return res.status(400).json({ error: "Multiple Choice benötigt mindestens zwei Antwortmöglichkeiten." });
  if (type === "picture" && (options.length !== 4 || new Set(options).size !== 4)) return res.status(400).json({ error: "Das Bilderquiz benötigt genau vier unterschiedliche Antwortmöglichkeiten." });
  let answer = String(b.answer || "").trim();
  let target = null;
  if (type === "map") {
    target = (store.locations || []).find(item => item.id === String(b.targetLocationId || ""));
    if (!target) return res.status(400).json({ error: "Bitte einen gespeicherten Zielort auswählen." });
    answer = target.name;
  } else if (!answer) return res.status(400).json({ error: "Antwortangaben sind unvollständig." });
  if (type === "picture" && !options.includes(answer)) return res.status(400).json({ error: "Die richtige Antwort muss genau einer der vier Antwortmöglichkeiten entsprechen." });
  Object.assign(q,{text,type,category,options,answer,updatedAt:new Date().toISOString()});
  if (type === "picture") q.imageData = imageData; else delete q.imageData;
  delete q.targetLocationId; delete q.targetLocationName; delete q.targetState; delete q.targetLat; delete q.targetLng;
  if (target) Object.assign(q,{targetLocationId:target.id,targetLocationName:target.name,targetState:target.state,targetLat:target.lat,targetLng:target.lng});
  writeQuestionStoreLocalOnly(store);
  try {
    if (!DRIVE_SYNC_URL || !DRIVE_SYNC_TOKEN) throw new Error("Google Drive ist nicht eingerichtet.");
    await driveRequest({ action: "saveQuestion", data: q });
    driveSyncState = { configured: true, status: "Frage einzeln synchronisiert", lastSync: new Date().toISOString(), error: null };
    res.json({ store, driveSaved: true, incremental: true });
  } catch (error) {
    driveSyncState = { ...driveSyncState, configured: true, status: "Änderung lokal gespeichert – Drive-Sicherung fehlgeschlagen", error: error.message };
    console.error("Einzelspeicherung der geänderten Frage fehlgeschlagen:", error.message);
    res.status(502).json({ error: `Änderung lokal gespeichert, aber Google Drive hat die Einzelsicherung nicht bestätigt: ${error.message}.` });
  }
});
app.delete("/api/master/questions/:id", requireMaster, async (req, res) => {
  const store = readQuestionStore(); const before = store.questions.length;
  store.questions = store.questions.filter(x => x.id !== req.params.id);
  if (store.questions.length === before) return res.status(404).json({ error: "Frage nicht gefunden." });
  writeQuestionStoreLocalOnly(store);
  try {
    if (!DRIVE_SYNC_URL || !DRIVE_SYNC_TOKEN) throw new Error("Google Drive ist nicht eingerichtet.");
    await driveRequest({ action: "deleteQuestion", questionId: req.params.id });
    driveSyncState = { configured: true, status: "Frage einzeln gelöscht", lastSync: new Date().toISOString(), error: null };
    res.json({ ...store, driveSaved: true, incremental: true });
  } catch (error) {
    driveSyncState = { ...driveSyncState, configured: true, status: "Löschung lokal gespeichert – Drive-Sicherung fehlgeschlagen", error: error.message };
    console.error("Einzellöschung der Frage fehlgeschlagen:", error.message);
    res.status(502).json({ error: `Frage lokal gelöscht, aber Google Drive hat die Änderung nicht bestätigt: ${error.message}.` });
  }
});

function requireMaster(req, res, next) {
  if (req.session && req.session.isMaster) return next();
  return res.status(401).json({ error: "Bitte zuerst als Master anmelden." });
}

app.post("/api/master/login", (req, res) => {
  if (!PASSWORD || String(req.body?.password || "") !== PASSWORD) {
    return res.status(401).json({ error: "Passwort nicht korrekt." });
  }
  req.session.isMaster = true;
  req.session.save(err => {
    if (err) return res.status(500).json({ error: "Anmeldung konnte nicht gespeichert werden." });
    res.json({ ok: true });
  });
});

app.post("/api/master/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/master/status", (req, res) => {
  res.json({ loggedIn: !!req.session?.isMaster });
});

app.post("/api/rooms", requireMaster, (req, res) => {
  const maxPlayers = Math.max(1, Math.min(20, parseInt(req.body?.maxPlayers, 10) || 20));
  const code = makeCode();
  const room = {
    code,
    createdAt: Date.now(),
    lastActivityAt: Date.now(),
    maxPlayers,
    settings: { masterPlays: true, quizLeaderOutOfCompetition: false, answerTime: 20, pointsPerQuestion: 100, resultRevealSeconds: 8 },
    quiz: { status: "lobby", startedAt: null, pausedAt: null, endedAt: null },
    players: new Map(),
    removedNames: new Set(),
    preparedQuiz: null,
    quizRun: null,
    announcementTimer: null,
    autoAdvanceTimer: null
  };
  rooms.set(code, room);
  res.json({
    room: roomView(room),
    inviteUrl: `${req.protocol}://${req.get("host")}/join/${code}`
  });
});

app.get("/api/rooms/:code", (req, res) => {
  const room = rooms.get(String(req.params.code || "").toUpperCase());
  if (!room) return res.status(404).json({ error: "Lobby nicht gefunden." });
  res.json({ room: roomView(room) });
});

app.get("/join/:code", (req, res) => {
  const code = String(req.params.code || "").toUpperCase();
  if (!rooms.has(code)) {
    return res.status(404).sendFile(process.cwd() + "/public/not-found.html");
  }
  res.sendFile(process.cwd() + "/public/index.html");
});

io.on("connection", socket => {
  const sess = socket.request.session;

  socket.on("host:join", ({ code } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });

    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) return callback({ error: "Lobby nicht gefunden." });

    socket.join(room.code);
    socket.data.hostCode = room.code;
    callback({ ok: true, room: roomView(room) });
    io.to(room.code).emit("room:update", roomView(room));
  });

  socket.on("host:join-as-player", ({ code, name } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase().trim();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });
    if (room.settings?.masterPlays === false) return callback({ error: "Die Master-Teilnahme ist in den Spieleinstellungen ausgeschaltet." });
    const cleanName = String(name || "").trim().replace(/\s+/g, " ");
    if (cleanName.length < 2 || cleanName.length > 20) return callback({ error: "Der Spielername muss 2 bis 20 Zeichen lang sein." });
    const normalized = normalizeName(cleanName);
    const existing = [...room.players.entries()].find(([id, player]) => id !== socket.data.playerId && normalizeName(player.name) === normalized);
    if (existing) return callback({ error: "Dieser Spielername ist bereits vergeben." });
    let playerId = socket.data.playerId;
    let player = playerId ? room.players.get(playerId) : null;
    if (player && player.isMasterPlayer) {
      player.name = cleanName;
      player.connected = true;
      player.socketId = socket.id;
    } else {
      if (room.players.size >= room.maxPlayers) return callback({ error: "Die Lobby ist voll. Der Master benötigt einen der freien Spielerplätze." });
      playerId = crypto.randomUUID();
      player = { name: cleanName, connected: true, socketId: socket.id, points: 0, answerSubmitted: false, submittedAnswer: null, answerQuestionId: null, answerSubmittedAt: null, lastQuestionPoints: 0, isMasterPlayer: true };
      room.players.set(playerId, player);
    }
    socket.data.roomCode = roomCode;
    socket.data.playerId = playerId;
    socket.join(roomCode);
    callback({ ok: true, playerId, room: roomView(room) });
    io.to(roomCode).emit("room:update", roomView(room));
  });

  socket.on("player:join", ({ code, name } = {}, callback = () => {}) => {
    const roomCode = String(code || "").toUpperCase().trim();
    const cleanName = String(name || "").trim().replace(/\s+/g, " ");
    const room = rooms.get(roomCode);

    if (!room) return callback({ error: "Spielcode oder Einladungslink ungültig." });
    if (cleanName.length < 2 || cleanName.length > 20) {
      return callback({ error: "Name muss 2 bis 20 Zeichen lang sein." });
    }

    const normalized = normalizeName(cleanName);
    if (room.removedNames.has(normalized)) {
      return callback({ error: "Du wurdest aus dieser Lobby entfernt und kannst nicht erneut beitreten." });
    }

    // Reconnect an existing disconnected player instead of creating a duplicate.
    const existing = [...room.players.entries()].find(([, player]) =>
      normalizeName(player.name) === normalized
    );

    if (existing) {
      const [existingId, player] = existing;
      if (player.connected) {
        return callback({ error: "Name in dieser Lobby bereits vergeben." });
      }

      player.connected = true;
      player.socketId = socket.id;
      socket.data.roomCode = roomCode;
      socket.data.playerId = existingId;
      socket.join(roomCode);

      callback({ ok: true, room: roomView(room), reconnected: true });
      io.to(roomCode).emit("room:update", roomView(room));
      return;
    }

    if (room.players.size >= room.maxPlayers) {
      return callback({ error: "Lobby ist voll." });
    }

    const playerId = crypto.randomUUID();
    room.players.set(playerId, {
      name: cleanName,
      connected: true,
      socketId: socket.id,
      points: 0,
      answerSubmitted: false,
      submittedAnswer: null,
      answerQuestionId: null,
      answerSubmittedAt: null,
      lastQuestionPoints: 0
    });

    socket.data.roomCode = roomCode;
    socket.data.playerId = playerId;
    socket.join(roomCode);

    callback({ ok: true, room: roomView(room), reconnected: false });
    io.to(roomCode).emit("room:update", roomView(room));
  });

  socket.on("player:leave", ({ code } = {}, callback = () => {}) => {
    const roomCode = String(code || socket.data.roomCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    const playerId = socket.data.playerId;
    const player = room?.players.get(playerId);
    if (player && player.socketId === socket.id) {
      room.players.delete(playerId);
      socket.leave(roomCode);
      socket.data.roomCode = null;
      socket.data.playerId = null;
      io.to(roomCode).emit("room:update", roomView(room));
    }
    callback?.({ ok: true });
  });

  socket.on("player:submit-answer", ({ code, answer } = {}, callback = () => {}) => {
    const roomCode = String(code || socket.data.roomCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    const playerId = socket.data.playerId;
    const player = room?.players.get(playerId);
    const q = room?.currentQuestion;
    if (!player || player.socketId !== socket.id) return callback({ error: "Spielersitzung nicht gefunden." });
    if (room.quiz?.status !== "running" || !q || q.status !== "active" || !q.endsAt || q.endsAt <= Date.now()) return callback({ error: "Die Antwortzeit ist bereits abgelaufen." });
    if (player.answerSubmitted && player.answerQuestionId === q.id) return callback({ error: "Du hast bereits geantwortet." });
    let cleanAnswer = answer;
    if (q.type === "map") {
      const lat = Number(answer?.lat), lng = Number(answer?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return callback({ error: "Bitte markiere einen gültigen Punkt auf der Karte." });
      cleanAnswer = { lat, lng };
    } else {
      cleanAnswer = String(answer ?? "").trim();
      if (!cleanAnswer || cleanAnswer.length > 200) return callback({ error: "Bitte gib eine gültige Antwort ein." });
    }
    player.answerSubmitted = true;
    player.submittedAnswer = cleanAnswer;
    player.answerQuestionId = q.id;
    player.answerSubmittedAt = Date.now();
    player.answerResponseTimeMs = Math.max(0, player.answerSubmittedAt - q.startedAt - (Number(q.pausedDurationMs) || 0));
    callback({ ok: true, message: "Antwort wurde abgegeben." });
    io.to(roomCode).emit("room:update", roomView(room));
  });

  socket.on("host:load-quiz-plan", ({ code, planId } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({error:"Master-Anmeldung erforderlich."});
    const roomCode=String(code||socket.data.hostCode||"").toUpperCase();
    const room=rooms.get(roomCode); if(!room) return callback({error:"Lobby nicht gefunden."});
    if(!["lobby","ended"].includes(room.quiz?.status)) return callback({error:"Ein Quizabend kann nur in einer Lobby oder nach Beenden eines Quizabends geladen werden."});
    const store=readQuestionStore(); const plan=(store.quizPlans||[]).find(p=>String(p.id)===String(planId));
    if(!plan) return callback({error:"Der gespeicherte Quizabend wurde nicht gefunden."});
    const rounds=(plan.rounds||[]).map(r=>{const ids=Array.isArray(r.questionIds)?r.questionIds.map(String):[];const practiceId=ids.includes(String(r.practiceQuestionId||""))?String(r.practiceQuestionId):"";return {id:r.id,name:r.name,category:r.category||r.name,questionIds:practiceId?[practiceId,...ids.filter(id=>id!==practiceId)]:ids,practiceQuestionId:practiceId};}).filter(r=>r.questionIds.length);
    if(!rounds.length) return callback({error:"Dieser Quizabend enthält noch keine Fragen."});
    const known=new Set((store.questions||[]).map(q=>String(q.id)));
    if(rounds.some(r=>r.questionIds.some(id=>!known.has(String(id))))) return callback({error:"Mindestens eine vorbereitete Frage fehlt in der Fragenbibliothek."});
    clearPreparedTimers(room); room.preparedQuiz={id:plan.id,name:plan.name,rounds,shuffleAnswers:Boolean(plan.shuffleAnswers),roundIndex:0,questionIndex:0,waitingForMaster:false,completed:false};
    callback({ok:true,planName:plan.name,roundCount:rounds.length,questionCount:rounds.reduce((n,r)=>n+r.questionIds.length,0),room:roomView(room)});
    io.to(roomCode).emit("room:update",roomView(room));
  });

  socket.on("host:quiz-control", ({ code, action } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });

    const now = new Date().toISOString();
    if (!room.quiz) room.quiz = { status: "lobby", startedAt: null, pausedAt: null, endedAt: null };
    if (action === "start") {
      if (room.quiz.status !== "lobby" && room.quiz.status !== "ended") return callback({ error: "Das Quiz kann nur aus der Lobby oder nach einem beendeten Durchgang gestartet werden." });
      // Ein Neustart verwendet dieselbe Lobby und denselben vorbereiteten Quizabend,
      // setzt aber den vorherigen Durchgang vollständig zurück.
      clearPreparedTimers(room);
      stopQuestionTimer(room);
      room.currentQuestion = null;
      for (const player of room.players.values()) {
        player.points = 0;
        player.outOfCompetition = Boolean(room.settings?.quizLeaderOutOfCompetition && player.isMasterPlayer);
        player.answerSubmitted = false;
        player.submittedAnswer = null;
        player.answerQuestionId = null;
        player.lastQuestionPoints = 0;
        player.lastQuestionDistanceKm = null;
      }
      if (room.preparedQuiz) {
        room.preparedQuiz.roundIndex = 0;
        room.preparedQuiz.questionIndex = 0;
        room.preparedQuiz.waitingForMaster = false;
        room.preparedQuiz.completed = false;
      }
      room.quiz = { status: "running", startedAt: now, pausedAt: null, endedAt: null };
      room.quizRun = {
        id: crypto.randomUUID(),
        roomCode,
        name: room.preparedQuiz?.name || "Freier Quizabend",
        status: "running",
        startedAt: now,
        endedAt: null,
        playerCount: room.players.size,
        plannedQuestionCount: room.preparedQuiz ? room.preparedQuiz.rounds.reduce((sum, round) => sum + round.questionIds.length, 0) : null,
        rounds: room.preparedQuiz ? room.preparedQuiz.rounds.map(round => ({ name: round.name, category: round.category, questionIds: [...round.questionIds] })) : [],
        questionResults: [],
        questionCount: 0,
        players: {},
        saveStatus: "pending",
        createdAt: now
      };
      updateQuizRunPlayers(room);
      persistQuizRun(room);
      if (room.preparedQuiz) announcePreparedRound(room);
    } else if (action === "pause") {
      if (room.quiz.status !== "running") return callback({ error: "Das Quiz läuft momentan nicht." });
      room.quiz.status = "paused";
      room.quiz.pausedAt = now;
      if (room.currentQuestion?.status === "active") {
        room.currentQuestion.remainingMs = Math.max(0, room.currentQuestion.endsAt - Date.now());
        room.currentQuestion.pauseStartedAt = Date.now();
        room.currentQuestion.endsAt = null;
        stopQuestionTimer(room);
      }
    } else if (action === "resume") {
      if (room.quiz.status !== "paused") return callback({ error: "Das Quiz ist nicht pausiert." });
      room.quiz.status = "running";
      room.quiz.pausedAt = null;
      if (room.currentQuestion?.status === "active" && room.currentQuestion.remainingMs != null) {
        if (room.currentQuestion.pauseStartedAt) {
          room.currentQuestion.pausedDurationMs = (Number(room.currentQuestion.pausedDurationMs) || 0) + (Date.now() - room.currentQuestion.pauseStartedAt);
          room.currentQuestion.pauseStartedAt = null;
        }
        room.currentQuestion.endsAt = Date.now() + room.currentQuestion.remainingMs;
        room.currentQuestion.remainingMs = null;
        scheduleQuestionTimer(room);
      }
    } else if (action === "end") {
      if (room.quiz.status === "lobby" || room.quiz.status === "ended") return callback({ error: "Es läuft kein Quiz, das beendet werden kann." });
      room.quiz.status = "ended";
      room.quiz.endedAt = now;
      clearPreparedTimers(room);
      stopQuestionTimer(room);
      if (room.currentQuestion?.status === "active") { room.currentQuestion.status = "cancelled"; room.currentQuestion.endsAt = null; }
      room.quiz.pausedAt = null;
      if (room.quizRun) {
        room.quizRun.status = "completed";
        room.quizRun.endedAt = now;
        room.quizRun.playerCount = room.quizRun.players ? Object.keys(room.quizRun.players).length : room.players.size;
        persistQuizRun(room).then(result => {
          io.to(roomCode).emit("quiz:history-save-status", { status: result.synced ? "synced" : result.localOnly ? "local_only" : result.ok ? "saved" : "error", error: result.error || null });
        });
      }
    } else {
      return callback({ error: "Unbekannte Steueraktion." });
    }

    const view = roomView(room);
    let finalResults = null;
    if (action === "end") {
      const ranked = [...room.players.entries()].filter(([id, player]) => !player.outOfCompetition).map(([id, player]) => ({ playerId:id, playerName:player.name, points:Number(player.points)||0 }))
        .sort((a,b) => b.points-a.points || a.playerName.localeCompare(b.playerName, "de"));
      let previous = null, rank = 0;
      ranked.forEach((item, index) => { if (previous === null || item.points !== previous) rank = index + 1; item.rank = rank; previous = item.points; });
      const quizLeader = [...room.players.values()].find(player => player.outOfCompetition);
      finalResults = { results:ranked, ...(quizLeader ? { quizLeader: { name: quizLeader.name, points: Number(quizLeader.points) || 0 } } : {}), quizName:room.quizRun?.name || "Quizabend", revealSeconds:Math.max(3,Math.min(15,Number(room.settings?.resultRevealSeconds)||8)), revealStartedAt:Date.now(), serverTime:Date.now() };
    }
    // Die Abschlussdaten gehen sowohl direkt an den auslösenden Master als auch
    // als Socket-Ereignis an alle Teilnehmer. So hängt die Master-Anzeige nicht
    // ausschließlich vom separaten Broadcast ab.
    callback({ ok: true, room: view, ...(finalResults ? { finalResults } : {}) });
    io.to(roomCode).emit("room:update", view);
    io.to(roomCode).emit("quiz:status", { status: room.quiz.status });
    if (finalResults) io.to(roomCode).emit("quiz:final-results", finalResults);
  });

  socket.on("host:close-final-results", ({ code } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });
    if (room.quiz?.status !== "ended") return callback({ error: "Das Quiz ist noch nicht abgeschlossen." });
    io.to(roomCode).emit("quiz:final-results-closed", { serverTime: Date.now() });
    callback({ ok: true });
  });

  socket.on("host:advance-prepared-quiz", ({ code } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });
    if (room.quiz?.status !== "running") return callback({ error: "Das Quiz muss laufen." });
    if (!room.preparedQuiz) return callback({ error: "Kein vorbereiteter Quizabend geladen." });
    if (room.currentQuestion?.status === "active" || !room.preparedQuiz.waitingForMaster) return callback({ error: "Die aktuelle Frage ist noch nicht ausgewertet oder die nächste Freigabe ist noch nicht möglich." });
    advancePreparedQuiz(room);
    const view = roomView(room);
    callback({ ok: true, room: view });
    io.to(roomCode).emit("room:update", view);
  });

  socket.on("host:release-question", ({ code, questionId } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });
    if (room.quiz?.status !== "running") return callback({ error: "Das Quiz muss laufen, bevor eine Frage freigegeben werden kann." });
    if (room.preparedQuiz) return callback({ error: "Ein vorbereiteter Quizabend steuert die Fragen automatisch." });
    if (room.currentQuestion?.status === "active") return callback({ error: "Die aktuelle Frage läuft noch. Bitte erst den Countdown abwarten." });
    const store = readQuestionStore();
    const q = (store.questions || []).find(item => String(item.id) === String(questionId));
    if (!q) return callback({ error: "Die ausgewählte Frage wurde nicht gefunden. Bitte Fragenliste neu laden." });
    const answerTime = q.type === "picture" ? 30 : Math.max(1, Math.min(20, Number(room.settings?.answerTime) || 20));
    room.currentQuestion = { id: q.id, text: q.text, type: q.type, category: q.category || "Allgemein", roundName: "Freies Quiz", roundIndex: null, options: Array.isArray(q.options) ? q.options : [], answer: q.answer, imageData: q.imageData || null, targetLocationId: q.targetLocationId, targetLocationName: q.targetLocationName, targetLat: q.targetLat, targetLng: q.targetLng, answerTime, startedAt: Date.now(), endsAt: Date.now() + answerTime * 1000, pausedDurationMs: 0, pauseStartedAt: null, status: "active" };
    for (const player of room.players.values()) {
      player.answerSubmitted = false;
      player.submittedAnswer = null;
      player.answerQuestionId = q.id;
      player.answerSubmittedAt = null;
      player.answerResponseTimeMs = null;
      player.lastQuestionPoints = 0;
    }
    scheduleQuestionTimer(room);
    const view = roomView(room);
    callback({ ok: true, room: view });
    io.to(roomCode).emit("quiz:question", view.currentQuestion);
    io.to(roomCode).emit("room:update", view);
  });

  socket.on("host:update-settings", ({ code, settings } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });
    const next = settings || {};
    room.settings = {
      masterPlays: next.masterPlays !== false,
      quizLeaderOutOfCompetition: next.quizLeaderOutOfCompetition === true,
      answerTime: Math.max(1, Math.min(20, parseInt(next.answerTime, 10) || 20)),
      pointsPerQuestion: Math.max(1, Math.min(1000, parseInt(next.pointsPerQuestion, 10) || 100)),
      resultRevealSeconds: Math.max(3, Math.min(15, parseInt(next.resultRevealSeconds, 10) || 8))
    };
    if (!room.settings.masterPlays) {
      for (const [id, player] of room.players.entries()) {
        if (player.isMasterPlayer) { room.players.delete(id); if (socket.data.playerId === id) { socket.data.playerId = null; socket.data.roomCode = null; } }
      }
    }
    callback({ ok: true, room: roomView(room) });
    io.to(roomCode).emit("room:update", roomView(room));
  });

  socket.on("host:update-capacity", ({ code, maxPlayers } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });
    const nextMax = Math.max(1, Math.min(20, parseInt(maxPlayers, 10) || room.maxPlayers));
    if (nextMax < room.players.size) return callback({ error: "Maximale Spielerzahl liegt unter der aktuellen Spielerzahl." });
    room.maxPlayers = nextMax;
    callback({ ok: true, room: roomView(room) });
    io.to(roomCode).emit("room:update", roomView(room));
  });

  socket.on("host:reset-room", ({ code } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });
    for (const [playerId, player] of room.players.entries()) {
      const playerSocket = player.socketId ? io.sockets.sockets.get(player.socketId) : null;
      if (playerSocket) {
        playerSocket.emit("player:removed", { message: "Der Spielraum wurde vom Master zurückgesetzt." });
        playerSocket.leave(roomCode);
      }
    }
    room.players.clear();
    room.removedNames.clear();
    callback({ ok: true, room: roomView(room) });
    io.to(roomCode).emit("room:update", roomView(room));
  });

  socket.on("host:remove-player", ({ code, playerId } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });

    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });

    const player = room.players.get(String(playerId || ""));
    if (!player) return callback({ error: "Spieler wurde nicht gefunden." });

    const normalizedName = normalizeName(player.name);
    room.removedNames.add(normalizedName);
    // Erst aus der Lobby entfernen, damit ein anschließendes Socket-disconnect
    // den Spieler nicht versehentlich wieder als Offline-Spieler einträgt.
    room.players.delete(String(playerId));

    const playerSocket = player.socketId ? io.sockets.sockets.get(player.socketId) : null;
    if (playerSocket) {
      playerSocket.emit("player:removed", { message: "Du wurdest vom Master aus der Lobby entfernt." });
      playerSocket.data.roomCode = null;
      playerSocket.data.playerId = null;
      playerSocket.leave(roomCode);
      playerSocket.disconnect(true);
    }

    const updatedRoom = roomView(room);
    callback({ ok: true, room: updatedRoom });
    io.to(roomCode).emit("room:update", updatedRoom);
  });

  socket.on("disconnect", () => {
    const room = rooms.get(socket.data.roomCode);
    const player = room?.players.get(socket.data.playerId);
    if (player && player.socketId === socket.id) {
      player.connected = false;
      player.socketId = null;
      io.to(room.code).emit("room:update", roomView(room));
    }
  });
});


// Leichte Betriebsdiagnose: protokolliert RAM-Spitzen und verhindert, dass
// vollständig verwaiste Lobbys unbegrenzt im Prozessspeicher bleiben.
let memoryHighWaterMb = 0;
setInterval(() => {
  const memory = process.memoryUsage();
  const rssMb = Math.round(memory.rss / 1024 / 1024);
  memoryHighWaterMb = Math.max(memoryHighWaterMb, rssMb);
  let questionFileMb = 0;
  try { questionFileMb = Math.round(fs.statSync(questionStorePath).size / 1024 / 1024); } catch (_) {}
  console.log(`[NQA-RAM] RSS=${rssMb}MB Heap=${Math.round(memory.heapUsed / 1024 / 1024)}MB/${Math.round(memory.heapTotal / 1024 / 1024)}MB Extern=${Math.round(memory.external / 1024 / 1024)}MB Spitze=${memoryHighWaterMb}MB Räume=${rooms.size} Drive-Warteschlange=${questionStoreSavePending} Fragenbibliothek=${questionFileMb}MB`);
}, 60 * 1000).unref();

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const roomSockets = io.sockets.adapter.rooms.get(code);
    const hasConnectedSockets = Boolean(roomSockets && roomSockets.size);
    const lastActivity = Number(room.lastActivityAt || room.createdAt || now);
    if (!hasConnectedSockets && now - lastActivity > ROOM_IDLE_TTL_MS) {
      clearPreparedTimers(room);
      stopQuestionTimer(room);
      if (room.announcementTimer) clearTimeout(room.announcementTimer);
      if (room.autoAdvanceTimer) clearTimeout(room.autoAdvanceTimer);
      rooms.delete(code);
      console.log(`[NQA-ROOM] Verwaiste Lobby ${code} nach 12 Stunden entfernt.`);
    }
  }
}, 10 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`Nordic Quiz Arena läuft auf Port ${PORT}`);
});
