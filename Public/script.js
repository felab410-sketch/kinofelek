const socket = io();

const player = document.getElementById("player");
const input = document.getElementById("urlInput");
const playlistBox = document.getElementById("playlist");
const queueCount = document.getElementById("queueCount");

const adminLogin = document.getElementById("adminLogin");
const adminControls = document.getElementById("adminControls");
const adminPassword = document.getElementById("adminPassword");
const loginBtn = document.getElementById("loginBtn");
const logoutBtn = document.getElementById("logoutBtn");

const addBtn = document.getElementById("addBtn");
const playBtn = document.getElementById("playBtn");
const pauseBtn = document.getElementById("pauseBtn");
const nextBtn = document.getElementById("nextBtn");
const clearBtn = document.getElementById("clearBtn");
const toggleCamBtn = document.getElementById("toggleCamBtn");

const camera = document.getElementById("camera");
const cameraDrag = document.getElementById("cameraDrag");
const cameraResize = document.getElementById("cameraResize");

let playlist = [];
let current = 0;
let playback = { status: "paused", time: 0, updatedAt: Date.now() };

let isAdmin = false;
let ytPlayer = null;
let htmlVideo = null;
let loadedIndex = null;
let suppress = false;

function setAdminUI() {
  adminLogin.classList.toggle("hidden", isAdmin);
  adminControls.classList.toggle("hidden", !isAdmin);
  renderPlaylist();
}

loginBtn.onclick = () => {
  socket.emit("admin-login", adminPassword.value);
};

logoutBtn.onclick = () => {
  isAdmin = false;
  setAdminUI();
};

socket.on("admin-ok", () => {
  isAdmin = true;
  setAdminUI();
});

socket.on("admin-bad", () => {
  alert("Złe hasło.");
});

socket.on("state", newState => {
  playlist = newState.playlist || [];
  current = newState.current || 0;
  playback = newState.playback || { status: "paused", time: 0, updatedAt: Date.now() };

  renderPlaylist();

  if (loadedIndex !== current) {
    loadVideo();
  } else {
    syncPlayback();
  }
});

function syncedTime() {
  let time = Number(playback.time) || 0;

  if (playback.status === "playing") {
    time += (Date.now() - playback.updatedAt) / 1000;
  }

  return time;
}

function getVideoData(raw) {
  const url = new URL(raw);

  if (url.hostname.includes("youtube.com") && url.pathname === "/watch") {
    return { type: "youtube", id: url.searchParams.get("v") };
  }

  if (url.hostname.includes("youtu.be")) {
    return { type: "youtube", id: url.pathname.split("/").filter(Boolean)[0] };
  }

  if (url.hostname.includes("youtube.com") && url.pathname.includes("/shorts/")) {
    return { type: "youtube", id: url.pathname.split("/shorts/")[1].split("/")[0] };
  }

  if (url.hostname.includes("vimeo.com")) {
    const id = url.pathname.split("/").filter(Boolean).pop();
    return { type: "iframe", embed: `https://player.vimeo.com/video/${id}?autoplay=1` };
  }

  if (url.hostname.includes("streamable.com")) {
    const id = url.pathname.split("/").filter(Boolean).pop();
    return { type: "iframe", embed: `https://streamable.com/e/${id}?autoplay=1` };
  }

  if (url.hostname.includes("kick.com")) {
    const name = url.pathname.split("/").filter(Boolean)[0];
    return { type: "iframe", embed: `https://player.kick.com/${name}?autoplay=true&muted=true` };
  }

  if (raw.endsWith(".mp4") || raw.endsWith(".webm") || raw.endsWith(".ogg")) {
    return { type: "file", embed: raw };
  }

  return { type: "iframe", embed: raw };
}

function loadVideo() {
  if (!playlist.length) {
    loadedIndex = null;
    ytPlayer = null;
    htmlVideo = null;
    player.innerHTML = `<div class="empty">Brak filmu</div>`;
    return;
  }

  loadedIndex = current;
  ytPlayer = null;
  htmlVideo = null;

  let data;

  try {
    data = getVideoData(playlist[current].url);
  } catch {
    player.innerHTML = `<div class="empty">Niepoprawny link</div>`;
    return;
  }

  if (data.type === "youtube") {
    player.innerHTML = `<div id="ytPlayer"></div>`;

    ytPlayer = new YT.Player("ytPlayer", {
      width: "100%",
      height: "100%",
      videoId: data.id,
      playerVars: {
        autoplay: 1,
        rel: 0,
        playsinline: 1
      },
      events: {
        onReady: syncPlayback,
        onStateChange: event => {
          if (!isAdmin || suppress) return;

          if (event.data === YT.PlayerState.ENDED) {
            socket.emit("next");
          }

          if (event.data === YT.PlayerState.PLAYING) {
            socket.emit("playback", {
              status: "playing",
              time: ytPlayer.getCurrentTime()
            });
          }

          if (event.data === YT.PlayerState.PAUSED) {
            socket.emit("playback", {
              status: "paused",
              time: ytPlayer.getCurrentTime()
            });
          }
        }
      }
    });

    return;
  }

  if (data.type === "file") {
    player.innerHTML = `<video id="mainVideo" src="${data.embed}" controls></video>`;
    htmlVideo = document.getElementById("mainVideo");

    htmlVideo.onloadedmetadata = syncPlayback;

    htmlVideo.onended = () => {
      if (isAdmin) socket.emit("next");
    };

    htmlVideo.onplay = () => {
      if (!isAdmin || suppress) return;
      socket.emit("playback", {
        status: "playing",
        time: htmlVideo.currentTime
      });
    };

    htmlVideo.onpause = () => {
      if (!isAdmin || suppress) return;
      socket.emit("playback", {
        status: "paused",
        time: htmlVideo.currentTime
      });
    };

    return;
  }

  player.innerHTML = `
    <iframe
      src="${data.embed}"
      allow="autoplay; fullscreen; encrypted-media"
      allowfullscreen>
    </iframe>
  `;
}

function syncPlayback() {
  const time = syncedTime();

  suppress = true;

  if (ytPlayer && typeof ytPlayer.seekTo === "function") {
    ytPlayer.seekTo(time, true);

    if (playback.status === "playing") {
      ytPlayer.playVideo();
    } else {
      ytPlayer.pauseVideo();
    }
  }

  if (htmlVideo) {
    htmlVideo.currentTime = time;

    if (playback.status === "playing") {
      htmlVideo.play().catch(() => {});
    } else {
      htmlVideo.pause();
    }
  }

  setTimeout(() => {
    suppress = false;
  }, 700);
}

function renderPlaylist() {
  playlistBox.innerHTML = "";
  queueCount.textContent = `${playlist.length} w kolejce`;

  playlist.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "playlist-item";

    if (index === current) {
      row.classList.add("active");
    }

    const info = document.createElement("div");
    info.className = "playlist-info";

    const title = document.createElement("div");
    title.className = "playlist-title";
    title.textContent = `${index + 1}. ${item.title || item.url}`;

    const url = document.createElement("div");
    url.className = "playlist-url";
    url.textContent = item.url;

    info.appendChild(title);
    info.appendChild(url);
    row.appendChild(info);

    if (isAdmin) {
      info.style.cursor = "pointer";
      info.onclick = () => socket.emit("play-index", index);

      const actions = document.createElement("div");
      actions.className = "playlist-actions";

      const up = document.createElement("button");
      up.textContent = "↑";
      up.onclick = () => socket.emit("move", { index, direction: -1 });

      const down = document.createElement("button");
      down.textContent = "↓";
      down.onclick = () => socket.emit("move", { index, direction: 1 });

      const remove = document.createElement("button");
      remove.textContent = "Usuń";
      remove.className = "delete";
      remove.onclick = () => socket.emit("remove", index);

      actions.appendChild(up);
      actions.appendChild(down);
      actions.appendChild(remove);
      row.appendChild(actions);
    }

    playlistBox.appendChild(row);
  });
}

addBtn.onclick = () => {
  const url = input.value.trim();
  if (!url) return;

  input.value = "";
  socket.emit("add-video", url);
};

playBtn.onclick = () => {
  let time = 0;

  if (ytPlayer && typeof ytPlayer.getCurrentTime === "function") {
    time = ytPlayer.getCurrentTime();
  }

  if (htmlVideo) {
    time = htmlVideo.currentTime;
  }

  socket.emit("playback", {
    status: "playing",
    time
  });
};

pauseBtn.onclick = () => {
  let time = 0;

  if (ytPlayer && typeof ytPlayer.getCurrentTime === "function") {
    time = ytPlayer.getCurrentTime();
  }

  if (htmlVideo) {
    time = htmlVideo.currentTime;
  }

  socket.emit("playback", {
    status: "paused",
    time
  });
};

nextBtn.onclick = () => socket.emit("next");
clearBtn.onclick = () => socket.emit("clear");

toggleCamBtn.onclick = () => {
  camera.style.display = camera.style.display === "none" ? "block" : "none";
};

input.addEventListener("keydown", e => {
  if (e.key === "Enter") addBtn.click();
});

/* KAMERKA */

let camAction = null;
let startMouseX = 0;
let startMouseY = 0;
let startLeft = 0;
let startTop = 0;
let startWidth = 0;
let startHeight = 0;

cameraDrag.addEventListener("mousedown", e => {
  camAction = "drag";
  startMouseX = e.clientX;
  startMouseY = e.clientY;
  startLeft = camera.offsetLeft;
  startTop = camera.offsetTop;
  e.preventDefault();
});

cameraResize.addEventListener("mousedown", e => {
  camAction = "resize";
  startMouseX = e.clientX;
  startMouseY = e.clientY;
  startWidth = camera.offsetWidth;
  startHeight = camera.offsetHeight;
  e.preventDefault();
  e.stopPropagation();
});

document.addEventListener("mousemove", e => {
  if (!camAction) return;

  const dx = e.clientX - startMouseX;
  const dy = e.clientY - startMouseY;

  if (camAction === "drag") {
    camera.style.left = startLeft + dx + "px";
    camera.style.top = startTop + dy + "px";
  }

  if (camAction === "resize") {
    camera.style.width = Math.max(220, startWidth + dx) + "px";
    camera.style.height = Math.max(140, startHeight + dy) + "px";
  }
});

document.addEventListener("mouseup", () => {
  camAction = null;
});

setAdminUI();