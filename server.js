const express = require("express");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "lequtadmin";
const DATA_FILE = path.join(__dirname, "data.json");
const PUBLIC_DIR = path.join(__dirname, "public");

let state = {
  playlist: [],
  current: 0,
  playback: {
    status: "paused",
    time: 0,
    updatedAt: Date.now()
  }
};

function loadState() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      state = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    }
  } catch {}
}

function saveState() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
}

function emitState() {
  io.emit("state", state);
  saveState();
}

async function getTitle(url) {
  try {
    const res = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    return data.title || url;
  } catch {
    return url;
  }
}

app.use(express.static(PUBLIC_DIR));

app.get("/", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

io.on("connection", socket => {
  socket.emit("state", state);

  socket.on("admin-login", password => {
    if (password === ADMIN_PASSWORD) {
      socket.data.admin = true;
      socket.emit("admin-ok");
    } else {
      socket.emit("admin-bad");
    }
  });

  socket.on("add-video", async url => {
    if (!socket.data.admin) return;
    const title = await getTitle(url);
    state.playlist.push({ url, title });
    emitState();
  });

  socket.on("play-index", index => {
    if (!socket.data.admin) return;
    if (index < 0 || index >= state.playlist.length) return;

    state.current = index;
    state.playback = {
      status: "playing",
      time: 0,
      updatedAt: Date.now()
    };

    emitState();
  });

  socket.on("playback", playback => {
    if (!socket.data.admin) return;

    state.playback = {
      status: playback.status,
      time: Number(playback.time) || 0,
      updatedAt: Date.now()
    };

    emitState();
  });

  socket.on("next", () => {
    if (!socket.data.admin || !state.playlist.length) return;

    state.current = (state.current + 1) % state.playlist.length;
    state.playback = {
      status: "playing",
      time: 0,
      updatedAt: Date.now()
    };

    emitState();
  });

  socket.on("remove", index => {
    if (!socket.data.admin) return;

    state.playlist.splice(index, 1);

    if (state.current >= state.playlist.length) {
      state.current = 0;
    }

    emitState();
  });

  socket.on("move", ({ index, direction }) => {
    if (!socket.data.admin) return;

    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= state.playlist.length) return;

    [state.playlist[index], state.playlist[nextIndex]] =
      [state.playlist[nextIndex], state.playlist[index]];

    if (state.current === index) state.current = nextIndex;
    else if (state.current === nextIndex) state.current = index;

    emitState();
  });

  socket.on("clear", () => {
    if (!socket.data.admin) return;

    state.playlist = [];
    state.current = 0;
    state.playback = {
      status: "paused",
      time: 0,
      updatedAt: Date.now()
    };

    emitState();
  });
});

loadState();

server.listen(PORT, () => {
  console.log(`Strona działa na porcie ${PORT}`);
});