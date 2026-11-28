const $ = id => document.getElementById(id);
const socket = io();

let code = "";
let role = "";
let currentPlayerName = "";
let latestRoom = null;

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
    name.textContent = player.name;
    const state = document.createElement("span");
    state.className = `player-state ${player.connected ? "online-text" : "offline-text"}`;
    state.textContent = player.connected ? "Online" : "Offline";
    li.append(status, avatar, name, state);
    if (isMaster) {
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

function updatePlayerLobby(room) {
  latestRoom = room;
  const count = `${room.players.length} / ${room.maxPlayers}`;
  $("playerCount").textContent = count;
  $("infoCount").textContent = count;
  $("playerRoomCode").textContent = room.code;
  $("infoCode").textContent = room.code;
  renderPlayers(room.players, $("playerList"));
  $("emptyPlayers").classList.toggle("hidden", room.players.length > 0);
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

$("logout").onclick = async () => {
  await fetch("/api/master/logout", { method: "POST" });
  $("masterBox").classList.add("hidden");
  $("loginBox").classList.remove("hidden");
  $("password").value = "";
};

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
  $("count").textContent = `0 von ${data.room.maxPlayers} Spielern`;
  renderPlayers([], $("hostPlayers"), true);
  socket.emit("host:join", { code }, result => { if (result?.error) alert(result.error); });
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
  if (role === "host") {
    $("count").textContent = `${room.players.length} von ${room.maxPlayers} Spielern`;
    renderPlayers(room.players, $("hostPlayers"), true);
  } else if (role === "player") {
    updatePlayerLobby(room);
  }
});

socket.on("player:removed", data => {
  $("playerLobby").classList.add("hidden");
  $("joinForm").classList.remove("hidden");
  setMessage("joinMsg", data?.message || "Du wurdest aus der Lobby entfernt.");
  role = ""; code = ""; currentPlayerName = "";
});

const inviteMatch = location.pathname.match(/^\/join\/([A-Z0-9]+)/i);
if (inviteMatch) { show("join"); $("roomCode").value = inviteMatch[1].toUpperCase(); }

fetch("/api/master/status").then(response => response.json()).then(data => {
  if (data.loggedIn) {
    $("loginBox").classList.add("hidden");
    $("masterBox").classList.remove("hidden");
  }
}).catch(() => {});
