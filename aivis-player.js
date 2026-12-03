"use strict";
const REL = "https://github.com/kokuren333/sfsh-yomiage/releases/download/";
const SOURCES = [
  { id: "pages", label: "このサイト (Pages)", short: "Pages" },
  { id: "release", label: "sfsh-yomiage (Release)", short: "Release" },
];
const VOICES = {
  mao: {
    label: "まお（デフォルト）",
    artist: "まお (AivisSpeech)",
    cuesUrl: "aivis/cues-mao.json",
    bgms: [
      { id: "plain", label: "BGMなし" },
      { id: "bgm", label: "BGMあり" },
    ],
    urls: {
      plain: {
        pages: "aivis/josei-no-kaihou-mao.mp3",
        release: REL + "poc-josei-no-kaihou-mao/josei-no-kaihou-mao.mp3",
      },
      bgm: {
        pages: "aivis/josei-no-kaihou-mao-bgm.mp3",
        release: REL + "poc-josei-no-kaihou-mao/josei-no-kaihou-mao-bgm.mp3",
      },
    },
  },
  kokuren: {
    label: "kokuren_3rd",
    artist: "kokuren_3rd (AivisSpeech)",
    cuesUrl: "aivis/cues.json",
    bgms: null,
    urls: {
      plain: {
        pages: "aivis/josei-no-kaihou.mp3",
        release: REL + "poc-josei-no-kaihou/josei-no-kaihou.mp3",
      },
    },
  },
};
const audio = document.getElementById("audio");
const playBtn = document.getElementById("playBtn");
const seek = document.getElementById("seek");
const curEl = document.getElementById("cur");
const totEl = document.getElementById("tot");
const speed = document.getElementById("speed");
const speedVal = document.getElementById("speedVal");
const parasEl = document.getElementById("paras");
const latencyEl = document.getElementById("latency");
const voiceRow = document.getElementById("voiceRow");
const bgmRow = document.getElementById("bgmRow");
const sourceRow = document.getElementById("sourceRow");
let cues = [];
let curVoice = "mao";
let curBgm = { mao: "plain", kokuren: "plain" };
let curSource = { mao: "pages", kokuren: "pages" };
let loadStart = 0;

// Report an init/step failure into #latency so it is visible in a screenshot.
function reportError(where, e) {
  try {
    const msg = (e && e.message) ? e.message : String(e);
    latencyEl.textContent = "エラー (" + where + "): " + msg;
  } catch (_) { /* never let reporting itself throw */ }
}

// Run one init step; a failure is reported but does not stop the other steps.
function guard(where, fn) {
  try { fn(); } catch (e) { reportError(where, e); }
}

const fmt = (s) => {
  if (!isFinite(s)) return "0:00";
  s = Math.max(0, Math.floor(s));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

function currentTrack() {
  const v = VOICES[curVoice];
  const bgmId = curBgm[curVoice];
  const srcId = curSource[curVoice];
  const src = SOURCES.find((s) => s.id === srcId);
  const label = v.bgms
    ? v.bgms.find((b) => b.id === bgmId).label + " (" + src.short + ")"
    : src.label;
  return { url: v.urls[bgmId][srcId], label, source: srcId };
}

function renderButtons() {
  voiceRow.innerHTML = "";
  Object.keys(VOICES).forEach((key) => {
    const b = document.createElement("button");
    b.textContent = "声: " + VOICES[key].label;
    b.classList.toggle("active", key === curVoice);
    b.addEventListener("click", () => { if (key !== curVoice) setVoice(key); });
    voiceRow.appendChild(b);
  });
  bgmRow.innerHTML = "";
  const bgms = VOICES[curVoice].bgms;
  bgmRow.style.display = bgms ? "" : "none";
  if (bgms) {
    bgms.forEach((bgm) => {
      const b = document.createElement("button");
      b.textContent = bgm.label;
      b.classList.toggle("active", bgm.id === curBgm[curVoice]);
      b.addEventListener("click", () => {
        if (bgm.id !== curBgm[curVoice]) { curBgm[curVoice] = bgm.id; renderButtons(); setSource(true); }
      });
      bgmRow.appendChild(b);
    });
  }
  sourceRow.innerHTML = "";
  SOURCES.forEach((src) => {
    const b = document.createElement("button");
    b.textContent = "配信元: " + src.label;
    b.classList.toggle("active", src.id === curSource[curVoice]);
    b.addEventListener("click", () => {
      if (src.id !== curSource[curVoice]) { curSource[curVoice] = src.id; renderButtons(); setSource(true); }
    });
    sourceRow.appendChild(b);
  });
}

function setSource(keepTime) {
  const wasPlaying = !audio.paused;
  const t = keepTime ? audio.currentTime : 0;
  const track = currentTrack();
  // Pages配信はリダイレクトが無く速いので先読みを強める。Releaseは従来どおりメタデータのみ。
  audio.preload = track.source === "pages" ? "auto" : "metadata";
  loadStart = performance.now();
  latencyEl.textContent = track.label + ": 読み込み中…";
  audio.src = track.url;
  audio.load();
  audio.addEventListener("canplay", function h() {
    audio.removeEventListener("canplay", h);
    const ms = Math.round(performance.now() - loadStart);
    latencyEl.textContent = track.label + ": 再生可能まで " + ms + " ms";
    if (t > 0) audio.currentTime = t;
    if (wasPlaying) audio.play();
  });
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: "女性の解放 — トップページ読み上げ",
        artist: VOICES[curVoice].artist,
        album: "SFSH 読み上げ PoC",
      });
    } catch (e) { /* MediaMetadata may be unavailable in some WebViews */ }
  }
}

function loadCues() {
  fetch(VOICES[curVoice].cuesUrl).then(r => r.json()).then(data => {
    cues = data.cues;
    parasEl.innerHTML = "";
    cues.forEach((c) => {
      const p = document.createElement("p");
      p.textContent = c.text;
      if (c.key.endsWith("/heading")) p.classList.add("heading");
      p.addEventListener("click", () => { audio.currentTime = c.start; audio.play(); });
      parasEl.appendChild(p);
    });
  }).catch((e) => reportError("loadCues", e));
}

function setVoice(key) {
  curVoice = key;
  guard("renderButtons", renderButtons);
  guard("loadCues", loadCues);
  guard("setSource", () => setSource(false));
}

audio.addEventListener("error", () => {
  const code = (audio.error && typeof audio.error.code !== "undefined") ? audio.error.code : "unknown";
  const url = audio.currentSrc || audio.src || "(no src)";
  try {
    latencyEl.textContent = "音声の読み込みに失敗しました: " + url + " (error code: " + code + ")";
  } catch (_) { /* never let reporting itself throw */ }
});

playBtn.addEventListener("click", () => { audio.paused ? audio.play() : audio.pause(); });
audio.addEventListener("play", () => { playBtn.textContent = "⏸"; });
audio.addEventListener("pause", () => { playBtn.textContent = "▶"; });
audio.addEventListener("loadedmetadata", () => { totEl.textContent = fmt(audio.duration); });

seek.addEventListener("input", () => {
  if (isFinite(audio.duration)) audio.currentTime = (seek.value / 1000) * audio.duration;
});

speed.addEventListener("input", () => {
  audio.playbackRate = parseFloat(speed.value);
  audio.preservesPitch = true;
  speedVal.textContent = audio.playbackRate.toFixed(2) + "×";
});

function currentPara(t) {
  let idx = 0;
  for (let i = 0; i < cues.length; i++) if (t >= cues[i].start) idx = i;
  return idx;
}

audio.addEventListener("timeupdate", () => {
  curEl.textContent = fmt(audio.currentTime);
  if (isFinite(audio.duration) && audio.duration > 0)
    seek.value = Math.round((audio.currentTime / audio.duration) * 1000);
  if (cues.length) {
    const idx = currentPara(audio.currentTime);
    document.querySelectorAll("#paras p").forEach((el, i) =>
      el.classList.toggle("current", i === idx));
  }
  if ("mediaSession" in navigator && isFinite(audio.duration)) {
    try {
      navigator.mediaSession.setPositionState({
        duration: audio.duration, position: audio.currentTime,
        playbackRate: audio.playbackRate,
      });
    } catch (e) { /* older browsers */ }
  }
});

if ("mediaSession" in navigator) {
  // Defensive: in WKWebView (Muse app in-app browser) setActionHandler can
  // throw for some actions; one failure must not kill the remaining handlers
  // or the player init below.
  const setHandler = (action, handler) => {
    try { navigator.mediaSession.setActionHandler(action, handler); }
    catch (e) { reportError("mediaSession:" + action, e); }
  };
  try {
    setHandler("play", () => audio.play());
    setHandler("pause", () => audio.pause());
    setHandler("seekto", (d) => {
      if (d.fastSeek && "fastSeek" in audio) audio.fastSeek(d.seekTime);
      else audio.currentTime = d.seekTime;
    });
    setHandler("seekbackward", (d) => {
      audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10));
    });
    setHandler("seekforward", (d) => {
      audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10));
    });
  } catch (e) { reportError("mediaSession", e); }
}

// Guarded init: a failure in one step must not prevent the others.
guard("renderButtons", renderButtons);
guard("loadCues", loadCues);
guard("setSource", () => setSource(false));
