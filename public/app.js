const $ = id => document.getElementById(id);
const socket = io();

let code = "";
let role = "";
let currentPlayerName = "";
let masterPlayerId = null;
let latestRoom = null;
let questionTimerInterval = null;
let serverClockOffsetMs = 0;
let revealInterval = null;
let revealMapInstance = null;
let revealMapTargetLayer = null;
let revealMapPlayerLayers = [];
let revealMapLastIndex = -1;

function syncServerClock(serverTime) {
  const value = Number(serverTime);
  if (Number.isFinite(value) && value > 0) serverClockOffsetMs = value - Date.now();
}
function serverNow() { return Date.now() + serverClockOffsetMs; }
function displayPlayerName(player) { return `${player.name || "Unbekannt"}${player.isMasterPlayer ? " 👑 QL" : ""}`; }
function sortPlayersByPoints(players) {
  return [...(players || [])].sort((a, b) => Number(b.points ?? 0) - Number(a.points ?? 0) || String(a.name || "").localeCompare(String(b.name || ""), "de"));
}

function show(id) {
  ["home", "master", "join"].forEach(name => $(name).classList.toggle("hidden", name !== id));
}
function setMessage(id, text) { $(id).textContent = text || ""; }
function normalizeCode(value) { return String(value || "").trim().toUpperCase(); }

function renderPlayers(players, list, isMaster = false) {
  list.innerHTML = "";
  players.forEach((player, index) => {
    const li = document.createElement("li");
    li.className = "player-row";
    const status = document.createElement("i");
    status.className = `status-dot ${player.connected ? "online" : "offline"}`;
    const avatar = document.createElement("span");
    avatar.className = "player-avatar";
    avatar.textContent = "♟";
    const name = document.createElement("span");
    name.className = "player-name";
    name.textContent = displayPlayerName(player);
    const state = document.createElement("span");
    state.className = `player-state ${player.connected ? "online-text" : "offline-text"}`;
    state.textContent = player.connected ? "Online" : "Offline";
    li.append(status, avatar, name, state);
    if (isMaster && !player.isMasterPlayer) {
      const remove = document.createElement("button");
      remove.className = "remove";
      remove.type = "button";
      remove.textContent = "Entfernen";
      remove.addEventListener("click", () => {
        if (!confirm(`${player.name} wirklich aus der Lobby entfernen?`)) return;
        socket.emit("host:remove-player", { code, playerId: player.id }, result => {
          if (result?.error) alert(result.error);
        });
      });
      li.append(remove);
    }
    list.append(li);
  });
}


function renderRanking(players) {
  const body = $("rankingBody");
  body.innerHTML = "";
  const ranked = sortPlayersByPoints((players || []).filter(player => !player.outOfCompetition));
  if (!ranked.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.className = "ranking-empty";
    cell.textContent = "Noch keine Spieler im Raum";
    row.append(cell);
    body.append(row);
    return;
  }
  let previousPoints = null;
  let rank = 0;
  ranked.forEach((player, index) => {
    const pointsValue = Number(player.points ?? 0);
    if (previousPoints === null || pointsValue !== previousPoints) rank = index + 1;
    previousPoints = pointsValue;
    const row = document.createElement("tr");
    row.classList.toggle("own-player-row", ownResultName(player.name));
    const place = document.createElement("td");
    place.className = "ranking-place";
    place.textContent = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : String(rank);
    const name = document.createElement("td");
    name.className = "ranking-name";
    name.textContent = displayPlayerName(player);
    const points = document.createElement("td");
    points.className = "ranking-points";
    points.textContent = String(pointsValue);
    row.append(place, name, points);
    body.append(row);
  });
}

function renderMasterRanking(players) {
  const body = $("masterRankingBody");
  if (!body) return;
  body.innerHTML = "";
  const ranked = sortPlayersByPoints((players || []).filter(player => !player.outOfCompetition));
  if (!ranked.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.textContent = "Noch keine Spieler im Raum";
    row.append(cell);
    body.append(row);
    return;
  }
  let previousPoints = null;
  let rank = 0;
  ranked.forEach((player, index) => {
    const pointsValue = Number(player.points ?? 0);
    if (previousPoints === null || pointsValue !== previousPoints) rank = index + 1;
    previousPoints = pointsValue;
    const row = document.createElement("tr");
    row.classList.toggle("own-player-row", ownResultName(player.name));
    const place = document.createElement("td");
    place.className = "master-rank-place";
    place.textContent = rank === 1 ? "🥇 1" : rank === 2 ? "🥈 2" : rank === 3 ? "🥉 3" : String(rank);
    const name = document.createElement("td");
    name.className = "master-rank-name";
    name.textContent = displayPlayerName(player);
    const points = document.createElement("td");
    points.className = "master-rank-points";
    points.textContent = String(pointsValue);
    row.append(place, name, points);
    body.append(row);
  });
}

function updatePlayerLobby(room) {
  latestRoom = room;
  const count = `${room.players.length} / ${room.maxPlayers}`;
  $("playerCount").textContent = count;
  $("playerRoomCode").textContent = room.code;
  renderPlayers(room.players, $("playerList"));
  $("emptyPlayers").classList.toggle("hidden", room.players.length > 0);
  renderRanking(room.players);
  $("connectionText").textContent = "Verbunden – Warte auf den Spielleiter";
}

$("showMaster").onclick = () => show("master");
$("showJoin").onclick = () => show("join");
document.querySelectorAll(".back").forEach(button => button.onclick = () => show("home"));

$("max").oninput = event => { $("maxVal").textContent = event.target.value; };

$("login").onclick = async () => {
  setMessage("loginMsg", "");
  try {
    const response = await fetch("/api/master/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: $("password").value })
    });
    const data = await response.json();
    if (response.ok && data.ok) { location.reload(); return; }
    setMessage("loginMsg", data.error || "Anmeldung fehlgeschlagen.");
  } catch { setMessage("loginMsg", "Server momentan nicht erreichbar."); }
};

async function masterLogout() {
  await fetch("/api/master/logout", { method: "POST" });
  location.reload();
}
$("logout").onclick = masterLogout;
$("logoutBeforeRoom").onclick = masterLogout;

$("create").onclick = async () => {
  const response = await fetch("/api/rooms", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ maxPlayers: $("max").value })
  });
  const data = await response.json();
  if (!response.ok) return alert(data.error || "Lobby konnte nicht erstellt werden.");
  code = data.room.code;
  role = "host";
  $("code").textContent = code;
  $("invite").href = data.inviteUrl;
  $("invite").textContent = data.inviteUrl;
  $("lobby").classList.remove("hidden");
  $("masterDashboard").classList.remove("hidden");
  $("logoutBeforeRoom").classList.add("hidden");
  $("navNotice").classList.add("hidden");
  $("dashCode").textContent = code;
  $("dashInvite").href = data.inviteUrl;
  $("dashInvite").textContent = data.inviteUrl;
  $("dashMaxVal").textContent = data.room.maxPlayers;
  $("masterBox").querySelector(".settings-card").classList.add("hidden");
  socket.emit("host:join", { code }, result => {
    if (result?.error) { alert(result.error); return; }
    updateMasterDashboard(result.room);
    loadReleaseQuestionChoices();
    loadPreparedQuizChoices();
  });
};


async function loadReleaseQuestionChoices() {
  const select = $("questionToRelease");
  if (!select) return;
  select.innerHTML = '<option value="">Fragen werden geladen …</option>';
  try {
    const response = await fetch("/api/master/questions");
    const store = await response.json();
    if (!response.ok) throw new Error(store.error || "Fragen konnten nicht geladen werden.");
    select.innerHTML = '<option value="">Bitte Frage auswählen …</option>';
    (store.questions || []).forEach(q => {
      const option = document.createElement("option");
      option.value = q.id;
      option.textContent = `${q.category || "Allgemein"} · ${q.text}`;
      select.append(option);
    });
    $("releaseNextQuestion").disabled = !(store.questions || []).length || latestRoom?.quiz?.status !== "running";
    $("releaseQuestionInfo").textContent = `${(store.questions || []).length} gespeicherte Fragen verfügbar.`;
  } catch (error) {
    select.innerHTML = '<option value="">Fragen konnten nicht geladen werden</option>';
    $("releaseQuestionInfo").textContent = error.message;
  }
}
async function loadPreparedQuizChoices(){
  const select=$("preparedQuizSelect"); if(!select)return;
  try{const r=await fetch("/api/master/quiz-plans");const data=await r.json();if(!r.ok)throw new Error(data.error||"Quizabende konnten nicht geladen werden.");select.innerHTML='<option value="">Quizabend auswählen …</option>'; (data.quizPlans||[]).forEach(p=>{const o=document.createElement("option");o.value=p.id;o.textContent=p.name;select.append(o);});}
  catch(e){$("preparedQuizInfo").textContent=e.message;}
}
$("loadPreparedQuiz")?.addEventListener("click",()=>{
  const planId=$("preparedQuizSelect").value;if(!planId){$("preparedQuizInfo").textContent="Bitte zuerst einen Quizabend auswählen.";return;}
  socket.emit("host:load-quiz-plan",{code,planId},result=>{
    if(result?.error){$("preparedQuizInfo").textContent=result.error;return;}
    if(result?.room)updateMasterDashboard(result.room);
    $("preparedQuizInfo").textContent=`„${result.planName}“ übernommen: ${result.roundCount} Runden und ${result.questionCount} Fragen. Beim Quizstart beginnt die erste Runde automatisch. Nach jeder Auswertung gibt der Master die nächste Frage frei.`;
    $("questionToRelease").disabled=true;$("releaseNextQuestion").disabled=true;
  });
});
function showRoundAnnouncement(data){
  const overlay=$("roundAnnouncement");if(!overlay)return;
  $("roundAnnouncementKicker").textContent=`RUNDE ${data.roundNumber} / ${data.totalRounds}`;
  $("roundAnnouncementTitle").textContent=String(data.title||data.roundName||"").toLocaleUpperCase("de-DE");
  overlay.classList.remove("hidden");
  syncServerClock(data.serverTime);
  const end=Number(data.endsAt)||serverNow()+5000;
  // Use the synchronized server clock just like the question countdown.
  // This prevents devices with slightly different local clocks from ending
  // the round announcement at different moments.
  const tick=()=>{const left=Math.max(0,Math.ceil((end-serverNow())/1000));$("roundAnnouncementCountdown").textContent=String(left);if(left>0)setTimeout(tick,100);else overlay.classList.add("hidden");};tick();
}

let selectedPlayerAnswer = "";
let selectedPlayerQuestionId = "";
let playerAnswerMap = null;
let playerAnswerMarker = null;
let playerMapAnswered = false;

let germanyBoundariesPromise = null;
let germanyOutlinePromise = null;
const GERMANY_STATES_GEOJSON_URL = "https://raw.githubusercontent.com/isellsoap/deutschlandGeoJSON/main/2_bundeslaender/2_hoch.geo.json";
const GERMANY_OUTLINE_GEOJSON_URL = "https://raw.githubusercontent.com/johan/world.geo.json/master/countries/DEU.geo.json";

function loadGermanyBoundaries() {
  if (!germanyBoundariesPromise) {
    germanyBoundariesPromise = fetch(GERMANY_STATES_GEOJSON_URL)
      .then(response => {
        if (!response.ok) throw new Error("Grenzdaten konnten nicht geladen werden.");
        return response.json();
      })
      .then(data => {
        if (!data || !Array.isArray(data.features)) throw new Error("Grenzdaten sind ungültig.");
        return data;
      });
  }
  return germanyBoundariesPromise;
}

function loadGermanyOutline() {
  if (!germanyOutlinePromise) {
    germanyOutlinePromise = fetch(GERMANY_OUTLINE_GEOJSON_URL)
      .then(response => {
        if (!response.ok) throw new Error("Die äußere Deutschlandgrenze konnte nicht geladen werden.");
        return response.json();
      })
      .then(data => {
        if (!data || !Array.isArray(data.features) || !data.features.some(feature => feature.geometry)) {
          throw new Error("Die äußere Deutschlandgrenze ist ungültig.");
        }
        return data;
      });
  }
  return germanyOutlinePromise;
}
function addGermanyBoundaryLayers(map) {
  // Die Bundesländer-Geometrie wird nur für den unveränderten Kartenausschnitt verwendet.
  // Die rote Außenlinie kommt aus einer separaten Länder-Geometrie. Dadurch können
  // nicht mehr versehentlich einzelne, nicht exakt übereinstimmende Landesgrenzen rot erscheinen.
  Promise.all([loadGermanyBoundaries(), loadGermanyOutline()]).then(([statesData, outlineData]) => {
    if (!map || !map.getContainer()?.isConnected) return;

    const germanyBounds = L.geoJSON(statesData).getBounds();
    if (germanyBounds.isValid()) {
      map.fitBounds(germanyBounds, { padding:[8,8], maxZoom:7, animate:false });
      const fixedZoom = map.getZoom();
      map.setMinZoom(fixedZoom);
      map.setMaxZoom(fixedZoom);
    }

    // Bundesländer dezent einzeichnen, damit die Deutschlandkarte auch ohne
    // Ortsbeschriftungen gut lesbar bleibt. Die richtige Stadt wird hier nie markiert.
    L.geoJSON(statesData, {
      style: {
        color: "#f4f1e8",
        weight: 1.15,
        opacity: 0.9,
        fillColor: "#d8d2c2",
        fillOpacity: 0.035,
        interactive: false
      },
      interactive: false
    }).addTo(map);

    L.geoJSON(outlineData, {
      style: {
        color: "#b51f32",
        weight: 2.8,
        opacity: 1,
        fill: false,
        interactive: false,
        lineCap: "round",
        lineJoin: "round"
      },
      interactive: false
    }).addTo(map);
  }).catch(error => {
    console.warn("Deutschland-Außenlinie:", error.message);
  });
}

let pictureRevealFrame = null;
let pictureRevealImage = null;
let pictureRevealCanvas = null;
let pictureRevealQuestionId = null;
function stopPictureReveal() {
  if (pictureRevealFrame) cancelAnimationFrame(pictureRevealFrame);
  pictureRevealFrame = null; pictureRevealImage = null; pictureRevealCanvas = null; pictureRevealQuestionId = null;
}
function startPictureReveal(q) {
  stopPictureReveal();
  const canvas = $("playerQuestionPicture");
  if (!canvas || !q?.imageData) return;
  const image = new Image();
  pictureRevealCanvas = canvas; pictureRevealImage = image; pictureRevealQuestionId = q.id;
  image.onload = () => {
    if (pictureRevealQuestionId !== q.id) return;
    const maxWidth = 1600, scale = Math.min(1, maxWidth / image.naturalWidth);
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    const sharp = document.createElement("canvas"); sharp.width = width; sharp.height = height;
    const sharpCtx = sharp.getContext("2d"); sharpCtx.drawImage(image, 0, 0, width, height);
    const mask = document.createElement("canvas"); mask.width = width; mask.height = height;
    const mctx = mask.getContext("2d");
    const layer = document.createElement("canvas"); layer.width = width; layer.height = height;
    const lctx = layer.getContext("2d");

    // Organische, überlappende Bildflecken statt eines sichtbaren Kachelrasters.
    // Der Seed basiert auf der Frage-ID, damit alle Spieler dieselbe Aufdeckfolge sehen.
    let seed = [...String(q.id)].reduce((a,c)=>((a*31)+c.charCodeAt(0))>>>0, 2166136261);
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const minSide = Math.min(width, height);
    const patches = [];
    for (let i=0; i<720; i++) {
      const cx = rand()*width, cy = rand()*height;
      const rx = minSide*(.022 + rand()*.021);
      const ry = rx*(.72 + rand()*.62);
      const rotation = rand()*Math.PI*2;
      const wobble = Array.from({length:11},()=>.78+rand()*.42);
      patches.push({cx,cy,rx,ry,rotation,wobble,order:rand()});
    }
    patches.sort((a,b)=>a.order-b.order);
    const paintPatch = patch => {
      const points = patch.wobble.map((factor,i)=>{
        const angle=(i/patch.wobble.length)*Math.PI*2;
        const x=Math.cos(angle)*patch.rx*factor, y=Math.sin(angle)*patch.ry*factor;
        return {x:patch.cx+x*Math.cos(patch.rotation)-y*Math.sin(patch.rotation), y:patch.cy+x*Math.sin(patch.rotation)+y*Math.cos(patch.rotation)};
      });
      mctx.beginPath();
      for(let i=0;i<points.length;i++){
        const a=points[i], b=points[(i+1)%points.length];
        const midX=(a.x+b.x)/2, midY=(a.y+b.y)/2;
        if(i===0)mctx.moveTo(midX,midY);
        mctx.quadraticCurveTo(a.x,a.y,midX,midY);
      }
      mctx.closePath(); mctx.fill();
    };
    const revealForRemaining = remaining => {
      if (remaining <= 0) return 1;
      if (remaining <= 1) return .985;
      if (remaining <= 2) return .86;
      if (remaining <= 3) return .76;
      if (remaining <= 10) return .42 + ((10-remaining)/7)*.34;
      if (remaining <= 20) return .12 + ((20-remaining)/9)*.30;
      return .02 + ((30-Math.min(30,remaining))/9)*.10;
    };
    const draw = () => {
      if (pictureRevealQuestionId !== q.id || !pictureRevealCanvas) return;
      const remaining = q.status === "active" && q.endsAt ? Math.max(0, (q.endsAt-serverNow())/1000) : 0;
      const progress = q.status === "active" ? revealForRemaining(remaining) : 1;
      ctx.clearRect(0,0,width,height);
      // Bei Ablauf wird das Original direkt und ohne Filter gezeichnet.
      if (progress >= 1 || remaining <= 0 || q.status !== "active") {
        ctx.filter = "none";
        ctx.drawImage(image,0,0,width,height);
        pictureRevealFrame = null;
        return;
      }
      ctx.save(); ctx.filter = "blur(24px)"; ctx.drawImage(image,0,0,width,height); ctx.restore();
      mctx.clearRect(0,0,width,height);
      mctx.fillStyle="#fff";
      const visibleCount = Math.min(patches.length, Math.floor(progress*patches.length));
      for (let i=0; i<visibleCount; i++) paintPatch(patches[i]);
      lctx.clearRect(0,0,width,height);
      lctx.drawImage(sharp,0,0);
      lctx.globalCompositeOperation="destination-in";
      lctx.drawImage(mask,0,0);
      lctx.globalCompositeOperation="source-over";
      ctx.drawImage(layer,0,0);
      if (q.status === "active" && progress < 1) pictureRevealFrame = requestAnimationFrame(draw); else pictureRevealFrame = null;
    };
    draw();
  };
  image.src = q.imageData;
}

function renderCurrentQuestion(q) {
  if (questionTimerInterval) clearInterval(questionTimerInterval);
  stopPictureReveal();
  const panel = $("playerQuestionPanel");
  if (!q) { panel?.classList.add("hidden"); return; }
  panel?.classList.remove("hidden");
  if (selectedPlayerQuestionId !== q.id) {
    selectedPlayerAnswer = "";
    selectedPlayerQuestionId = q.id;
  }
  playerMapAnswered = false;
  $("playerQuestionCategory").textContent = `${q.category || "Allgemein"} · ${({multiple_choice:"Multiple Choice",picture:"Bilderrätsel",map:"Städte auf Karte markieren",estimate:"Schätzfrage",true_false:"Richtig oder falsch"})[q.type] || "Quizfrage"}`;
  $("playerQuestionText").textContent = q.text;
  $("playerPracticeNotice")?.classList.toggle("hidden", !q.isPractice);
  const options = $("playerQuestionOptions");
  options.innerHTML = "";
  const controls = $("playerAnswerControls");
  const input = $("playerAnswerInput");
  const submit = $("submitPlayerAnswer");
  const mapWrap = $("playerMapAnswerWrap");
  input.value = "";
  input.disabled = false;
  const alreadyAnswered = Boolean(latestRoom?.players?.find(player => player.name === currentPlayerName)?.answered);
  const canAnswer = q.status === "active" && !alreadyAnswered;
  mapWrap.classList.toggle("hidden", q.type !== "map");
  const pictureWrap = $("playerPictureWrap");
  pictureWrap.classList.toggle("hidden", q.type !== "picture" || !q.imageData);
  if (q.type === "picture" && q.imageData) {
    startPictureReveal(q);
  }
  controls.classList.toggle("hidden", !canAnswer || q.type === "map");
  input.classList.add("hidden");

  const sendAnswer = (answer, successText = "Deine Antwort wurde abgegeben. Warte auf die Auswertung.") => {
    submit.disabled = true;
    socket.emit("player:submit-answer", { code, answer }, result => {
      if (result?.error) {
        submit.disabled = false;
        $("playerQuestionState").textContent = result.error;
        return;
      }
      $("playerQuestionState").textContent = successText;
      $("playerMapAnswerStatus").textContent = q.type === "map" ? "Standort wurde registriert." : $("playerMapAnswerStatus").textContent;
      options.querySelectorAll("button").forEach(button => button.disabled = true);
      input.disabled = true;
      // Karte bleibt grundsätzlich unbeweglich und nicht zoombar.
    });
  };

  if (q.type === "map") {
    controls.classList.add("hidden");
    mapWrap.classList.remove("hidden");
    $("playerMapAnswerStatus").textContent = alreadyAnswered ? "Dein Standort wurde registriert." : (q.status === "active" ? "Noch kein Standort ausgewählt." : "Antwortphase beendet – die Auswertung läuft.");
    {
      // Einheitliche, feste Deutschlandansicht für jede Kartenfrage – auch nach Abgabe.
      const region = [51.1,10.4,6];
      setTimeout(() => {
        if (!window.L || !$("playerAnswerMap")) return;
        if (!playerAnswerMap) {
          playerAnswerMap = L.map("playerAnswerMap", {
            zoomControl:false,
            scrollWheelZoom:false,
            doubleClickZoom:false,
            touchZoom:false,
            boxZoom:false,
            keyboard:false,
            dragging:false,
            tap:true
          }).setView([region[0],region[1]],region[2]);
          // Neutrale Relief-Grundkarte ohne Städte-, Orts- oder Straßennamen.
          // Bundesländergrenzen und Deutschlandumriss werden separat als GeoJSON ergänzt.
          L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}", {
            minZoom:1,
            maxZoom:8,
            attribution:'Tiles &copy; Esri'
          }).addTo(playerAnswerMap);
          addGermanyBoundaryLayers(playerAnswerMap);
        } else {
          // Ansicht bleibt bei jeder Frage unverändert auf Deutschland zentriert.
          if (playerAnswerMarker) { playerAnswerMap.removeLayer(playerAnswerMarker); playerAnswerMarker=null; }
        }
        playerAnswerMap.off("click");
        if (canAnswer && q.status === "active") {
          playerAnswerMap.on("click", event => {
            if (playerMapAnswered) return;
            if (playerAnswerMarker) playerAnswerMap.removeLayer(playerAnswerMarker);
            playerAnswerMarker = L.marker(event.latlng, {
              icon: L.divIcon({className:"player-guess-marker",html:"<span>DEIN<br>TIPP</span>",iconSize:[58,42],iconAnchor:[29,21]})
            }).addTo(playerAnswerMap);
            $("playerMapAnswerStatus").textContent = "Standort ausgewählt – Antwort wird registriert …";
            playerMapAnswered = true;
            sendAnswer({lat:event.latlng.lat,lng:event.latlng.lng});
          });
        }
        // Die richtige Position wird niemals in der Spieler-Auswahlkarte angezeigt.
        // Sie erscheint ausschließlich in der separaten Auswertung (goldenes Z).
        if (q.status !== "active" || alreadyAnswered) {
          playerAnswerMap.dragging.disable();
        }
        playerAnswerMap.invalidateSize();
      }, 120);
    }
  } else {
    mapWrap.classList.add("hidden");
    const isTextEntry = q.type === "estimate";
    if (isTextEntry) {
      input.classList.remove("hidden");
      input.type = q.type === "estimate" ? "number" : "text";
      input.step = q.type === "estimate" ? "any" : "1";
      input.placeholder = q.type === "estimate" ? "Zahl eingeben …" : "Deine Antwort …";
      submit.disabled = !canAnswer;
    } else {
      const choices = q.type === "true_false" && !(q.options || []).length ? ["Richtig", "Falsch"] : (q.options || []);
      choices.forEach((value, index) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "player-question-option answer-choice";
        item.textContent = `${String.fromCharCode(65 + index)} · ${value}`;
        item.disabled = !canAnswer;
        if (selectedPlayerAnswer && selectedPlayerAnswer === value) item.classList.add("selected");
        if (q.status !== "active" && q.correctAnswer != null) {
          if (String(value) === String(q.correctAnswer)) item.classList.add("answer-correct");
          if (selectedPlayerAnswer && selectedPlayerAnswer === value && String(value) !== String(q.correctAnswer)) item.classList.add("answer-incorrect");
        }
        item.onclick = () => {
          if (alreadyAnswered) return;
          selectedPlayerAnswer = value;
          options.querySelectorAll(".answer-choice").forEach(button => {
            button.classList.toggle("selected", button === item);
            button.classList.remove("answer-correct", "answer-incorrect");
          });
          options.querySelectorAll("button").forEach(button => button.disabled = true);
          sendAnswer(value);
        };
        options.append(item);
      });
      submit.classList.add("hidden");
    }
    submit.onclick = () => {
      const answer = input.classList.contains("hidden") ? selectedPlayerAnswer : input.value.trim();
      if (!answer) { $("playerQuestionState").textContent = "Bitte gib zuerst deine Antwort ein."; return; }
      sendAnswer(answer);
    };
  }
  if (alreadyAnswered) {
    controls.classList.add("hidden");
    mapWrap.classList.add("hidden");
    options.querySelectorAll("button").forEach(button => button.disabled = true);
    input.disabled = true;
    $("playerQuestionState").textContent = "Deine Antwort wurde abgegeben. Warte auf die Auswertung.";
  }
  if (q.status !== "active") {
    controls.classList.add("hidden");
    if (q.type !== "map") mapWrap.classList.add("hidden");
    input.disabled = true;
  }
  const updateTimer = () => {
    const remaining = q.status === "active" && q.endsAt ? Math.max(0, Math.ceil((q.endsAt - serverNow()) / 1000)) : q.status === "time_up" ? 0 : q.remainingMs != null ? Math.ceil(q.remainingMs / 1000) : 0;
    $("questionTimer").textContent = String(remaining);

    if (q.status !== "active" && q.type === "picture" && q.correctAnswer) $("playerQuestionState").textContent = `Richtige Antwort: ${q.correctAnswer}`;
    if (q.status === "time_up") $("playerQuestionState").textContent = "Die Antwortzeit ist abgelaufen.";
    else if (q.status !== "active") $("playerQuestionState").textContent = "Frage pausiert oder beendet.";
    else if (!alreadyAnswered && $("playerQuestionState").textContent !== "Deine Antwort wurde abgegeben. Warte auf die Auswertung.") $("playerQuestionState").textContent = "Frage läuft – Antwortzeit";
  };
  updateTimer();
  if (q.status === "active") questionTimerInterval = setInterval(updateTimer, 250);
}

function renderQuizControls(quiz) {
  const status = quiz?.status || "lobby";
  const labels = {
    lobby: "Lobby – Quiz noch nicht gestartet",
    running: "Quiz läuft",
    paused: "Quiz pausiert",
    ended: "Quiz beendet"
  };
  const dot = $("quizStatusDot");
  const label = $("quizStatusText");
  if (label) label.textContent = labels[status] || labels.lobby;
  if (dot) dot.className = `quiz-status-dot ${status}`;
  if ($("startQuiz")) { $("startQuiz").disabled = status !== "lobby" && status !== "ended"; $("startQuiz").textContent = status === "ended" ? "↻ Quiz erneut starten" : "▶ Quiz starten"; }
  if ($("pauseQuiz")) $("pauseQuiz").disabled = status !== "running";
  if ($("resumeQuiz")) $("resumeQuiz").disabled = status !== "paused";
  if ($("endQuiz")) $("endQuiz").disabled = status !== "running" && status !== "paused";
  if ($("releaseNextQuestion")) {
    const prepared = Boolean(latestRoom?.preparedQuiz);
    const waiting = Boolean(latestRoom?.preparedQuiz?.waitingForMaster);
    const completed = Boolean(latestRoom?.preparedQuiz?.completed);
    $("releaseNextQuestion").textContent = prepared ? (completed ? "Quizabend abgeschlossen" : "➤ Nächste Frage starten") : "➤ Nächste Frage starten";
    $("releaseNextQuestion").disabled = status !== "running" || (prepared ? (!waiting || completed) : (!$("questionToRelease")?.value || latestRoom?.currentQuestion?.status === "active"));
  }
  if (role === "player" && $("playerQuizStatus")) {
    $("playerQuizStatus").textContent = `Quizstatus: ${labels[status] || labels.lobby}`;
    $("playerStatus").textContent = status === "running"
      ? "Das Quiz läuft. Der Master steuert den weiteren Ablauf."
      : status === "paused"
        ? "Das Quiz wurde vom Master pausiert. Bitte warten …"
        : status === "ended"
          ? "Das Quiz wurde beendet."
          : "Der Spielleiter bereitet das Quiz vor. Bitte warten …";
  }
}
function sendQuizControl(action) {
  if (role !== "host" || !code) return;
  $("quizControlMessage").textContent = "Steuerung wird übertragen …";
  socket.emit("host:quiz-control", { code, action }, result => {
    if (result?.error) {
      $("quizControlMessage").textContent = result.error;
      return;
    }
    if (result?.room) {
      latestRoom = result.room;
      renderQuizControls(result.room.quiz);
    }
    if (action === "end" && result?.finalResults) renderFinalResults(result.finalResults);
    $("quizControlMessage").textContent = action === "end"
      ? "Quiz beendet – Abschlussrangliste wurde geöffnet."
      : "Status wurde an alle Spieler übertragen.";
  });
}

function updateMasterDashboard(room) {
  if (!room) return;
  latestRoom = room;
  renderQuizControls(room.quiz);
  renderCurrentQuestion(room.currentQuestion);
  $("dashCode").textContent = room.code;
  $("dashCount").textContent = `${room.players.length} / ${room.maxPlayers}`;
  $("dashMaxVal").textContent = room.maxPlayers;
  $("masterPlays").checked = room.settings?.masterPlays !== false;
  $("quizLeaderOutOfCompetition").checked = Boolean(room.settings?.quizLeaderOutOfCompetition);
  $("quizLeaderOutOfCompetition").disabled = room.quiz?.status === "running" || room.quiz?.status === "paused";
  $("timeVal").textContent = room.settings?.answerTime ?? 20;
  $("pointsVal").textContent = room.settings?.pointsPerQuestion ?? 100;
  $("revealTimeVal").textContent = room.settings?.resultRevealSeconds ?? 8;
  renderPlayers(room.players, $("dashboardPlayers"), true);
  renderMasterRanking(room.players);
  const masterPlayer = room.players.find(player => player.isMasterPlayer);
  masterPlayerId = masterPlayer?.id || null;
  if (masterPlayer) {
    currentPlayerName = masterPlayer.name;
    $("masterPlayerName").value = masterPlayer.name;
    $("masterPlayerMessage").textContent = masterPlayer.outOfCompetition
      ? `Du spielst als ${masterPlayer.name} außer Konkurrenz · ${Number(masterPlayer.points)||0} persönliche Punkte. Diese zählen nicht zur offiziellen Rangliste.`
      : `Du spielst als ${masterPlayer.name} mit und belegst einen Spielerplatz.`;
    $("masterPlayerQuestionSlot").appendChild($("playerQuestionPanel"));
    $("playerQuestionPanel").classList.remove("hidden");
    renderCurrentQuestion(room.currentQuestion);
  } else {
    $("masterPlayerMessage").textContent = room.settings?.masterPlays === false ? "Master-Teilnahme ist ausgeschaltet." : "Trage deinen Namen ein und klicke auf „Als Spieler teilnehmen“.";
    $("playerQuestionPanel").classList.add("hidden");
  }
  $("masterEmpty").classList.toggle("hidden", room.players.length > 0);
}
function saveMasterSettings() {
  if (role !== "host" || !code) return;
  socket.emit("host:update-settings", { code, settings: {
    masterPlays: $("masterPlays").checked,
    quizLeaderOutOfCompetition: $("quizLeaderOutOfCompetition").checked,
    answerTime: Number($("timeVal").textContent),
    pointsPerQuestion: Number($("pointsVal").textContent),
    resultRevealSeconds: Number($("revealTimeVal").textContent)
  }}, result => {
    if (result?.error) alert(result.error);
    else if (result?.room) updateMasterDashboard(result.room);
  });
}
$("revealMinus").onclick = () => { $("revealTimeVal").textContent = Math.max(3, Number($("revealTimeVal").textContent || 8) - 1); saveMasterSettings(); };
$("revealPlus").onclick = () => { $("revealTimeVal").textContent = Math.min(15, Number($("revealTimeVal").textContent || 8) + 1); saveMasterSettings(); };
$("masterPlays").onchange = saveMasterSettings;
$("quizLeaderOutOfCompetition").onchange = saveMasterSettings;
$("masterJoinAsPlayer").onclick = () => {
  const name = $("masterPlayerName").value.trim();
  socket.emit("host:join-as-player", { code, name }, result => {
    if (result?.error) { $("masterPlayerMessage").textContent = result.error; return; }
    masterPlayerId = result.playerId;
    currentPlayerName = name;
    updateMasterDashboard(result.room);
    $("masterPlayerMessage").textContent = `Du nimmst als ${name} teil.`;
  });
};
$("startQuiz").onclick = () => sendQuizControl("start");
$("pauseQuiz").onclick = () => sendQuizControl("pause");
$("resumeQuiz").onclick = () => sendQuizControl("resume");
$("endQuiz").onclick = () => {
  if (confirm("Möchtest du das Quiz wirklich beenden?")) sendQuizControl("end");
};
$("questionToRelease").onchange = () => renderQuizControls(latestRoom?.quiz);
$("releaseNextQuestion").onclick = () => {
  $("releaseNextQuestion").disabled = true;
  if (latestRoom?.preparedQuiz) {
    socket.emit("host:advance-prepared-quiz", { code }, result => {
      if (result?.error) { $("releaseQuestionInfo").textContent = result.error; renderQuizControls(latestRoom?.quiz); return; }
      if (result?.room) updateMasterDashboard(result.room);
      $("releaseQuestionInfo").textContent = "Nächster Schritt wurde für alle freigegeben.";
    });
    return;
  }
  const questionId = $("questionToRelease").value;
  if (!questionId) { renderQuizControls(latestRoom?.quiz); return; }
  socket.emit("host:release-question", { code, questionId }, result => {
    if (result?.error) { $("releaseQuestionInfo").textContent = result.error; renderQuizControls(latestRoom?.quiz); return; }
    if (result?.room) updateMasterDashboard(result.room);
    $("releaseQuestionInfo").textContent = "Frage wurde für alle Spieler freigegeben.";
  });
};
$("dashCopy").onclick = async () => {
  try { await navigator.clipboard.writeText(code); $("dashCopy").textContent = "✓"; }
  catch { alert("Quizraum-Code: " + code); }
};
function adjustValue(id, delta, min, max) {
  const el = $(id);
  el.textContent = Math.max(min, Math.min(max, Number(el.textContent) + delta));
  saveMasterSettings();
}
$("maxMinus").onclick = () => {
  if (latestRoom && latestRoom.players.length > Number($("dashMaxVal").textContent) - 1) return alert("Die Spielerzahl kann nicht kleiner als die bereits beigetretene Spielerzahl sein.");
  adjustValue("dashMaxVal", -1, 1, 20);
  // Capacity changes are sent with the same settings event.
  socket.emit("host:update-capacity", { code, maxPlayers: Number($("dashMaxVal").textContent) }, result => { if (result?.error) alert(result.error); });
};
$("maxPlus").onclick = () => {
  adjustValue("dashMaxVal", 1, 1, 20);
  socket.emit("host:update-capacity", { code, maxPlayers: Number($("dashMaxVal").textContent) }, result => { if (result?.error) alert(result.error); });
};
$("timeMinus").onclick = () => adjustValue("timeVal", -1, 1, 20);
$("timePlus").onclick = () => adjustValue("timeVal", 1, 1, 20);
$("pointsMinus").onclick = () => adjustValue("pointsVal", -10, 10, 1000);
$("pointsPlus").onclick = () => adjustValue("pointsVal", 10, 10, 1000);
$("resetMasterRoom").onclick = () => {
  if (!confirm("Möchtest du den Quizraum wirklich zurücksetzen und alle Spieler entfernen?")) return;
  socket.emit("host:reset-room", { code }, result => {
    if (result?.error) alert(result.error);
    else updateMasterDashboard(result.room);
  });
};
$("leaveMasterRoom").onclick = () => {
  if (!confirm("Quizraum verlassen? Der Raum wird geschlossen und die Spieler werden getrennt.")) return;
  socket.emit("host:reset-room", { code }, () => {
    $("masterDashboard").classList.add("hidden");
    $("masterBox").querySelector(".settings-card").classList.remove("hidden");
    $("logoutBeforeRoom").classList.remove("hidden");
    $("lobby").classList.add("hidden");
    role = ""; code = ""; latestRoom = null;
  });
};

$("copyCode").onclick = async () => {
  try { await navigator.clipboard.writeText($("code").textContent); $("copyCode").textContent = "Kopiert!"; }
  catch { alert("Code: " + $("code").textContent); }
};

$("joinBtn").onclick = () => {
  const roomCode = normalizeCode($("roomCode").value);
  const name = $("playerName").value.trim();
  setMessage("joinMsg", "");
  socket.emit("player:join", { code: roomCode, name }, result => {
    if (result?.error) { setMessage("joinMsg", result.error); return; }
    code = roomCode;
    role = "player";
    currentPlayerName = name;
    $("joinForm").classList.add("hidden");
    $("playerLobby").classList.remove("hidden");
    $("waitingTitle").textContent = `Willkommen, ${name}!`;
    $("playerStatus").textContent = result.reconnected
      ? "Du bist wieder verbunden. Warte auf den Spielleiter …"
      : "Der Spielleiter bereitet das Quiz vor. Bitte warten …";
    updatePlayerLobby(result.room);
    renderQuizControls(result.room.quiz);
    renderCurrentQuestion(result.room.currentQuestion);
  });
};

$("copyPlayerCode").onclick = async () => {
  try { await navigator.clipboard.writeText(code); $("copyPlayerCode").textContent = "✓"; }
  catch { alert("Quizraum-Code: " + code); }
};

$("leaveRoom").onclick = () => {
  socket.emit("player:leave", { code }, () => {
    $("playerLobby").classList.add("hidden");
    $("joinForm").classList.remove("hidden");
    $("roomCode").value = "";
    $("playerName").value = "";
    role = "";
    code = "";
    currentPlayerName = "";
  });
};

socket.on("room:update", room => {
  if (room.code !== code) return;
  syncServerClock(room.serverTime);
  if (role === "host") {
    $("count").textContent = `${room.players.length} von ${room.maxPlayers} Spielern`;
    renderPlayers(room.players, $("hostPlayers"), true);
    updateMasterDashboard(room);
  } else if (role === "player") {
    updatePlayerLobby(room);
    renderQuizControls(room.quiz);
    renderCurrentQuestion(room.currentQuestion);
  }
});

socket.on("quiz:round-announcement", data => showRoundAnnouncement(data));
socket.on("quiz:plan-error", data => { if($("preparedQuizInfo")) $("preparedQuizInfo").textContent=data?.message||"Fehler im vorbereiteten Quizabend."; });
function buildPlacementGroups(results, questionType = null) {
  const sorted = [...(results || [])].sort((a, b) => {
    const byPoints = Number(b.points || 0) - Number(a.points || 0);
    if (byPoints) return byPoints;
    if (questionType === "map") return Number(a.distanceKmExact ?? a.distanceKm ?? Infinity) - Number(b.distanceKmExact ?? b.distanceKm ?? Infinity);
    if (questionType === "estimate") return Number(a.deviationPercent ?? Infinity) - Number(b.deviationPercent ?? Infinity);
    return String(a.playerName || "").localeCompare(String(b.playerName || ""), "de");
  });
  const groups = [];
  let rank = 0;
  let previousPoints = null;
  let previousDistance = null;
  let previousDeviation = null;
  sorted.forEach((item, index) => {
    const points = Number(item.points) || 0;
    const distance = questionType === "map" ? Number(item.distanceKmExact ?? item.distanceKm ?? Infinity) : null;
    const deviation = questionType === "estimate" ? Number(item.deviationPercent ?? Infinity) : null;
    const tieBreakChanged = questionType === "map"
      ? distance !== previousDistance
      : questionType === "estimate" && deviation !== previousDeviation;
    if (previousPoints === null || points !== previousPoints || tieBreakChanged) rank = index + 1;
    previousPoints = points;
    previousDistance = distance;
    previousDeviation = deviation;
    const entry = { ...item, rank };
    let group = groups.find(candidate => candidate.rank === rank);
    if (!group) { group = { rank, points, items: [] }; groups.push(group); }
    group.items.push(entry);
  });
  return groups;
}
function ownResultName(name) {
  return String(name || "").trim().toLocaleLowerCase("de-DE") === String(currentPlayerName || "").trim().toLocaleLowerCase("de-DE");
}
function makeRevealMapIcon(label, kind = "player") {
  const safe = String(label).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  return L.divIcon({ className: `nqa-map-pin nqa-map-pin-${kind}`, html: `<span>${safe}</span>`, iconSize: [34, 34], iconAnchor: [17, 17] });
}
function renderQuestionReveal(payload) {
  const panel = $("questionReveal");
  if (!panel || !payload?.results?.length) return;
  if (revealInterval) clearInterval(revealInterval);
  panel.classList.remove("hidden");
  $("revealClose").classList.add("hidden");
  $("revealKicker").textContent = payload.questionType === "map" ? "STÄDTERATEN · AUFLÖSUNG" : "SCHÄTZFRAGE · AUFLÖSUNG";
  $("revealQuestion").textContent = payload.questionText || "Frageauswertung";
  $("revealSolution").textContent = payload.questionType === "map" ? `Gesuchter Ort: ${payload.target?.name || "Zielort"}` : `Richtiger Wert: ${payload.correctAnswer}`;
  const revealMap = $("revealMap");
  revealMap.classList.toggle("hidden", payload.questionType !== "map");
  revealMapLastIndex = -1;

  // Platzierungen werden vor dem Start der Enthüllung vollständig berechnet.
  const placementGroups = buildPlacementGroups(payload.results, payload.questionType);
  const revealGroups = [...placementGroups].reverse(); // Letzter Platz zuerst, Sieger zuletzt.
  const groupForPlayer = new Map();
  placementGroups.forEach(group => group.items.forEach(item => groupForPlayer.set(item.playerId, group.rank)));

  if (payload.questionType === "map" && window.L && payload.target) {
    if (!revealMapInstance) {
      revealMapInstance = L.map(revealMap, { zoomControl:false, scrollWheelZoom:false, doubleClickZoom:false, touchZoom:false, dragging:false, keyboard:false }).setView([51.1,10.4],6);
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Physical_Map/MapServer/tile/{z}/{y}/{x}", { minZoom:1,maxZoom:8,attribution:"Tiles © Esri" }).addTo(revealMapInstance);
    }
    if (revealMapTargetLayer) revealMapInstance.removeLayer(revealMapTargetLayer);
    revealMapPlayerLayers.forEach(layer => revealMapInstance.removeLayer(layer));
    revealMapPlayerLayers = [];
    // Zielmarker und sämtliche Spielerpositionen sind von Anfang an sichtbar.
    revealMapTargetLayer = L.marker([Number(payload.target.lat),Number(payload.target.lng)], { icon: makeRevealMapIcon("Z", "target"), keyboard:false }).addTo(revealMapInstance).bindPopup(`Ziel: ${payload.target.name || "Zielort"}`);
    payload.results.forEach(item => {
      if (!item.answered || !item.answer || !Number.isFinite(Number(item.answer.lat)) || !Number.isFinite(Number(item.answer.lng))) return;
      const rank = groupForPlayer.get(item.playerId) || "–";
      const marker = L.marker([Number(item.answer.lat),Number(item.answer.lng)], { icon: makeRevealMapIcon(rank, "player"), keyboard:false })
        .addTo(revealMapInstance).bindPopup(`${item.playerName} · ${rank}. Platz`);
      revealMapPlayerLayers.push(marker);
    });
    const bounds = L.latLngBounds([[Number(payload.target.lat),Number(payload.target.lng)], ...payload.results.filter(item => item.answered && item.answer && Number.isFinite(Number(item.answer.lat)) && Number.isFinite(Number(item.answer.lng))).map(item => [Number(item.answer.lat),Number(item.answer.lng)])]);
    if (bounds.isValid()) revealMapInstance.fitBounds(bounds.pad(.18), { animate:false, maxZoom:7 });
    setTimeout(() => revealMapInstance?.invalidateSize(),120);
  }

  const seconds = Math.max(3, Math.min(15, Number(payload.revealSeconds) || 8));
  const start = Number(payload.revealStartedAt) || serverNow();
  const standings = $("revealStandings");
  const render = () => {
    const elapsed = Math.max(0, serverNow() - start);
    const index = Math.min(revealGroups.length - 1, Math.floor(elapsed / (seconds * 1000)));
    const currentGroup = revealGroups[index];
    const finished = elapsed >= revealGroups.length * seconds * 1000;
    const shownGroups = finished ? revealGroups : revealGroups.slice(0, index + 1);
    const revealedRanks = new Set(shownGroups.map(group => group.rank));
    const currentNames = currentGroup?.items.map(item => item.playerName).join(" & ") || "";
    $("revealActivePlayer").textContent = finished ? "Alle Ergebnisse aufgelöst" : `${currentNames} · ${currentGroup.rank}. Platz`;
    const detailText = item => payload.questionType === "map"
      ? (item.answered ? `${item.distanceKm ?? "–"} km Entfernung · ${item.points} Punkte` : "Keine Antwort · 0 Punkte")
      : (item.answered ? `Tipp: ${item.answer} · Abweichung: ${item.deviationPercent == null ? "–" : `${item.deviationPercent}%`} · ${item.points} Punkte` : "Keine Antwort · 0 Punkte");
    $("revealPlayerResult").textContent = finished ? "Die Rangliste ist vollständig." : currentGroup.items.map(detailText).join("  |  ");
    $("revealProgressBar").style.width = `${finished ? 100 : Math.min(100, ((elapsed % (seconds*1000)) / (seconds*1000))*100)}%`;
    standings.innerHTML = "";
    // Die Tabelle bleibt immer in Rangfolge: Platz 1 oben, letzter Platz unten.
    // Noch nicht enthüllte Einträge reservieren ihren Platz, ohne Namen zu verraten.
    placementGroups.forEach(group => group.items.forEach(item => {
      const row = document.createElement("div");
      if (!revealedRanks.has(group.rank)) {
        row.className = "reveal-standing-row unrevealed-placement";
        row.textContent = `${group.rank}. Platz · noch nicht enthüllt`;
      } else {
        row.className = `reveal-standing-row${group.items.length > 1 ? " tied-placement" : ""}`;
        const name = document.createElement("span");
        name.className = `ranking-name${ownResultName(item.playerName) ? " own-player-name" : ""}`;
        name.textContent = item.playerName;
        const detail = payload.questionType === "map" ? `${item.distanceKm ?? "–"} km` : `${item.deviationPercent == null ? "–" : item.deviationPercent + "%"} Abweichung`;
        row.append(name, document.createTextNode(` – ${group.rank}. Platz · ${detail} · ${item.points} P.`));
      }
      standings.append(row);
    }));
    if (finished) { clearInterval(revealInterval); revealInterval = null; setTimeout(() => panel.classList.add("hidden"), 1800); }
  };
  render();
  revealInterval = setInterval(render, 100);
}

socket.on("quiz:question", question => { syncServerClock(question?.serverTime); if (role === "player" || (role === "host" && masterPlayerId)) renderCurrentQuestion(question); });
socket.on("quiz:question-ended", () => { if (latestRoom?.currentQuestion && (role === "player" || (role === "host" && masterPlayerId))) { latestRoom.currentQuestion.status = "time_up"; renderCurrentQuestion(latestRoom.currentQuestion); } });
socket.on("quiz:question-reveal", payload => { syncServerClock(payload?.serverTime); renderQuestionReveal(payload); });
function renderFinalResults(payload) {
  if (revealInterval) { clearInterval(revealInterval); revealInterval = null; }
  const panel = $("questionReveal");
  if (!panel) return;
  panel.classList.remove("hidden");
  $("revealClose").classList.toggle("hidden", role !== "host");
  $("revealKicker").textContent = "QUIZ BEENDET · ABSCHLUSSRANGLISTE";
  $("revealQuestion").textContent = payload?.quizName || "Quizabend abgeschlossen";
  $("revealSolution").textContent = "Die Platzierungen werden vom letzten bis zum ersten Platz enthüllt.";
  $("revealMap").classList.add("hidden");
  const groups = buildPlacementGroups(payload?.results || []);
  const revealGroups = [...groups].reverse();
  const seconds = Math.max(3, Math.min(15, Number(payload?.revealSeconds) || Number(latestRoom?.settings?.resultRevealSeconds) || 8));
  const start = Number(payload?.revealStartedAt) || Number(payload?.serverTime) || serverNow();
  const standings = $("revealStandings");
  const render = () => {
    const elapsed = Math.max(0, serverNow() - start);
    const index = Math.min(revealGroups.length - 1, Math.floor(elapsed / (seconds * 1000)));
    const current = revealGroups[index];
    const finished = !revealGroups.length || elapsed >= revealGroups.length * seconds * 1000;
    $("revealActivePlayer").textContent = finished ? "Quizabend abgeschlossen" : `${current.items.map(item => item.playerName).join(" & ")} · ${current.rank}. Platz`;
    $("revealPlayerResult").textContent = finished ? "Alle Platzierungen wurden aufgedeckt." : current.items.map(item => `${item.points} Punkte`).join(" · ");
    $("revealProgressBar").style.width = `${finished ? 100 : Math.min(100, ((elapsed % (seconds*1000)) / (seconds*1000))*100)}%`;
    standings.innerHTML = "";
    // Enthüllung bleibt vom letzten zum ersten Platz; die Tabelle selbst
    // wird jedoch immer in korrekter Rangfolge angezeigt: Platz 1 zuerst.
    const visiblePlayerIds = new Set((finished ? revealGroups : revealGroups.slice(0, index + 1))
      .flatMap(group => group.items.map(item => item.playerId)));
    groups.forEach(group => group.items.forEach(item => {
      if (!visiblePlayerIds.has(item.playerId)) return;
      const row = document.createElement("div");
      row.className = `reveal-standing-row${group.items.length > 1 ? " tied-placement" : ""}`;
      const name = document.createElement("span");
      name.className = `ranking-name${ownResultName(item.playerName) ? " own-player-name" : ""}`;
      name.textContent = item.playerName;
      row.append(name, document.createTextNode(` – ${group.rank}. Platz · ${item.points} Punkte`));
      standings.append(row);
    }));
    if (finished && payload?.quizLeader) {
      const note = document.createElement("div");
      note.className = "reveal-standing-row quiz-leader-extra";
      note.textContent = `Quizleiter außer Konkurrenz: ${payload.quizLeader.name} · ${payload.quizLeader.points} persönliche Punkte (nicht in der Rangliste)`;
      standings.append(note);
    }
    if (finished) { clearInterval(revealInterval); revealInterval = null; }
  };
  render();
  if (revealGroups.length) revealInterval = setInterval(render, 100);
}

socket.on("quiz:final-results", payload => { syncServerClock(payload?.serverTime); renderFinalResults(payload); });
socket.on("quiz:final-results-closed", () => { if (revealInterval) { clearInterval(revealInterval); revealInterval = null; } $("questionReveal").classList.add("hidden"); if (role === "player") setMessage("playerQuestionState", "Quiz beendet – vielen Dank fürs Mitspielen!"); });

$("revealClose").onclick = () => {
  if (role !== "host" || !code) return;
  socket.emit("host:close-final-results", { code }, result => {
    if (result?.error) { alert(result.error); return; }
    $("questionReveal").classList.add("hidden");
  });
};

socket.on("player:removed", data => {
  if (questionTimerInterval) clearInterval(questionTimerInterval);
  questionTimerInterval = null;
  $("playerLobby").classList.add("hidden");
  $("joinForm").classList.remove("hidden");
  setMessage("joinMsg", data?.message || "Du wurdest aus der Lobby entfernt.");
  role = ""; code = ""; currentPlayerName = "";
});


// Master-Navigation: Dashboard ist direkt nach dem Login erreichbar.
document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item === button));
    const view = button.dataset.view;
    $("questionsView").classList.toggle("hidden", view !== "questions");
    $("citiesView").classList.toggle("hidden", view !== "cities");
    $("roundsView").classList.toggle("hidden", view !== "rounds");
    $("backupView").classList.toggle("hidden", view !== "backup");
    $("exportView")?.classList.toggle("hidden", view !== "export");
    $("statsView").classList.toggle("hidden", view !== "stats");
    if (view === "dashboard") {
      $("masterDashboard").classList.remove("hidden");
      $("lobby").classList.remove("hidden");
      $("navNotice").classList.add("hidden");
      return;
    }
    if (view === "control") {
      // Die Spielsteuerung ist Bestandteil des Master-Dashboards.
      // Beim eigenen Navigationspunkt wird sie sichtbar gemacht statt des alten Platzhalters.
      $("masterDashboard").classList.remove("hidden");
      $("lobby").classList.add("hidden");
      $("navNotice").classList.add("hidden");
      loadReleaseQuestionChoices();
      loadPreparedQuizChoices();
      const controlCard = document.querySelector(".master-card.master-control");
      if (controlCard) controlCard.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    $("masterDashboard").classList.add("hidden");
    $("lobby").classList.add("hidden");
    if (view === "questions") {
      $("navNotice").classList.add("hidden");
      loadQuestionStore();
      return;
    }
    if (view === "stats") {
      $("navNotice").classList.add("hidden");
      $("statsView").classList.remove("hidden");
      setStatsTab("players");
      loadQuizHistory();
      return;
    }
    if (view === "backup") {
      $("navNotice").classList.add("hidden");
      refreshDriveStatus();
      return;
    }
    if (view === "export") {
      $("navNotice").classList.add("hidden");
      $("exportView")?.classList.remove("hidden");
      loadStatsExportData();
      return;
    }
    if (view === "cities") {
      $("navNotice").classList.add("hidden");
      loadCityStore().then(() => loadQuestionStore());
      setTimeout(initCityMap, 80);
      return;
    }
    if (view === "rounds") {
      $("navNotice").classList.add("hidden");
      loadQuizPlans();
      return;
    }
    const labels = { control: "Spielsteuerung", rounds: "Quizrunden", players: "Spieler & Teams", stats: "Statistiken", settings: "Einstellungen", design: "Design & Sounds", security: "Sicherheit & Zugriff", export: "PDF & Export", system: "System & Wartung" };
    $("navNotice").textContent = `${labels[view]} – dieser Bereich wird in den nächsten Entwicklungsschritten eingerichtet.`;
    $("navNotice").classList.remove("hidden");
  });
});



// Fragenbibliothek – V1.6.7
let questionStore = { categories: [], questions: [], locations: [] };
async function questionApi(url, options={}) {
  const response = await fetch(url, { ...options, headers: { "Content-Type":"application/json", ...(options.headers||{}) } });
  const data = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(data.error || "Anfrage fehlgeschlagen.");
  return data;
}

let currentQuizHistoryEntries = [];
function appendHistoryCell(row, value, header=false) {
  const cell = document.createElement(header ? "th" : "td");
  cell.textContent = value === null || value === undefined || value === "" ? "–" : String(value);
  row.append(cell);
  return cell;
}
function showQuizHistoryDetail(entry) {
  const list = $("quizHistoryList");
  const detail = $("quizHistoryDetail");
  if (!detail || !list) return;
  list.classList.add("hidden");
  detail.classList.remove("hidden");
  detail.innerHTML = "";
  const heading = document.createElement("div"); heading.className = "history-detail-heading";
  const back = document.createElement("button"); back.type = "button"; back.className = "secondary"; back.textContent = "← Zurück zur Quizabend-Historie";
  back.addEventListener("click", () => { detail.classList.add("hidden"); list.classList.remove("hidden"); });
  const title = document.createElement("h3"); title.textContent = entry.name || "Quizabend";
  const date = entry.startedAt ? new Date(entry.startedAt).toLocaleString("de-DE") : "Datum unbekannt";
  const meta = document.createElement("p"); meta.className = "form-help";
  meta.textContent = `${date} · ${entry.status === "completed" ? "Abgeschlossen" : entry.status === "running" ? "Laufend / unterbrochen" : "Gespeichert"} · ${(entry.questionResults || []).length} ausgewertete Fragen`;
  heading.append(back, title, meta); detail.append(heading);

  const playerEntries = Object.values(entry.players || {});
  const ranked = playerEntries.sort((a,b) => (Number(b.totalPoints)||0) - (Number(a.totalPoints)||0));
  const summaryTitle = document.createElement("h4"); summaryTitle.textContent = "Gesamtergebnis"; detail.append(summaryTitle);
  if (!ranked.length) { const empty=document.createElement("p"); empty.className="empty-state"; empty.textContent="Für diesen Quizabend sind keine Spielerdaten gespeichert."; detail.append(empty); }
  else {
    const table=document.createElement("table"); table.className="history-results-table";
    const thead=document.createElement("thead"), hr=document.createElement("tr");
    ["Platz","Spieler","Punkte","Richtig","Falsch","Ohne Antwort"].forEach(x=>appendHistoryCell(hr,x,true)); thead.append(hr); table.append(thead);
    const tbody=document.createElement("tbody"); let previousPoints=null, rank=0;
    ranked.forEach((player,index)=>{ const pts=Number(player.totalPoints)||0; if(previousPoints===null||pts!==previousPoints) rank=index+1; previousPoints=pts; const tr=document.createElement("tr");
      [rank,player.name||"Spieler",pts,player.correctCount||0,player.incorrectCount||0,player.unansweredCount||0].forEach(v=>appendHistoryCell(tr,v)); tbody.append(tr); });
    table.append(tbody); detail.append(table);
  }

  const questions=Array.isArray(entry.questionResults)?entry.questionResults:[];
  const qHeading=document.createElement("h4"); qHeading.className="history-questions-heading"; qHeading.textContent="Einzelauswertungen"; detail.append(qHeading);
  if(!questions.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent="Für diesen Quizabend liegen keine Frageauswertungen vor.";detail.append(empty);}
  questions.forEach((question,index)=>{
    const panel=document.createElement("section");panel.className="history-question-card";
    const qTitle=document.createElement("h5");qTitle.textContent=`Frage ${index+1}: ${question.questionText||"Frage ohne Text"}`;
    const qMeta=document.createElement("p");qMeta.className="form-help";qMeta.textContent=`${question.category||"Allgemein"} · ${question.roundName||"Freies Quiz"}`;panel.append(qTitle,qMeta);
    const answerTable=document.createElement("table");answerTable.className="history-results-table";
    const head=document.createElement("thead"),row=document.createElement("tr");["Spieler","Antwort","Entfernung","Punkte"].forEach(x=>appendHistoryCell(row,x,true));head.append(row);answerTable.append(head);
    const body=document.createElement("tbody");
    (question.answers||[]).forEach(answer=>{const tr=document.createElement("tr");let answerText="Keine Antwort";
      if(answer.answered){if(typeof answer.answer==="object"&&answer.answer!==null){answerText=answer.answer.text||answer.answer.name||(Number.isFinite(Number(answer.answer.lat))&&Number.isFinite(Number(answer.answer.lng))?`${Number(answer.answer.lat).toFixed(4)}, ${Number(answer.answer.lng).toFixed(4)}`:JSON.stringify(answer.answer));}else answerText=String(answer.answer??"Antwort abgegeben");}
      const distance=answer.distanceKm===null||answer.distanceKm===undefined?"–":`${answer.distanceKm} km`;
      [answer.playerName||"Spieler",answerText,distance,Number(answer.points)||0].forEach(v=>appendHistoryCell(tr,v));body.append(tr);});
    answerTable.append(body);panel.append(answerTable);detail.append(panel);
  });
}
function renderQuizHistory(entries) {
  const list = $("quizHistoryList");
  if (!list) return;
  currentQuizHistoryEntries = Array.isArray(entries) ? entries : [];
  list.innerHTML = "";
  if (!currentQuizHistoryEntries.length) {
    list.innerHTML = '<p class="empty-state">Noch keine Quizabende gespeichert. Sobald ein Quizabend gestartet und beendet wurde, erscheint er hier.</p>';
    return;
  }
  currentQuizHistoryEntries.forEach((entry,index) => {
    const card = document.createElement("article");
    card.className = "quiz-history-item";
    const info = document.createElement("div");
    const title = document.createElement("h4"); title.textContent = entry.name || "Quizabend";
    const details = document.createElement("p");
    const date = entry.startedAt ? new Date(entry.startedAt).toLocaleString("de-DE") : "Datum unbekannt";
    const players = Object.keys(entry.players || {}).length;
    details.textContent = `${date} · ${players} Spieler · ${entry.questionCount || (entry.questionResults || []).length} ausgewertete Fragen`;
    info.append(title, details);
    const status = document.createElement("span");
    status.className = `quiz-history-status${entry.status === "running" ? " running" : ""}`;
    status.textContent = entry.status === "completed" ? "Abgeschlossen" : entry.status === "running" ? "Laufend / unterbrochen" : "Gespeichert";
    const right = document.createElement("div"); right.className = "history-item-right";
    const openButton = document.createElement("button"); openButton.type = "button"; openButton.className = "secondary history-open-button"; openButton.textContent = "Details ansehen";
    openButton.addEventListener("click", () => showQuizHistoryDetail(currentQuizHistoryEntries[index]));
    const deleteButton = document.createElement("button"); deleteButton.type = "button"; deleteButton.className = "danger-button history-delete-button"; deleteButton.textContent = "Quizabend löschen";
    deleteButton.addEventListener("click", async () => {
      const label = entry.name || "Quizabend";
      const confirmed = window.confirm(`Quizabend „${label}“ wirklich vollständig löschen? Alle dazugehörigen Fragen, Antworten, Ergebnisse und Punkte werden aus der Historie entfernt. Andere Quizabende und Spieler bleiben erhalten. Dieser Vorgang kann nicht rückgängig gemacht werden.`);
      if (!confirmed) return;
      deleteButton.disabled = true; deleteButton.textContent = "Wird gelöscht …";
      try {
        const result = await questionApi(`/api/master/quiz-history/${encodeURIComponent(entry.id)}`, { method: "DELETE" });
        const message = $("quizHistoryMessage");
        if (message) { message.textContent = result.message || "Quizabend wurde gelöscht."; message.className = "message question-message-success"; }
        await loadQuizHistory();
      } catch (error) {
        deleteButton.disabled = false; deleteButton.textContent = "Quizabend löschen";
        const message = $("quizHistoryMessage");
        if (message) { message.textContent = error.message; message.className = "message question-message-error"; }
      }
    });
    right.append(status, openButton, deleteButton);
    card.append(info, right); list.append(card);
  });
  const detail=$("quizHistoryDetail"); if(detail) detail.classList.add("hidden");
}

let playerOverviewEntries = [];
function buildPlayerOverview(entries) {
  const players = new Map();
  const completedRuns = (entries || []).filter(run => run && run.status !== "running");
  completedRuns.forEach(run => {
    const runPlayers = Object.values(run.players || {});
    const pointsByName = new Map();
    runPlayers.forEach(p => {
      const name = String(p.name || "Spieler").trim();
      if (!name) return;
      const key = name.toLocaleLowerCase("de-DE");
      if (!players.has(key)) players.set(key, { key, name, games: 0, points: 0, correct: 0, incorrect: 0, unanswered: 0, responseTimes: [], wins: 0, podiums: 0, placements: [], categories: {}, events: [], bestPoints: 0 });
      const item = players.get(key);
      item.games++;
      item.points += Number(p.totalPoints) || 0;
      item.correct += Number(p.correctCount) || 0;
      item.incorrect += Number(p.incorrectCount) || 0;
      item.unanswered += Number(p.unansweredCount) || 0;
      (Array.isArray(p.responseTimesMs) ? p.responseTimesMs : []).forEach(t => { if (Number.isFinite(Number(t))) item.responseTimes.push(Number(t)); });
      item.bestPoints = Math.max(item.bestPoints, Number(p.totalPoints) || 0);
      pointsByName.set(key, Number(p.totalPoints) || 0);
      item.events.push({ id: run.id || `${run.startedAt || ""}:${run.name || ""}`, name: run.name || "Quizabend", date: run.startedAt || run.endedAt || "", points: Number(p.totalPoints) || 0, status: run.status || "saved", placement: null });
    });
    // Nur Spieler mit tatsächlich erzielten Punkten erhalten eine Platzierung.
    // Ein Quizabend ohne gewertete Punkte bleibt als Teilnahme sichtbar,
    // erzeugt aber keinen künstlichen ersten Platz oder Podiumsplatz.
    const sorted = [...pointsByName.entries()]
      .filter(([, pts]) => pts > 0)
      .sort((a,b) => b[1] - a[1]);
    let last = null, rank = 0;
    sorted.forEach(([key, pts], index) => {
      if (last === null || pts !== last) rank = index + 1;
      last = pts;
      const item = players.get(key);
      if (!item) return;
      item.placements.push(rank);
      if (rank === 1) item.wins++;
      if (rank <= 3) item.podiums++;
      const eventId = run.id || `${run.startedAt || ""}:${run.name || ""}`;
      const event = [...item.events].reverse().find(e => e.id === eventId);
      if (event) event.placement = rank;
    });
    (run.questionResults || []).forEach(q => (q.answers || []).forEach(a => {
      const key = String(a.playerName || "Spieler").trim().toLocaleLowerCase("de-DE");
      const item = players.get(key);
      if (!item) return;
      const cat = q.category || "Allgemein";
      if (!item.categories[cat]) item.categories[cat] = { points: 0, questions: 0 };
      item.categories[cat].points += Number(a.points) || 0;
      item.categories[cat].questions++;
    }));
  });
  return [...players.values()].map(p => {
    const total = p.correct + p.incorrect + p.unanswered;
    p.accuracy = total ? Math.round(p.correct / total * 100) : 0;
    p.averageResponseMs = p.responseTimes.length ? Math.round(p.responseTimes.reduce((a,b)=>a+b,0)/p.responseTimes.length) : null;
    p.averagePoints = p.games ? Math.round(p.points / p.games) : 0;
    p.events.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    return p;
  });
}
function showPlayerOverviewDetail(player) {
  const list=$("playerOverviewList"), detail=$("playerOverviewDetail"); if(!list||!detail)return;
  list.classList.add("hidden"); detail.classList.remove("hidden"); detail.innerHTML="";
  const back=document.createElement("button");back.type="button";back.className="secondary";back.textContent="← Zurück zur Spielerübersicht";back.addEventListener("click",()=>{detail.classList.add("hidden");list.classList.remove("hidden");});
  const title=document.createElement("h3");title.textContent=player.name;
  const deleteButton=document.createElement("button");
  deleteButton.type="button";deleteButton.className="danger-button";
  deleteButton.textContent="Spielerprofil vollständig löschen";
  deleteButton.addEventListener("click",async()=>{
    const confirmed=window.confirm(`Spieler „${player.name}“ wirklich vollständig löschen? Dabei werden alle Quizabend-Teilnahmen, Antworten und Statistiken dieses Spielernamens entfernt. Andere Spieler bleiben erhalten. Dieser Vorgang kann nicht rückgängig gemacht werden.`);
    if(!confirmed)return;
    deleteButton.disabled=true;deleteButton.textContent="Wird gelöscht …";
    try{
      const result=await questionApi(`/api/master/players/${encodeURIComponent(player.name)}`,{method:"DELETE"});
      const message=$("playerOverviewMessage");
      if(message){message.textContent=result.message||"Spielerprofil wurde gelöscht.";message.className="message question-message-success";}
      await loadQuizHistory();
      detail.classList.add("hidden");list.classList.remove("hidden");
    }catch(error){
      deleteButton.disabled=false;deleteButton.textContent="Spielerprofil vollständig löschen";
      const message=$("playerOverviewMessage");
      if(message){message.textContent=error.message;message.className="message question-message-error";}
    }
  });
  const heading=document.createElement("div");heading.className="history-detail-heading";heading.append(back,title,deleteButton);detail.append(heading);
  const metrics=[ ["Quizabende",player.games], ["Gesamtpunkte",player.points], ["Ø Punkte je Quizabend",player.averagePoints], ["1. Plätze",player.wins], ["Podiumsplätze",player.podiums], ["Trefferquote",`${player.accuracy}%`], ["Richtige Antworten",player.correct], ["Falsche Antworten",player.incorrect], ["Ohne Antwort",player.unanswered], ["Beste Punktzahl",player.bestPoints], ["Ø Antwortzeit",player.averageResponseMs===null?"Keine Daten":`${(player.averageResponseMs/1000).toFixed(1).replace(".",",")} s`] ];
  const grid=document.createElement("div");grid.className="player-stat-grid";metrics.forEach(([label,value])=>{const box=document.createElement("div");box.className="player-stat-tile";const strong=document.createElement("strong");strong.textContent=value;const span=document.createElement("span");span.textContent=label;box.append(strong,span);grid.append(box);});detail.append(grid);
  const catTitle=document.createElement("h4");catTitle.textContent="Punkte nach Kategorien";detail.append(catTitle);
  const cats=Object.entries(player.categories).sort((a,b)=>b[1].points-a[1].points);
  if(cats.length){const table=document.createElement("table");table.className="history-results-table";const head=document.createElement("tr");["Kategorie","Punkte","Fragen"].forEach(x=>appendHistoryCell(head,x,true));const thead=document.createElement("thead");thead.append(head);table.append(thead);const body=document.createElement("tbody");cats.forEach(([name,data])=>{const row=document.createElement("tr");[name,data.points,data.questions].forEach(v=>appendHistoryCell(row,v));body.append(row);});table.append(body);detail.append(table);}else{const empty=document.createElement("p");empty.className="empty-state";empty.textContent="Für diesen Spieler liegen noch keine Kategorieauswertungen vor.";detail.append(empty);}
  const eventTitle=document.createElement("h4");eventTitle.textContent="Quizabend-Verlauf";detail.append(eventTitle);
  const table=document.createElement("table");table.className="history-results-table";const thead=document.createElement("thead"),hr=document.createElement("tr");["Quizabend","Datum","Punkte","Platz"].forEach(x=>appendHistoryCell(hr,x,true));thead.append(hr);table.append(thead);const body=document.createElement("tbody");
  player.events.forEach(event=>{const row=document.createElement("tr");[event.name,event.date?new Date(event.date).toLocaleDateString("de-DE"):"–",event.points,event.placement??"–"].forEach(v=>appendHistoryCell(row,v));body.append(row);});table.append(body);detail.append(table);
}
function renderPlayerOverview() {
  const list=$("playerOverviewList"); if(!list)return;
  const query=($("playerOverviewSearch")?.value||"").trim().toLocaleLowerCase("de-DE");
  const sort=$("playerOverviewSort")?.value||"points";
  const rows=playerOverviewEntries.filter(p=>p.name.toLocaleLowerCase("de-DE").includes(query));
  rows.sort((a,b)=>sort==="name"?a.name.localeCompare(b.name,"de"):sort==="wins"?b.wins-a.wins||b.points-a.points:sort==="games"?b.games-a.games||b.points-a.points:sort==="accuracy"?b.accuracy-a.accuracy||b.points-a.points:b.points-a.points);
  list.innerHTML="";
  if(!rows.length){const empty=document.createElement("p");empty.className="empty-state";empty.textContent=playerOverviewEntries.length?"Keine passenden Spieler gefunden.":"Noch keine abgeschlossenen Quizabende mit Spielerdaten vorhanden.";list.append(empty);return;}
  rows.forEach((player,index)=>{const card=document.createElement("button");card.type="button";card.className="quiz-history-item quiz-history-button";const info=document.createElement("div");const name=document.createElement("h4");name.textContent=player.name;const meta=document.createElement("p");meta.textContent=`${player.games} Quizabende · ${player.wins} erste Plätze · ${player.accuracy}% Trefferquote`;info.append(name,meta);const right=document.createElement("div");right.className="history-item-right";const points=document.createElement("strong");points.textContent=`${player.points.toLocaleString("de-DE")} Punkte`;const open=document.createElement("span");open.className="history-open-label";open.textContent="Spielerdetails ansehen →";right.append(points,open);card.append(info,right);card.addEventListener("click",()=>showPlayerOverviewDetail(player));list.append(card);});
}
async function loadQuizHistory() {
  const message = $("quizHistoryMessage");
  if (message) { message.textContent = "Quizabend-Historie wird geladen …"; message.className = "message"; }
  try {
    const data = await questionApi("/api/master/quiz-history");
    const entries = Array.isArray(data.quizEvenings) ? data.quizEvenings : [];
    renderQuizHistory(entries);
    playerOverviewEntries = buildPlayerOverview(entries);
    renderPlayerOverview();
    const statusText = data.warning || (data.source === "google_drive" ? "Quizabend-Historie und Spielerstatistik aus Google Drive geladen." : "Quizabend-Historie aus lokalem Zwischenspeicher geladen.");
    if (message) { message.textContent = statusText; message.className = "message" + (data.warning ? " question-message-error" : " question-message-success"); }
    const playerMessage=$("playerOverviewMessage"); if(playerMessage){playerMessage.textContent=statusText;playerMessage.className="message"+(data.warning?" question-message-error":" question-message-success");}
  } catch (error) {
    if (message) { message.textContent = error.message; message.className = "message question-message-error"; }
    const playerMessage=$("playerOverviewMessage");if(playerMessage){playerMessage.textContent=error.message;playerMessage.className="message question-message-error";}
  }
}
async function loadStatsExportData() {
  const message = $("statsExportMessage");
  if (message) { message.textContent = "Statistikdaten werden geladen …"; message.className = "message"; }
  await loadQuizHistory();
  const select = $("statsExportPlayer");
  if (select) {
    const previous = select.value;
    select.innerHTML = '<option value="*">Alle Spieler – Gesamtbericht</option>';
    [...playerOverviewEntries].sort((a,b)=>a.name.localeCompare(b.name,"de")).forEach(player => {
      const option = document.createElement("option"); option.value = player.key; option.textContent = player.name; select.append(option);
    });
    if ([...select.options].some(o=>o.value===previous)) select.value = previous;
  }
  if (message && !message.textContent.includes("Google Drive konnte")) {
    message.textContent = playerOverviewEntries.length ? `${playerOverviewEntries.length} Spielerprofile bereit für den PDF-Export.` : "Noch keine Spielerstatistiken vorhanden.";
    message.className = "message";
  }
}
function escapeReportHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function createStatsPdfReport() {
  const chosen = $("statsExportPlayer")?.value || "*";
  const players = chosen === "*" ? [...playerOverviewEntries].sort((a,b)=>b.points-a.points) : playerOverviewEntries.filter(p=>p.key===chosen);
  const message = $("statsExportMessage");
  if (!players.length) { if(message){message.textContent="Keine Statistikdaten zum Exportieren vorhanden.";message.className="message question-message-error";} return; }
  const generated = new Date().toLocaleString("de-DE");
  const playerSections = players.map(player => {
    const categories = Object.entries(player.categories || {}).sort((a,b)=>b[1].points-a[1].points);
    const eventRows = (player.events || []).map(e=>`<tr><td>${escapeReportHtml(e.name)}</td><td>${e.date ? escapeReportHtml(new Date(e.date).toLocaleDateString("de-DE")) : "–"}</td><td>${e.points}</td><td>${e.placement ?? "–"}</td></tr>`).join("");
    const categoryRows = categories.map(([name,data])=>`<tr><td>${escapeReportHtml(name)}</td><td>${data.points}</td><td>${data.questions}</td></tr>`).join("");
    return `<section class="player-report"><h2>${escapeReportHtml(player.name)}</h2><div class="metrics"><div><b>${player.points}</b><span>Gesamtpunkte</span></div><div><b>${player.games}</b><span>Quizabende</span></div><div><b>${player.wins}</b><span>1. Plätze</span></div><div><b>${player.podiums}</b><span>Podiumsplätze</span></div><div><b>${player.accuracy}%</b><span>Trefferquote</span></div><div><b>${player.averagePoints}</b><span>Ø Punkte / Abend</span></div><div><b>${player.correct}</b><span>Richtige Antworten</span></div><div><b>${player.incorrect}</b><span>Falsche Antworten</span></div><div><b>${player.unanswered}</b><span>Ohne Antwort</span></div><div><b>${player.averageResponseMs===null?"–":(player.averageResponseMs/1000).toFixed(1).replace(".",",")+" s"}</b><span>Ø Antwortzeit</span></div></div><h3>Punkte nach Kategorien</h3><table><thead><tr><th>Kategorie</th><th>Punkte</th><th>Fragen</th></tr></thead><tbody>${categoryRows || '<tr><td colspan="3">Keine Kategorieauswertung vorhanden</td></tr>'}</tbody></table><h3>Quizabend-Verlauf</h3><table><thead><tr><th>Quizabend</th><th>Datum</th><th>Punkte</th><th>Platz</th></tr></thead><tbody>${eventRows || '<tr><td colspan="4">Keine Quizabend-Daten vorhanden</td></tr>'}</tbody></table></section>`;
  }).join("");
  const win = window.open("", "_blank");
  if (!win) { if(message){message.textContent="Der Bericht konnte nicht geöffnet werden. Bitte Pop-ups für diese Seite erlauben.";message.className="message question-message-error";} return; }
  win.document.open();
  win.document.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Nordic Quiz Arena – Spielerstatistik</title><style>body{font:14px Arial,sans-serif;color:#20242a;margin:28px}h1{font-size:26px;margin-bottom:4px}h2{font-size:21px;border-bottom:2px solid #aeb8c2;padding-bottom:7px;margin-top:26px}h3{font-size:15px;margin:20px 0 8px}.sub{color:#626b75;margin-bottom:24px}.metrics{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:14px 0}.metrics div{border:1px solid #ccd2d8;border-radius:6px;padding:10px}.metrics b,.metrics span{display:block}.metrics b{font-size:19px}.metrics span{font-size:11px;color:#58616b;margin-top:4px}table{width:100%;border-collapse:collapse;margin-bottom:18px}th,td{text-align:left;border-bottom:1px solid #d8dde2;padding:7px}th{background:#edf0f3}.player-report{break-inside:avoid-page;margin-bottom:28px}@media print{body{margin:14mm}.player-report{break-inside:auto}.metrics div{break-inside:avoid}}</style></head><body><h1>Nordic Quiz Arena</h1><div class="sub">Spielerstatistik · Erstellt am ${escapeReportHtml(generated)} · ${players.length===1?"Einzelprofil":"Gesamtbericht"}</div>${playerSections}<script>window.addEventListener('load',()=>setTimeout(()=>window.print(),250));</script></body></html>`);
  win.document.close();
  if(message){message.textContent="Bericht wurde geöffnet. Im Druckdialog kannst du „Als PDF speichern“ auswählen.";message.className="message question-message-success";}
}
$("refreshStatsExport")?.addEventListener("click",loadStatsExportData);
$("createStatsPdf")?.addEventListener("click",createStatsPdfReport);

if ($("refreshQuizHistory")) $("refreshQuizHistory").addEventListener("click", loadQuizHistory);
if ($("refreshPlayerOverview")) $("refreshPlayerOverview").addEventListener("click", loadQuizHistory);
if ($("playerOverviewSearch")) $("playerOverviewSearch").addEventListener("input", renderPlayerOverview);
if ($("playerOverviewSort")) $("playerOverviewSort").addEventListener("change", renderPlayerOverview);
function setStatsTab(tab) {
  const players=tab==="players";
  $("playerOverviewPanel")?.classList.toggle("hidden",!players);
  $("quizHistoryPanel")?.classList.toggle("hidden",players);
  $("showPlayerOverview")?.classList.toggle("primary",players);$("showPlayerOverview")?.classList.toggle("secondary",!players);
  $("showQuizHistory")?.classList.toggle("primary",!players);$("showQuizHistory")?.classList.toggle("secondary",players);
  $("showPlayerOverview")?.setAttribute("aria-pressed",String(players));$("showQuizHistory")?.setAttribute("aria-pressed",String(!players));
}
$("showPlayerOverview")?.addEventListener("click",()=>setStatsTab("players"));
$("showQuizHistory")?.addEventListener("click",()=>setStatsTab("history"));
function setQuestionMessage(message, kind="") {
  const el=$("questionMessage"); if (!el) return;
  el.textContent=message; el.className="message"+(kind?` question-message-${kind}`:"");
}
let questionTargetLocations = [];
async function loadQuestionTargetLocations() {
  const stateSelect = $("mapTargetState");
  const citySelect = $("mapTargetCity");
  if (!stateSelect || !citySelect) return;
  try {
    const data = await questionApi("/api/master/locations");
    questionTargetLocations = Array.isArray(data.locations) ? data.locations : [];
    const previousState = stateSelect.value;
    stateSelect.innerHTML = '<option value="">Bundesland auswählen …</option>';
    cityStates.forEach(state => {
      const option = document.createElement("option");
      option.value = state;
      option.textContent = state;
      stateSelect.append(option);
    });
    if (cityStates.includes(previousState)) stateSelect.value = previousState;
    renderMapTargetCities();
  } catch (error) {
    questionTargetLocations = [];
    citySelect.innerHTML = '<option value="">Ortsliste konnte nicht geladen werden</option>';
    citySelect.disabled = true;
    $("mapTargetInfo").textContent = error.message;
  }
}
function renderMapTargetCities(selectedId = "") {
  const state = $("mapTargetState").value;
  const city = $("mapTargetCity");
  const matches = questionTargetLocations.filter(item => item.state === state);
  city.innerHTML = '<option value="">Zielort auswählen …</option>';
  matches.forEach(item => {
    const option = document.createElement("option");
    option.value = item.id;
    const hasQuestion = (questionStore.questions || []).some(q =>
      q.type === "map" && String(q.targetLocationId) === String(item.id)
    );
    // Mark cities that already have a saved map question directly in the picker.
    option.textContent = `${hasQuestion ? "✓ " : ""}${item.name}${hasQuestion ? " (Frage vorhanden)" : ""}`;
    if (hasQuestion) option.title = "Für diese Stadt ist bereits eine Frage gespeichert.";
    city.append(option);
  });
  city.disabled = matches.length === 0;
  if (selectedId && matches.some(item => item.id === selectedId)) city.value = selectedId;
  $("mapTargetInfo").textContent = state
    ? (matches.length ? `${matches.length} gespeicherte Orte in ${state}.` : `Für ${state} sind noch keine Orte gespeichert.`)
    : "Wähle zuerst ein Bundesland.";
}
function syncQuestionTypeFields() {
  const isMap = $("questionType").value === "map";
  const isPicture = $("questionType").value === "picture";
  $("questionOptionsWrap").classList.toggle("hidden", !["multiple_choice", "picture"].includes($("questionType").value));
  const optionsLabel = $("questionOptionsWrap").querySelector("label");
  if (optionsLabel) optionsLabel.firstChild.textContent = isPicture ? "Vier Antwortmöglichkeiten (eine pro Zeile)" : "Antwortmöglichkeiten (eine pro Zeile)";
  $("mapTargetWrap").classList.toggle("hidden", !isMap);
  $("questionAnswerWrap").classList.toggle("hidden", isMap);
  $("questionAnswer").required = !isMap;
  $("pictureUploadWrap").classList.toggle("hidden", !isPicture);
}
const expandedQuestionCategories = new Set();

function renderQuestionStore() {
  const cat=$("questionCategory"), filter=$("questionCategoryFilter");
  const selected=cat.value, filterSelected=filter.value;
  cat.innerHTML=""; filter.innerHTML='<option value="">Alle Kategorien</option>';
  questionStore.categories.forEach(name=>{
    const o=document.createElement("option");o.value=name;o.textContent=name;cat.append(o);
    const f=document.createElement("option");f.value=name;f.textContent=name;filter.append(f);
  });
  if(questionStore.categories.includes(selected))cat.value=selected;
  if(questionStore.categories.includes(filterSelected))filter.value=filterSelected;
  $("categoryChips").innerHTML="";
  questionStore.categories.forEach(name=>{
    const chip=document.createElement("span");chip.className="category-chip";chip.textContent=name;$("categoryChips").append(chip);
  });
  const term=$("questionSearch").value.trim().toLocaleLowerCase("de-DE");
  const selectedCategory=filter.value;
  const list=$("questionList");list.innerHTML="";
  const labels={multiple_choice:"Multiple Choice",picture:"Bilderrätsel",map:"Städte auf Karte",estimate:"Schätzfrage",true_false:"Richtig oder falsch"};
  const matchingQuestions=questionStore.questions.filter(q=>
    (!selectedCategory||q.category===selectedCategory)&&
    (!term||(q.text+" "+q.category).toLocaleLowerCase("de-DE").includes(term))
  );
  const categoriesToShow=selectedCategory?[selectedCategory]:questionStore.categories;
  let renderedCount=0;
  categoriesToShow.forEach(categoryName=>{
    const questions=matchingQuestions.filter(q=>q.category===categoryName);
    if(!questions.length)return;
    const group=document.createElement("section");group.className="question-category-group";
    const heading=document.createElement("button");heading.type="button";heading.className="question-category-heading";
    heading.setAttribute("aria-expanded", expandedQuestionCategories.has(categoryName) ? "true" : "false");
    const titleWrap=document.createElement("span");titleWrap.className="question-category-title";
    const name=document.createElement("span");name.className="question-category-name";name.textContent=categoryName;
    const count=document.createElement("span");count.className="question-category-count";
    const totalInCategory=questionStore.questions.filter(q=>q.category===categoryName).length;
    count.textContent=`${totalInCategory} ${totalInCategory===1?"Frage":"Fragen"}`;
    const indicator=document.createElement("span");indicator.className="question-category-indicator";
    indicator.textContent=expandedQuestionCategories.has(categoryName)?"−":"+";
    titleWrap.append(name,count);heading.append(titleWrap,indicator);
    const questionList=document.createElement("div");questionList.className="question-category-questions";
    questionList.hidden=!expandedQuestionCategories.has(categoryName);
    heading.onclick=()=>{
      if(expandedQuestionCategories.has(categoryName))expandedQuestionCategories.delete(categoryName);
      else expandedQuestionCategories.add(categoryName);
      const isOpen=expandedQuestionCategories.has(categoryName);
      questionList.hidden=!isOpen;
      heading.setAttribute("aria-expanded",isOpen?"true":"false");
      indicator.textContent=isOpen?"−":"+";
    };
    group.append(heading,questionList);
    const createQuestionCard = q => {
      const card=document.createElement("article");card.className="question-item";
      const title=document.createElement("strong");title.textContent=q.text;
      const meta=document.createElement("div");meta.className="question-meta";
      meta.textContent=labels[q.type]||q.type;
      if(q.type==="map"&&q.targetLocationName){
        const target=document.createElement("small");target.className="question-target-meta";
        target.textContent=`Ziel: ${q.targetLocationName} · ${q.targetState||""}`;
        meta.append(document.createElement("br"),target);
      }
      const actions=document.createElement("div");actions.className="question-item-actions";
      const edit=document.createElement("button");edit.textContent="Bearbeiten";edit.onclick=()=>editQuestion(q);
      const del=document.createElement("button");del.textContent="Löschen";del.className="delete-question";del.onclick=()=>deleteQuestion(q);
      actions.append(edit,del);card.append(title,meta,actions);renderedCount++;
      return card;
    };
    const mapQuestions=questions.filter(q=>q.type==="map");
    const otherQuestions=questions.filter(q=>q.type!=="map");
    const stateGroups=new Map();
    mapQuestions.forEach(q=>{
      const state=(q.targetState||"Bundesland nicht angegeben").trim();
      if(!stateGroups.has(state))stateGroups.set(state,[]);
      stateGroups.get(state).push(q);
    });
    const stateNames=[...stateGroups.keys()].sort((a,b)=>a.localeCompare(b,"de"));
    stateNames.forEach(stateName=>{
      const stateQuestions=stateGroups.get(stateName);
      const stateSection=document.createElement("section");stateSection.className="question-state-group";
      const stateButton=document.createElement("button");stateButton.type="button";stateButton.className="question-state-heading";
      const stateTitle=document.createElement("span");stateTitle.textContent=stateName;
      const stateCount=document.createElement("span");stateCount.className="question-category-count";
      stateCount.textContent=`${stateQuestions.length} ${stateQuestions.length===1?"Frage":"Fragen"}`;
      const stateIndicator=document.createElement("span");stateIndicator.className="question-category-indicator";stateIndicator.textContent="+";
      stateButton.append(stateTitle,stateCount,stateIndicator);
      const stateContent=document.createElement("div");stateContent.className="question-state-questions";stateContent.hidden=true;
      stateButton.setAttribute("aria-expanded","false");
      stateButton.onclick=()=>{
        const open=stateContent.hidden;stateContent.hidden=!open;
        stateButton.setAttribute("aria-expanded",open?"true":"false");
        stateIndicator.textContent=open?"−":"+";
      };
      stateQuestions.forEach(q=>stateContent.append(createQuestionCard(q)));
      stateSection.append(stateButton,stateContent);questionList.append(stateSection);
    });
    otherQuestions.forEach(q=>questionList.append(createQuestionCard(q)));
    list.append(group);
  });
  if(!renderedCount){
    const p=document.createElement("p");p.className="empty-state";
    p.textContent="Noch keine passenden Fragen gespeichert.";list.append(p);
  }
}
async function loadQuestionStore(){try{questionStore=await questionApi("/api/master/questions");await loadQuestionTargetLocations();renderQuestionStore();if(typeof renderCityList==="function" && cityLocations.length)renderCityList();syncQuestionTypeFields();}catch(e){setQuestionMessage(e.message,"error");}}
function resetQuestionForm(){selectedQuestionImageData="";$("questionPicturePreview").classList.add("hidden");$("pictureUploadInfo").textContent="Das Bild wird zusammen mit der Frage in der Google-Drive-Fragenbibliothek gespeichert.";$("questionForm").reset();$("editingQuestionId").value="";$("questionFormTitle").textContent="Neue Frage anlegen";renderMapTargetCities();syncQuestionTypeFields();setQuestionMessage("");}
async function editQuestion(q){$("editingQuestionId").value=q.id;$("questionText").value=q.text;$("questionType").value=q.type;$("questionCategory").value=q.category;$("questionOptions").value=(q.options||[]).join("\n");$("questionAnswer").value=q.answer||"";syncQuestionTypeFields();if(q.type==="picture"&&q.imageData){$("questionPicturePreview").src=q.imageData;$("questionPicturePreview").classList.remove("hidden");$("pictureUploadInfo").textContent="Gespeichertes Bild vorhanden. Du kannst es ersetzen.";}if(q.type==="map"){await loadQuestionTargetLocations();$("mapTargetState").value=q.targetState||"";renderMapTargetCities(q.targetLocationId||"");}$("questionFormTitle").textContent="Frage bearbeiten";$("questionForm").scrollIntoView({behavior:"smooth",block:"start"});}
async function deleteQuestion(q){if(!confirm(`Frage wirklich löschen?\n\n${q.text}`))return;try{questionStore=await questionApi(`/api/master/questions/${encodeURIComponent(q.id)}`,{method:"DELETE"});renderQuestionStore();renderMapTargetCities();if(typeof renderCityList==="function" && cityLocations.length)renderCityList();}catch(e){alert(e.message);}}
$("newQuestion").onclick=resetQuestionForm;$("cancelQuestionEdit").onclick=resetQuestionForm;
$("questionSearch").oninput=renderQuestionStore;$("questionCategoryFilter").onchange=renderQuestionStore;
$("questionType").onchange=()=>{syncQuestionTypeFields();if($("questionType").value==="map")loadQuestionTargetLocations();};
let selectedQuestionImageData = "";
$("questionPictureFile").onchange = () => {
  const file = $("questionPictureFile").files?.[0];
  selectedQuestionImageData = "";
  if (!file) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 4 * 1024 * 1024) {
    setQuestionMessage("Bitte PNG, JPG oder WebP bis maximal 4 MB auswählen.", "error");
    $("questionPictureFile").value = ""; return;
  }
  const reader = new FileReader();
  reader.onload = () => { selectedQuestionImageData = String(reader.result || ""); $("questionPicturePreview").src = selectedQuestionImageData; $("questionPicturePreview").classList.remove("hidden"); $("pictureUploadInfo").textContent = `${file.name} · ${(file.size/1024/1024).toFixed(2)} MB · wird in Google Drive gespeichert`; };
  reader.onerror = () => setQuestionMessage("Das Bild konnte nicht gelesen werden.", "error");
  reader.readAsDataURL(file);
};
$("mapTargetState").onchange=()=>renderMapTargetCities();
$("questionForm").onsubmit=async event=>{event.preventDefault();const id=$("editingQuestionId").value;const type=$("questionType").value;const existing=questionStore.questions.find(q=>q.id===id);const payload={text:$("questionText").value,type,category:$("questionCategory").value,options:$("questionOptions").value.split("\n").map(x=>x.trim()).filter(Boolean),answer:type==="map"?"":$("questionAnswer").value,targetLocationId:type==="map"?$("mapTargetCity").value:""};if(type==="picture")payload.imageData=selectedQuestionImageData||existing?.imageData||"";try{const result=await questionApi(id?`/api/master/questions/${encodeURIComponent(id)}`:"/api/master/questions",{method:id?"PUT":"POST",body:JSON.stringify(payload)});questionStore=result.store;renderQuestionStore();if(typeof renderCityList==="function" && cityLocations.length)renderCityList();resetQuestionForm();setQuestionMessage("Frage wurde gespeichert.","success");}catch(e){setQuestionMessage(e.message,"error");}};
$("categoryForm").onsubmit=async event=>{event.preventDefault();try{questionStore=await questionApi("/api/master/categories",{method:"POST",body:JSON.stringify({name:$("newCategoryName").value})});$("newCategoryName").value="";renderQuestionStore();}catch(e){alert(e.message);}};



// Städteverwaltung – V1.6.14
const cityStates = [
  "Baden-Württemberg", "Bayern", "Berlin", "Brandenburg", "Bremen", "Hamburg",
  "Hessen", "Mecklenburg-Vorpommern", "Niedersachsen", "Nordrhein-Westfalen",
  "Rheinland-Pfalz", "Saarland", "Sachsen", "Sachsen-Anhalt", "Schleswig-Holstein", "Thüringen"
];
let cityLocations = [];
let cityMap = null;
let cityMarker = null;
let selectedCityPoint = null;
let stateOverviewMap = null;
let stateOverviewMarkers = null;
let activeOverviewState = null;

const stateMapCenters = {
  "Baden-Württemberg":[48.55,9.0],"Bayern":[48.95,11.4],"Berlin":[52.52,13.405],
  "Brandenburg":[52.4,13.1],"Bremen":[53.08,8.8],"Hamburg":[53.55,10.0],
  "Hessen":[50.65,9.0],"Mecklenburg-Vorpommern":[53.7,12.5],
  "Niedersachsen":[52.8,9.3],"Nordrhein-Westfalen":[51.45,7.5],
  "Rheinland-Pfalz":[49.9,7.3],"Saarland":[49.38,6.9],"Sachsen":[51.0,13.4],
  "Sachsen-Anhalt":[51.95,11.7],"Schleswig-Holstein":[54.2,9.8],"Thüringen":[50.9,11.0]
};

function cityMessage(message, kind="") {
  const el = $("cityMessage");
  if (!el) return;
  el.textContent = message;
  el.className = "message" + (kind ? ` question-message-${kind}` : "");
}
function setCityPoint(lat, lng) {
  selectedCityPoint = { lat: Number(lat), lng: Number(lng) };
  if (cityMap) {
    if (cityMarker) cityMarker.setLatLng([lat, lng]);
    else cityMarker = L.marker([lat, lng]).addTo(cityMap);
    cityMap.setView([lat, lng], Math.max(cityMap.getZoom(), 10));
  }
  $("cityCoordinates").textContent = `Kartenpunkt ausgewählt: ${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`;
}
function initCityMap() {
  const el = $("cityMap");
  if (!el || el.offsetWidth === 0 || typeof L === "undefined") return;
  if (!cityMap) {
    cityMap = L.map(el).setView([51.1, 10.4], 6);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(cityMap);
    cityMap.on("click", event => setCityPoint(event.latlng.lat, event.latlng.lng));
  }
  setTimeout(() => cityMap.invalidateSize(), 100);
}
async function loadCityStore() {
  try {
    const data = await questionApi("/api/master/locations");
    cityLocations = data.locations || [];
    const state = $("cityState"), listState = $("cityListState");
    const previous = state.value, previousList = listState.value;
    state.innerHTML = ""; listState.innerHTML = "";
    cityStates.forEach(name => {
      const a = document.createElement("option"); a.value = name; a.textContent = name; state.append(a);
      const b = document.createElement("option"); b.value = name; b.textContent = name; listState.append(b);
    });
    if (cityStates.includes(previous)) state.value = previous;
    if (cityStates.includes(previousList)) listState.value = previousList;
    renderCityList();
    showStateOverviewMap(listState.value || "Hessen");
  } catch (error) {
    $("cityList").textContent = error.message;
    cityMessage(error.message, "error");
  }
}
function initStateOverviewMap() {
  const el = $("stateOverviewMap");
  if (!el || el.offsetWidth === 0 || typeof L === "undefined") return;
  if (!stateOverviewMap) {
    stateOverviewMap = L.map(el).setView([51.1, 10.4], 6);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(stateOverviewMap);
    stateOverviewMarkers = L.featureGroup().addTo(stateOverviewMap);
  }
  setTimeout(() => stateOverviewMap.invalidateSize(), 120);
}
function showStateOverviewMap(state) {
  activeOverviewState = state;
  initStateOverviewMap();
  if (!stateOverviewMap || !stateOverviewMarkers) return;
  stateOverviewMarkers.clearLayers();
  const matches = cityLocations.filter(item => item.state === state &&
    Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)));
  matches.forEach(item => {
    const marker = L.marker([Number(item.lat), Number(item.lng)]);
    marker.bindPopup(`<strong>${escapeHtml(item.name)}</strong>`);
    stateOverviewMarkers.addLayer(marker);
  });
  $("stateMapTitle").textContent = `Karte: ${state}`;
  $("stateMapDescription").textContent = matches.length
    ? `${matches.length} gespeicherte ${matches.length === 1 ? "Stadt oder Gemeinde" : "Städte und Gemeinden"} – Markierung anklicken, um den Ortsnamen zu sehen.`
    : `Für ${state} sind noch keine Standorte gespeichert.`;
  const center = stateMapCenters[state] || [51.1, 10.4];
  if (matches.length === 1) {
    stateOverviewMap.setView([Number(matches[0].lat), Number(matches[0].lng)], 10);
  } else if (matches.length > 1) {
    stateOverviewMap.fitBounds(stateOverviewMarkers.getBounds().pad(0.18), { maxZoom: 9 });
  } else {
    stateOverviewMap.setView(center, state === "Berlin" || state === "Bremen" || state === "Hamburg" ? 10 : 7);
  }
  setTimeout(() => stateOverviewMap.invalidateSize(), 150);
}
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
}
function renderStateOverview() {
  const body = $("stateOverviewBody");
  if (!body) return;
  body.innerHTML = "";
  const counts = new Map(cityStates.map(name => [name, 0]));
  cityLocations.forEach(item => {
    if (counts.has(item.state)) counts.set(item.state, counts.get(item.state) + 1);
  });
  let total = 0;
  cityStates.forEach(name => {
    const count = counts.get(name) || 0;
    total += count;
    const row = document.createElement("tr");
    row.className = "state-overview-row";
    const stateCell = document.createElement("td");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "state-overview-link";
    open.textContent = name;
    open.setAttribute("aria-label", `${name}: ${count} Orte anzeigen`);
    open.addEventListener("click", () => {
      $("cityListState").value = name;
      renderCityList();
      showStateOverviewMap(name);
    });
    stateCell.append(open);
    const countCell = document.createElement("td");
    countCell.className = "state-overview-count";
    countCell.textContent = String(count);
    row.append(stateCell, countCell);
    body.append(row);
  });
  $("stateOverviewTotal").textContent = String(total);
  $("cityGrandTotal").textContent = `${total} ${total === 1 ? "Ort" : "Orte"} gesamt`;
}
function renderCityList() {
  renderStateOverview();
  const selected = $("cityListState").value;
  if (activeOverviewState === selected) showStateOverviewMap(selected);
  const list = $("cityList");
  list.innerHTML = "";
  const matches = cityLocations.filter(item => item.state === selected).sort((a,b) => a.name.localeCompare(b.name, "de"));
  $("cityCount").textContent = `${matches.length} ${matches.length === 1 ? "Ort" : "Orte"} in ${selected}`;
  if (!matches.length) {
    const empty = document.createElement("p"); empty.className = "empty-state"; empty.textContent = "In diesem Bundesland sind noch keine Orte gespeichert."; list.append(empty); return;
  }
  matches.forEach(item => {
    const row = document.createElement("article"); row.className = "city-item";
    const details = document.createElement("div");
    const name = document.createElement("strong");
    const hasQuestion = (questionStore.questions || []).some(q => q.type === "map" && String(q.targetLocationId) === String(item.id));
    name.textContent = `${hasQuestion ? "✓ " : "○ "}${item.name}${hasQuestion ? " – Frage vorhanden" : " – noch keine Frage"}`;
    name.classList.toggle("city-has-question", hasQuestion);
    const coords = document.createElement("small"); coords.textContent = `${Number(item.lat).toFixed(4)}, ${Number(item.lng).toFixed(4)}`;
    details.append(name, coords);
    const actions = document.createElement("div"); actions.className = "city-item-actions";
    const show = document.createElement("button"); show.type = "button"; show.textContent = "Karte"; show.onclick = () => {
      setTimeout(initCityMap, 50);
      document.querySelector('[data-view="cities"]').click();
      setTimeout(() => { if (cityMap) { cityMap.setView([item.lat, item.lng], 12); setCityPoint(item.lat, item.lng); } }, 180);
    };
    const del = document.createElement("button"); del.type = "button"; del.className = "delete-question"; del.textContent = "Löschen";
    del.onclick = async () => {
      if (!confirm(`${item.name} wirklich aus ${item.state} löschen?`)) return;
      try {
        const data = await questionApi(`/api/master/locations/${encodeURIComponent(item.id)}`, { method: "DELETE" });
        cityLocations = data.locations || []; renderCityList();
      } catch (error) { alert(error.message); }
    };
    actions.append(show, del); row.append(details, actions); list.append(row);
  });
}
$("cityListState").addEventListener("change", renderCityList);
$("citySearchButton").addEventListener("click", async () => {
  const query = $("citySearch").value.trim() || $("cityName").value.trim();
  if (!query) { cityMessage("Bitte zuerst einen Ortsnamen eingeben.", "error"); return; }
  const state = $("cityState").value;
  const search = `${query}, ${state}, Deutschland`;
  const results = $("citySearchResults");
  results.textContent = "Suche läuft …";
  cityMessage("");
  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=de&q=${encodeURIComponent(search)}`, { headers: { "Accept": "application/json" } });
    if (!response.ok) throw new Error("Kartensuche momentan nicht erreichbar.");
    const found = await response.json();
    results.innerHTML = "";
    if (!found.length) { results.textContent = "Kein Treffer gefunden. Du kannst den Kartenpunkt auch direkt anklicken."; return; }
    found.forEach(result => {
      const button = document.createElement("button"); button.type = "button"; button.className = "city-search-result";
      button.textContent = result.display_name;
      button.onclick = () => {
        if (!$("cityName").value.trim()) $("cityName").value = query;
        setCityPoint(Number(result.lat), Number(result.lon));
        results.innerHTML = "";
      };
      results.append(button);
    });
  } catch (error) { results.textContent = error.message; }
});
$("cityForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!selectedCityPoint) { cityMessage("Bitte zuerst den Kartenpunkt auswählen.", "error"); return; }
  const payload = { state: $("cityState").value, name: $("cityName").value.trim(), lat: selectedCityPoint.lat, lng: selectedCityPoint.lng };
  try {
    const data = await questionApi("/api/master/locations", { method: "POST", body: JSON.stringify(payload) });
    cityLocations = data.locations || [];
    $("cityListState").value = payload.state;
    $("cityName").value = ""; $("citySearch").value = "";
    $("citySearchResults").innerHTML = "";
    selectedCityPoint = null;
    if (cityMarker) { cityMap.removeLayer(cityMarker); cityMarker = null; }
    $("cityCoordinates").textContent = "Noch kein Kartenpunkt ausgewählt.";
    renderCityList();
    cityMessage(`${payload.name} wurde gespeichert. Die Fragenbibliothek bleibt erhalten (${data.questionCount} Fragen).`, "success");
  } catch (error) { cityMessage(error.message, "error"); }
});


// V1.6.35 – Quizabendname bleibt beim Bearbeiten erhalten
let quizPlans = [];
let quizQuestions = [];
let activeQuizPlanId = "";
let activeQuizRoundId = "";
function quizPlanMessage(message, kind="") {
  const el=$("quizPlanMessage"); if(el){el.textContent=message;el.className="message"+(kind?` question-message-${kind}`:"");}
}
function activeQuizPlan(){return quizPlans.find(p=>p.id===activeQuizPlanId)||null;}
function activeQuizRound(){const p=activeQuizPlan();return p?.rounds.find(r=>r.id===activeQuizRoundId)||null;}
function renderQuizPlanSelect(){
  const select=$("quizPlanSelect");select.innerHTML='<option value="">Quizabend auswählen …</option>';
  quizPlans.forEach(plan=>{const o=document.createElement("option");o.value=plan.id;o.textContent=plan.name;select.append(o);});
  select.value=activeQuizPlanId;
  $("shuffleQuizAnswers").checked=Boolean(activeQuizPlan()?.shuffleAnswers);
}
// Den Namen sofort im aktiven Datensatz halten, nicht erst beim Speichern.
$("quizPlanName").addEventListener("input",()=>{
  const plan=activeQuizPlan();
  if(!plan)return;
  plan.name=$("quizPlanName").value.trim();
  const option=[...$("quizPlanSelect").options].find(o=>o.value===activeQuizPlanId);
  if(option)option.textContent=plan.name||"(ohne Namen)";
});
function renderRoundQuestionPicker(){
  const category=$("roundQuestionCategory"), question=$("roundQuestionSelect"), stateSelect=$("roundQuestionState");
  const old=category.value, oldState=stateSelect.value;
  const states=["Baden-Württemberg","Bayern","Berlin","Brandenburg","Bremen","Hamburg","Hessen","Mecklenburg-Vorpommern","Niedersachsen","Nordrhein-Westfalen","Rheinland-Pfalz","Saarland","Sachsen","Sachsen-Anhalt","Schleswig-Holstein","Thüringen"];
  stateSelect.innerHTML='<option value="">Alle Bundesländer</option>';
  states.forEach(name=>{const o=document.createElement("option");o.value=name;o.textContent=name;stateSelect.append(o);});
  stateSelect.value=states.includes(oldState)?oldState:"";
  category.innerHTML='<option value="">Alle Kategorien</option>';
  [...new Set(quizQuestions.map(q=>q.category))].sort((a,b)=>a.localeCompare(b,"de")).forEach(name=>{const o=document.createElement("option");o.value=name;o.textContent=name;category.append(o);});
  category.value=old;
  const round=activeQuizRound();question.innerHTML="";
  if(!round){question.innerHTML='<option value="">Zuerst eine Runde auswählen …</option>';return;}
  const existing=new Set(round.questionIds);
  const selectedState=stateSelect.value;
  const locations=questionStore.locations||cityLocations||[];
  const available=quizQuestions.filter(q=>{
    if(existing.has(q.id)|| (category.value&&q.category!==category.value)) return false;
    if(!selectedState) return true;
    if(q.type!=="map") return false;
    const location=locations.find(item=>String(item.id)===String(q.targetLocationId));
    return location?.state===selectedState || q.targetState===selectedState;
  });
  question.innerHTML='<option value="">Frage auswählen …</option>';
  available.forEach(q=>{const o=document.createElement("option");o.value=q.id;o.textContent=`${q.category} · ${q.text}`;question.append(o);});
}
function renderQuizRounds(){
  const plan=activeQuizPlan(), list=$("quizRoundList");
  list.innerHTML="";
  if(!plan){list.innerHTML='<p class="empty-state">Erstelle oder wähle zuerst einen Quizabend.</p>';renderRoundQuestionPicker();return;}
  if(!plan.rounds.length)list.innerHTML='<p class="empty-state">Noch keine Runden angelegt.</p>';
  plan.rounds.forEach((round,index)=>{
    const card=document.createElement("section");card.className="quiz-round-card";
    const head=document.createElement("div");head.className="quiz-round-card-head";
    const title=document.createElement("strong");title.textContent=round.name;
    const count=document.createElement("span");count.className="question-category-count";count.textContent=`${round.questionIds.length} Fragen`;
    const controls=document.createElement("div");controls.className="question-item-actions";
    const choose=document.createElement("button");choose.textContent=activeQuizRoundId===round.id?"Ausgewählt":"Runde wählen";choose.onclick=()=>{activeQuizRoundId=round.id;renderQuizRounds();};
    const up=document.createElement("button");up.textContent="↑";up.disabled=index===0;up.onclick=()=>{[plan.rounds[index-1],plan.rounds[index]]=[plan.rounds[index],plan.rounds[index-1]];renderQuizRounds();};
    const down=document.createElement("button");down.textContent="↓";down.disabled=index===plan.rounds.length-1;down.onclick=()=>{[plan.rounds[index+1],plan.rounds[index]]=[plan.rounds[index],plan.rounds[index+1]];renderQuizRounds();};
    const rename=document.createElement("button");rename.textContent="Umbenennen";rename.onclick=()=>{const name=prompt("Neuer Rundenname:",round.name);if(name&&name.trim()){round.name=name.trim().slice(0,60);renderQuizRounds();}};
    const remove=document.createElement("button");remove.textContent="Löschen";remove.className="delete-question";remove.onclick=()=>{if(!confirm(`Runde „${round.name}“ löschen?`))return;plan.rounds=plan.rounds.filter(x=>x.id!==round.id);if(activeQuizRoundId===round.id)activeQuizRoundId="";renderQuizRounds();};
    controls.append(choose,up,down,rename,remove);head.append(title,count,controls);card.append(head);
    const categoryWrap=document.createElement("label");
    categoryWrap.className="round-announcement-field";
    categoryWrap.textContent="Überkategorie / Rundenankündigung";
    const categoryInput=document.createElement("input");
    categoryInput.type="text";categoryInput.maxLength=60;
    categoryInput.placeholder="z. B. Allgemeinwissen";
    categoryInput.value=round.category||"";
    categoryInput.setAttribute("aria-label",`Überkategorie für ${round.name}`);
    categoryInput.addEventListener("input",()=>{round.category=categoryInput.value;});
    categoryWrap.append(categoryInput);card.append(categoryWrap);
    if(activeQuizRoundId===round.id)card.classList.add("is-selected");
    round.questionIds.forEach((id,qIndex)=>{
      const q=quizQuestions.find(x=>x.id===id);if(!q)return;
      const row=document.createElement("div");row.className="quiz-round-question";
      const isPractice=round.practiceQuestionId===id;
      const text=document.createElement("span");text.textContent=`${qIndex+1}. ${q.text}${isPractice?"  ·  ÜBUNGSFRAGE":""}`;
      const actions=document.createElement("div");actions.className="question-item-actions";
      const qUp=document.createElement("button");qUp.textContent="↑";qUp.disabled=qIndex===0||(qIndex===1&&round.practiceQuestionId===round.questionIds[0]);qUp.onclick=()=>{[round.questionIds[qIndex-1],round.questionIds[qIndex]]=[round.questionIds[qIndex],round.questionIds[qIndex-1]];renderQuizRounds();};
      const qDown=document.createElement("button");qDown.textContent="↓";qDown.disabled=qIndex===round.questionIds.length-1||isPractice;qDown.onclick=()=>{[round.questionIds[qIndex+1],round.questionIds[qIndex]]=[round.questionIds[qIndex],round.questionIds[qIndex+1]];renderQuizRounds();};
      const practice=document.createElement("button");practice.textContent=isPractice?"Übungsfrage ✓":"Als Übungsfrage";practice.className=isPractice?"secondary":"";practice.onclick=()=>{round.practiceQuestionId=isPractice?"":id;if(!isPractice){round.questionIds=[id,...round.questionIds.filter(x=>x!==id)];}renderQuizRounds();};
      const del=document.createElement("button");del.textContent="Entfernen";del.className="delete-question";del.onclick=()=>{round.questionIds=round.questionIds.filter(x=>x!==id);if(round.practiceQuestionId===id)round.practiceQuestionId="";renderQuizRounds();};
      actions.append(practice,qUp,qDown,del);row.append(text,actions);card.append(row);
    });
    list.append(card);
  });
  renderRoundQuestionPicker();
}
async function loadQuizPlans(){
  try{
    const data=await questionApi("/api/master/quiz-plans");
    quizPlans=data.quizPlans||[];quizQuestions=data.questions||[];
    activeQuizPlanId=quizPlans[0]?.id||"";activeQuizRoundId=activeQuizPlan()?.rounds[0]?.id||"";
    $("quizPlanName").value=activeQuizPlan()?.name||"";$("shuffleQuizAnswers").checked=Boolean(activeQuizPlan()?.shuffleAnswers);
    renderQuizPlanSelect();renderQuizRounds();quizPlanMessage("");
  }catch(e){quizPlanMessage(e.message,"error");}
}
$("newQuizPlan").onclick=()=>{
  const plan={id:crypto.randomUUID(),name:"Neuer Quizabend",shuffleAnswers:false,rounds:[]};
  quizPlans.push(plan);activeQuizPlanId=plan.id;activeQuizRoundId="";
  $("quizPlanName").value=plan.name;renderQuizPlanSelect();renderQuizRounds();$("quizPlanName").focus();$("quizPlanName").select();
};
$("quizPlanSelect").onchange=()=>{activeQuizPlanId=$("quizPlanSelect").value;activeQuizRoundId=activeQuizPlan()?.rounds[0]?.id||"";$("quizPlanName").value=activeQuizPlan()?.name||"";$("shuffleQuizAnswers").checked=Boolean(activeQuizPlan()?.shuffleAnswers);renderQuizRounds();};
$("shuffleQuizAnswers").onchange=()=>{const plan=activeQuizPlan();if(plan)plan.shuffleAnswers=$("shuffleQuizAnswers").checked;};
$("saveQuizPlan").onclick=async()=>{
  const plan=activeQuizPlan();if(!plan){quizPlanMessage("Bitte zuerst einen Quizabend erstellen.","error");return;}
  plan.name=$("quizPlanName").value.trim();plan.shuffleAnswers=$("shuffleQuizAnswers").checked;
  if(!plan.name){quizPlanMessage("Bitte einen Namen für den Quizabend eingeben.","error");$("quizPlanName").focus();return;}
  const keepId=activeQuizPlanId;
  try{
    const data=await questionApi("/api/master/quiz-plans",{method:"POST",body:JSON.stringify({quizPlans})});
    quizPlans=data.quizPlans||[];
    activeQuizPlanId=quizPlans.some(p=>p.id===keepId)?keepId:(quizPlans[0]?.id||"");
    activeQuizRoundId=activeQuizPlan()?.rounds[0]?.id||activeQuizRoundId;
    $("quizPlanName").value=activeQuizPlan()?.name||"";
    renderQuizPlanSelect();renderQuizRounds();quizPlanMessage("Quizabend „"+activeQuizPlan()?.name+"“ wurde gespeichert.","success");
  }
  catch(e){quizPlanMessage(e.message,"error");}
};
$("deleteQuizPlan").onclick=()=>{
  if(!activeQuizPlan())return;
  if(!confirm(`Quizabend „${activeQuizPlan().name}“ löschen?`))return;
  quizPlans=quizPlans.filter(p=>p.id!==activeQuizPlanId);activeQuizPlanId=quizPlans[0]?.id||"";activeQuizRoundId=activeQuizPlan()?.rounds[0]?.id||"";$("quizPlanName").value=activeQuizPlan()?.name||"";renderQuizPlanSelect();renderQuizRounds();quizPlanMessage("Quizabend gelöscht. Bitte Änderungen speichern.","success");
};
$("addQuizRound").onclick=()=>{
  const plan=activeQuizPlan(),name=$("newRoundName").value.trim();
  if(!plan){quizPlanMessage("Bitte zuerst einen Quizabend erstellen.","error");return;}
  if(!name){quizPlanMessage("Bitte einen Namen für die Runde eingeben.","error");return;}
  const round={id:crypto.randomUUID(),name:name.slice(0,60),category:"",questionIds:[],practiceQuestionId:""};plan.rounds.push(round);activeQuizRoundId=round.id;$("newRoundName").value="";renderQuizRounds();
};
$("roundQuestionCategory").onchange=renderRoundQuestionPicker;
$("roundQuestionState").onchange=renderRoundQuestionPicker;
$("addQuestionToRound").onclick=()=>{
  const round=activeQuizRound(),id=$("roundQuestionSelect").value;
  if(!round){quizPlanMessage("Bitte zuerst eine Runde auswählen.","error");return;}
  if(!id){quizPlanMessage("Bitte eine Frage auswählen.","error");return;}
  if(!round.questionIds.includes(id))round.questionIds.push(id);
  renderQuizRounds();quizPlanMessage("Frage zur Runde hinzugefügt. Quizabend anschließend speichern.","success");
};

const inviteMatch = location.pathname.match(/^\/join\/([A-Z0-9]+)/i);
if (inviteMatch) { show("join"); $("roomCode").value = inviteMatch[1].toUpperCase(); }

fetch("/api/master/status").then(response => response.json()).then(data => {
  if (data.loggedIn) {
    $("loginBox").classList.add("hidden");
    $("masterBox").classList.remove("hidden");
    $("masterDashboard").classList.remove("hidden");
    $("logoutBeforeRoom").classList.remove("hidden");
    $("dashCode").textContent = "Noch kein Raum";
    $("dashCount").textContent = "0 / 20";
    $("dashInvite").textContent = "Noch kein Einladungslink vorhanden";
    $("dashInvite").removeAttribute("href");
  }
}).catch(() => {});


// V1.6.9 – Google-Drive-Datensicherung
async function refreshDriveStatus(){
  const statusEl=$("driveStatus"); if(!statusEl) return;
  try{
    const data=await questionApi("/api/master/drive/status");
    statusEl.textContent=data.status + (data.lastSync ? " · " + new Date(data.lastSync).toLocaleString("de-DE") : "");
    statusEl.classList.toggle("is-connected",!!data.reachable);
    if(data.error) { setDriveMessage(data.error,"error"); }
    else if(data.reachable) { setDriveMessage(data.libraryExists ? "Google Drive ist erreichbar. Eine Fragenbibliothek ist bereits vorhanden." : "Google Drive ist erreichbar. Es ist noch keine Fragenbibliothek gespeichert.","success"); }
  }catch(e){
    statusEl.textContent="Verbindungsprüfung fehlgeschlagen";
    statusEl.classList.remove("is-connected");
    setDriveMessage(e.message,"error");
  }
}
function setDriveMessage(message,kind="success"){
  const el=$("driveMessage"); if(!el)return;
  el.textContent=message; el.className=`message question-message-${kind}`;
}
$("cityListState").onchange = () => {
  renderCityList();
  showStateOverviewMap($("cityListState").value);
};
const driveRefreshButton=$("driveRefresh");
if(driveRefreshButton) driveRefreshButton.onclick=refreshDriveStatus;
const driveBackupButton=$("driveBackupNow");
if(driveBackupButton) driveBackupButton.onclick=async()=>{
  if(!confirm("Die aktuelle lokale Fragenbibliothek wird in Google Drive gespeichert. Ein vorhandener Cloud-Bestand wird dabei ersetzt. Fortfahren?")) return;
  driveBackupButton.disabled=true; driveBackupButton.textContent="Sicherung läuft …";
  try{const data=await questionApi("/api/master/drive/backup",{method:"POST",body:"{}"});setDriveMessage(`Sicherung erfolgreich: ${data.questionCount} Fragen und ${data.categoryCount} Kategorien wurden in Google Drive gespeichert.`);}
  catch(e){setDriveMessage(e.message,"error");}
  finally{driveBackupButton.disabled=false;driveBackupButton.textContent="↑ Jetzt zu Google Drive sichern";await refreshDriveStatus();}
};
const driveRestoreButton=$("driveRestoreNow");
if(driveRestoreButton) driveRestoreButton.onclick=async()=>{
  if(!confirm("Achtung: Der lokale Fragenbestand wird durch den Stand aus Google Drive ersetzt. Vorherige lokale Änderungen können dadurch verloren gehen. Hast du eine aktuelle Sicherung? Fortfahren?")) return;
  driveRestoreButton.disabled=true; driveRestoreButton.textContent="Lade …";
  try{const data=await questionApi("/api/master/drive/restore",{method:"POST",body:"{}"});questionStore=data.store;renderQuestionStore();setDriveMessage(`Wiederherstellung erfolgreich: ${data.questionCount} Fragen wurden aus Google Drive geladen.`);}
  catch(e){setDriveMessage(e.message,"error");}
  finally{driveRestoreButton.disabled=false;driveRestoreButton.textContent="↓ Aus Google Drive laden";await refreshDriveStatus();}
};
const originalLoadQuestionStore=loadQuestionStore;
loadQuestionStore=async function(){await originalLoadQuestionStore();await refreshDriveStatus();};
