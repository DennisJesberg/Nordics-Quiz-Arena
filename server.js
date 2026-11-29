const express = require("express");
const http = require("http");
const session = require("express-session");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.set("trust proxy", 1);

const PORT = process.env.PORT || 3000;
const PASSWORD = process.env.MASTER_PASSWORD;

if (!PASSWORD) {
  console.error("FEHLER: MASTER_PASSWORD ist in Render nicht gesetzt.");
}

app.use(express.json());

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

function roomView(room) {
  return {
    code: room.code,
    maxPlayers: room.maxPlayers,
    settings: room.settings || { masterPlays: true, answerTime: 20, pointsPerQuestion: 100 },
    players: [...room.players.entries()].map(([id, player]) => ({
      id,
      name: player.name,
      connected: player.connected,
      points: Number.isFinite(Number(player.points)) ? Number(player.points) : 0
    }))
  };
}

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
    maxPlayers,
    settings: { masterPlays: true, answerTime: 20, pointsPerQuestion: 100 },
    players: new Map(),
    removedNames: new Set()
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
      socketId: socket.id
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

  socket.on("host:update-settings", ({ code, settings } = {}, callback = () => {}) => {
    if (!sess?.isMaster) return callback({ error: "Master-Anmeldung erforderlich." });
    const roomCode = String(code || socket.data.hostCode || "").toUpperCase();
    const room = rooms.get(roomCode);
    if (!room) return callback({ error: "Lobby nicht gefunden." });
    const next = settings || {};
    room.settings = {
      masterPlays: next.masterPlays !== false,
      answerTime: Math.max(1, Math.min(20, parseInt(next.answerTime, 10) || 20)),
      pointsPerQuestion: Math.max(1, Math.min(1000, parseInt(next.pointsPerQuestion, 10) || 100))
    };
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

    room.removedNames.add(normalizeName(player.name));

    const playerSocket = player.socketId ? io.sockets.sockets.get(player.socketId) : null;
    if (playerSocket) {
      playerSocket.emit("player:removed", { message: "Du wurdest vom Master aus der Lobby entfernt." });
      playerSocket.leave(roomCode);
      playerSocket.disconnect(true);
    }

    room.players.delete(String(playerId));
    callback({ ok: true, room: roomView(room) });
    io.to(roomCode).emit("room:update", roomView(room));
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

server.listen(PORT, () => {
  console.log(`Nordic Quiz Arena läuft auf Port ${PORT}`);
});
