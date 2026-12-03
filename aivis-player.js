"use strict";
const REL = "https://github.com/kokuren333/sfsh-yomiage/releases/download/";
const VOICES = {
  mao: {
    label: "まお（デフォルト）",
    artist: "まお (AivisSpeech)",
    cuesUrl: "aivis/cues-mao.json",
    variants: [
      { id: "mao-plain", label: "BGMなし (Release)",
        url: REL + "poc-josei-no-kaihou-mao/josei-no-kaihou-mao.mp3" },
      { id: "mao-bgm", label: "BGMあり (Release)",
        url: REL + "poc-josei-no-kaihou-mao/josei-no-kaihou-mao-bgm.mp3" },
    ],
  },
  kokuren: {
    label: "kokuren_3rd",
    artist: "kokuren_3rd (AivisSpeech)",
    cuesUrl: "aivis/cues.json",
    variants: [
      { id: "koku-pages", label: "このサイト (Pages)", url: "aivis/josei-no-kaihou.mp3" },
      { id: "koku-release", label: "sfsh-yomiage (Release)",
        url: REL + "poc-josei-no-kaihou/josei-no-kaihou.mp3" },
    ],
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
const variantRow = document.getElementById("variantRow");
let cues = [];
let curVoice = "mao";
let curVariant = { mao: 0, kokuren: 0 };
let loadStart = 0;

const fmt = (s) => {
  if (!isFinite(s)) return "0:00";
  s = Math.max(0, Math.floor(s));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};

function currentTrack() {
  const v = VOICES[curVoice];
  return v.variants[curVariant[curVoice]];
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
  variantRow.innerHTML = "";
  VOICES[curVoice].variants.forEach((variant, i) => {
    const b = document.createElement("button");
    b.textContent = variant.label;
    b.classList.toggle("active", i === curVariant[curVoice]);
    b.addEventListener("click", () => {
      if (i !== curVariant[curVoice]) { curVariant[curVoice] = i; renderButtons(); setSource(true); }
    });
    variantRow.appendChild(b);
  });
}

function setSource(keepTime) {
  const wasPlaying = !audio.paused;
  const t = keepTime ? audio.currentTime : 0;
  const track = currentTrack();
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
    navigator.mediaSession.metadata = new MediaMetadata({
      title: "女性の解放 — トップページ読み上げ",
      artist: VOICES[curVoice].artist,
      album: "SFSH 読み上げ PoC",
    });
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
  });
}

function setVoice(key) {
  curVoice = key;
  renderButtons();
  loadCues();
  setSource(false);
}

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
  navigator.mediaSession.setActionHandler("play", () => audio.play());
  navigator.mediaSession.setActionHandler("pause", () => audio.pause());
  navigator.mediaSession.setActionHandler("seekto", (d) => {
    if (d.fastSeek && "fastSeek" in audio) audio.fastSeek(d.seekTime);
    else audio.currentTime = d.seekTime;
  });
  navigator.mediaSession.setActionHandler("seekbackward", (d) => {
    audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10));
  });
  navigator.mediaSession.setActionHandler("seekforward", (d) => {
    audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10));
  });
}

renderButtons();
loadCues();
setSource(false);
