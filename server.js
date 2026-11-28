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

console.log(
  "Master-Passwort geladen:",
  Boolean(PASSWORD),
  "Länge:",
  PASSWORD?.length || 0
);

app.use(express.json());

const sessions = session({
  secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 28800000
  }
});

app.use(sessions);
io.engine.use(sessions);
app.use(express.static("public"));

const rooms = new Map();
const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function code() {
  let c;
  do {
    c = Array.from(
      { length: 6 },
      () => chars[Math.floor(Math.random() * chars.length)]
    ).join("");
  } while (rooms.has(c));
  return c;
}

function view(r) {
  return {
    code: r.code,
    maxPlayers: r.maxPlayers,
    players: [...r.players.values()].map(p => ({
      name: p.name,
      connected: p.connected
    }))
  };
}

function master(req, res, next) {
  if (req.session?.isMaster) return next();
  res.status(401).json({ error: "Bitte zuerst als Master anmelden." });
}

app.post("/api/master/login", (req, res) => {
  if (!PASSWORD) {
    return res.status(500).json({
      error: "Master-Passwort ist nicht konfiguriert."
    });
  }

  if (String(req.body?.password || "") !== PASSWORD) {
    return res.status(401).json({
      error: "Passwort nicht korrekt."
    });
  }

  req.session.isMaster = true;

  req.session.save(err => {
    if (err) {
      return res.status(500).json({
        error: "Sitzung konnte nicht gespeichert werden."
      });
    }

    res.json({ ok: true });
  });
});

app.post("/api/master/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/master/status", (req, res) => {
  res.json({ loggedIn: !!req.session?.isMaster });
});

app.post("/api/rooms", master, (req, res) => {
  const max = Math.max(
    1,
    Math.min(20, parseInt(req.body?.maxPlayers, 10) || 20)
  );

  const c = code();
  const r = {
    code: c,
    maxPlayers: max,
    players: new Map()
  };

  rooms.set(c, r);

  res.json({
    room: view(r),
    inviteUrl: `${req.protocol}://${req.get("host")}/join/${c}`
  });
});

app.get("/api/rooms/:code", (req, res) => {
  const r = rooms.get(req.params.code.toUpperCase());

  if (!r) {
    return res.status(404).json({ error: "Lobby nicht gefunden." });
  }

  res.json({ room: view(r) });
});

app.get("/join/:code", (req, res) => {
  if (!rooms.has(req.params.code.toUpperCase())) {
    return res.status(404).sendFile(
      process.cwd() + "/public/not-found.html"
    );
  }

  res.sendFile(process.cwd() + "/public/index.html");
});

io.on("connection", s => {
  const sess = s.request.session;

  s.on("host:join", ({ code: c } = {}, cb = () => {}) => {
    if (!sess?.isMaster) {
      return cb({ error: "Master-Anmeldung erforderlich." });
    }

    const r = rooms.get(String(c || "").toUpperCase());

    if (!r) return cb({ error: "Lobby nicht gefunden." });

    s.join(r.code);
    s.data.hostCode = r.code;

    cb({ ok: true, room: view(r) });
    io.to(r.code).emit("room:update", view(r));
  });

  s.on("player:join", ({ code: c, name } = {}, cb = () => {}) => {
    c = String(c || "").toUpperCase().trim();
    name = String(name || "").trim().replace(/\s+/g, " ");

    const r = rooms.get(c);

    if (!r) {
      return cb({ error: "Spielcode oder Einladungslink ungültig." });
    }

    if (name.length < 2 || name.length > 20) {
      return cb({ error: "Name muss 2 bis 20 Zeichen lang sein." });
    }
const existing = [...r.players.entries()].find(
  ([id, p]) =>
    p.name.toLocaleLowerCase("de-DE") === name.toLocaleLowerCase("de-DE")
);

if (existing) {
  const [existingId, player] = existing;

  if (player.connected) {
    return cb({ error: "Name in dieser Lobby bereits vergeben." });
  }

  player.connected = true;
  player.socketId = s.id;

  s.data.roomCode = c;
  s.data.playerId = existingId;
  s.join(c);

  cb({ ok: true, room: view(r), reconnected: true });
  io.to(c).emit("room:update", view(r));
  return;
}

    if (r.players.size >= r.maxPlayers) {
      return cb({ error: "Lobby ist voll." });
    }

    const id = crypto.randomUUID();

    r.players.set(id, {
      name,
      connected: true,
      socketId: s.id
    });

    s.data.roomCode = c;
    s.data.playerId = id;
    s.join(c);

    cb({ ok: true, room: view(r) });
    io.to(c).emit("room:update", view(r));
  });

  s.on("disconnect", () => {
    const r = rooms.get(s.data.roomCode);
    const p = r?.players.get(s.data.playerId);

    if (p) {
      p.connected = false;
      io.to(r.code).emit("room:update", view(r));
    }
  });
});

server.listen(PORT, () => {
  console.log(`Nordic Quiz Arena läuft auf Port ${PORT}`);
});
