// app.js — SFSH x VOICEVOX Core WASM (Zundamon) TTS PoC player.
// - Synthesizes paragraphs with the VOICEVOX Core running in the browser.
// - Lookahead: while paragraph i plays, i+1 and i+2 are synthesized.
// - Speed slider (0.5x-2.0x, 0.05 steps): upcoming paragraphs use the
//   core's native speedScale (re-synthesized, natural pitch). The paragraph
//   currently playing is adjusted with HTMLAudioElement.playbackRate +
//   preservesPitch, because re-synthesizing it mid-playback would restart it.
// - Kana overrides: SFSH kana readings are substituted into the AudioQuery
//   mora-by-mora when the mora count matches the dictionary analysis;
//   otherwise the dictionary reading is kept (counted in metrics).
import {
  initCoreModule,
  createOnnxruntime,
  OpenJtalkRc,
  VoiceModel,
  Synthesizer,
  getVersion,
} from "./voicevoxCore.js";

const STYLE_ID = 3; // ずんだもん ノーマル (0.vvm, voicevox_vvm 0.16.4)
const LOOKAHEAD = 2;

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const metricsEl = $("metrics");
const listEl = $("paragraphs");
const speedSlider = $("speed");
const speedVal = $("speedVal");

const metrics = {
  userAgent: navigator.userAgent,
  crossOriginIsolated: window.crossOriginIsolated === true,
  sharedArrayBuffer: typeof SharedArrayBuffer !== "undefined",
  hardwareConcurrency: navigator.hardwareConcurrency || null,
  coreVersion: null,
  initMs: null,
  initPhasesMs: {},
  firstSynthMs: null,
  perParagraph: [], // {index, chars, synthMs, audioSec, rtf, speed, kanaApplied}
  kanaAppliedCount: 0,
  kanaSkippedCount: 0,
};
window.__pocMetrics = metrics;

function renderMetrics() {
  metricsEl.textContent = JSON.stringify(metrics, null, 1);
}
function setStatus(s) {
  statusEl.textContent = s;
  console.log("[poc]", s);
}

// ---------- kana override helpers ----------
function hiraToKata(s) {
  return s.replace(/[ぁ-ゖ]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) + 0x60),
  );
}
const SMALL_KANA = new Set([..."ャュョヮァィゥェォ"]);
function splitMoras(kanaStr) {
  const kata = hiraToKata(kanaStr);
  const chars = [...kata].filter((c) => /[ァ-ヶー]/.test(c));
  const moras = [];
  for (const c of chars) {
    if (SMALL_KANA.has(c) && moras.length > 0) {
      moras[moras.length - 1] += c;
    } else {
      moras.push(c);
    }
  }
  return moras;
}
// Returns true if the SFSH kana reading was applied to the query.
function applyKana(query, kanaStr) {
  if (!kanaStr) return false;
  const target = splitMoras(kanaStr);
  const queryMoras = [];
  for (const ap of query.accent_phrases || []) {
    for (const m of ap.moras || []) queryMoras.push(m);
  }
  if (target.length !== queryMoras.length || target.length === 0) return false;
  for (let i = 0; i < target.length; i++) {
    queryMoras[i].text = target[i];
  }
  if (typeof query.kana === "string") query.kana = target.join("");
  return true;
}

// ---------- WAV duration ----------
function wavDurationSec(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sampleRate = dv.getUint32(24, true);
  // scan chunks for "data"
  let off = 36;
  let dataSize = bytes.byteLength - 44;
  while (off + 8 <= bytes.byteLength) {
    const id = String.fromCharCode(
      bytes[off],
      bytes[off + 1],
      bytes[off + 2],
      bytes[off + 3],
    );
    const size = dv.getUint32(off + 4, true);
    if (id === "data") {
      dataSize = size;
      break;
    }
    off += 8 + size;
  }
  const byteRate = dv.getUint32(28, true) || sampleRate * 2;
  return dataSize / byteRate;
}

// ---------- state ----------
let synth = null;
let paragraphs = [];
let speed = parseFloat(speedSlider.value);
let cache = new Map(); // `${i}@${speed}` -> entry
let synthChain = Promise.resolve();
let playing = false;
let current = -1;
let currentWavSpeed = 1.0;
let stopWaiter = null;
const audio = new Audio();
audio.preservesPitch = true;
// 0.1s of silence, used to unlock audio on iOS inside the tap handler.
const SILENT_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

function cacheKey(i, sp) {
  return `${i}@${sp.toFixed(2)}`;
}

function synthesize(i) {
  const sp = speed;
  const key = cacheKey(i, sp);
  if (cache.has(key)) return cache.get(key).promise;
  const entry = { wavSpeed: sp, url: null, dur: 0, synthMs: 0, promise: null };
  entry.promise = synthChain.then(async () => {
    const t0 = performance.now();
    const query = await synth.audioQuery(paragraphs[i].source, STYLE_ID);
    const applied = applyKana(query, paragraphs[i].kana);
    if (applied) metrics.kanaAppliedCount++;
    else metrics.kanaSkippedCount++;
    query.speedScale = sp;
    const wav = await synth.synthesis(JSON.stringify(query), STYLE_ID);
    entry.synthMs = performance.now() - t0;
    entry.dur = wavDurationSec(wav);
    entry.url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
    if (metrics.firstSynthMs === null) metrics.firstSynthMs = entry.synthMs;
    metrics.perParagraph.push({
      index: i,
      chars: paragraphs[i].source.length,
      synthMs: Math.round(entry.synthMs),
      audioSec: Math.round(entry.dur * 100) / 100,
      rtf: Math.round((entry.synthMs / 1000 / entry.dur) * 100) / 100,
      speed: sp,
      kanaApplied: applied,
    });
    renderMetrics();
    return entry;
  });
  synthChain = entry.promise.catch(() => {});
  cache.set(key, entry);
  return entry.promise;
}

function highlight(i) {
  [...listEl.children].forEach((li, idx) => {
    li.classList.toggle("playing", idx === i);
  });
  if (i >= 0 && listEl.children[i]) {
    listEl.children[i].scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

async function playFrom(start) {
  if (!synth) return;
  playing = true;
  $("stopBtn").disabled = false;
  for (let i = start; i < paragraphs.length && playing; i++) {
    current = i;
    highlight(i);
    let entry;
    try {
      entry = await synthesize(i);
    } catch (e) {
      setStatus(`合成エラー (段落 ${i + 1}): ${e.message}`);
      console.error(e);
      break;
    }
    for (let k = 1; k <= LOOKAHEAD; k++) {
      if (i + k < paragraphs.length) synthesize(i + k).catch(() => {});
    }
    if (!playing) break;
    currentWavSpeed = entry.wavSpeed;
    audio.src = entry.url;
    audio.playbackRate = speed / currentWavSpeed;
    try {
      await audio.play();
    } catch (e) {
      setStatus(`再生エラー: ${e.message}`);
      break;
    }
    await new Promise((res) => {
      stopWaiter = res;
      audio.onended = () => res();
      audio.onerror = () => res();
    });
    stopWaiter = null;
  }
  playing = false;
  current = -1;
  highlight(-1);
  $("stopBtn").disabled = true;
  setStatus("停止中");
}

function stopPlayback() {
  playing = false;
  audio.pause();
  if (stopWaiter) stopWaiter();
}

// ---------- init ----------
async function init() {
  const t0 = performance.now();
  $("initBtn").disabled = true;
  try {
    let t = performance.now();
    setStatus("WASM コアを読み込み中…");
    await initCoreModule();
    metrics.initPhasesMs.coreModule = Math.round(performance.now() - t);

    t = performance.now();
    metrics.coreVersion = await getVersion();
    const onnx = await createOnnxruntime();
    metrics.initPhasesMs.onnxruntime = Math.round(performance.now() - t);

    t = performance.now();
    setStatus("OpenJTalk 辞書を展開中… (23.6MB)");
    const oj = await OpenJtalkRc.newFromZip("open_jtalk_dic.zip", (d, n) => {
      if (d % 50 === 0 || d === n) setStatus(`辞書展開中… ${d}/${n}`);
    });
    metrics.initPhasesMs.dictionary = Math.round(performance.now() - t);

    t = performance.now();
    setStatus("シンセサイザ生成中…");
    synth = await Synthesizer.new(onnx, oj, 1 /* CPU */, 0);
    metrics.initPhasesMs.synthesizer = Math.round(performance.now() - t);

    t = performance.now();
    setStatus("音声モデル (ずんだもん) を読み込み中… (58.2MB)");
    const modelBytes = new Uint8Array(
      await fetch("models/0.vvm").then((r) => {
        if (!r.ok) throw new Error(`model fetch failed: ${r.status}`);
        return r.arrayBuffer();
      }),
    );
    const model = await VoiceModel.newFromBytes(modelBytes);
    try {
      await synth.loadVoiceModel(model);
    } catch (e) {
      // Known blocker: distribution .vvm models are vv_bin-encoded and need
      // VOICEVOX's patched ONNX Runtime (session.use_vv_bin); stock
      // onnxruntime-web cannot create sessions from them.
      metrics.blocker = `model load failed: ${e.message}`;
      metrics.initPhasesMs.model = Math.round(performance.now() - t);
      metrics.initMs = Math.round(performance.now() - t0);
      renderMetrics();
      document.getElementById("blockerNote").style.display = "block";
      setStatus(`モデル読み込みで停止 (既知の制約): ${e.message}`);
      return;
    }
    metrics.initPhasesMs.model = Math.round(performance.now() - t);

    metrics.initMs = Math.round(performance.now() - t0);
    renderMetrics();
    setStatus(
      `準備完了 (core ${metrics.coreVersion}, 初期化 ${metrics.initMs}ms, COI=${metrics.crossOriginIsolated})`,
    );
    $("playBtn").disabled = false;
    $("playFromBtn").disabled = false;
  } catch (e) {
    setStatus(`初期化エラー: ${e.message}`);
    console.error(e);
    $("initBtn").disabled = false;
  }
}

// ---------- wire up ----------
async function loadData() {
  const data = await fetch("data.json").then((r) => r.json());
  paragraphs = data.paragraphs;
  $("workTitle").textContent = `『${data.title}』 要約ページ (全 ${paragraphs.length} 段落)`;
  listEl.innerHTML = "";
  paragraphs.forEach((p, i) => {
    const li = document.createElement("li");
    li.textContent = p.source;
    li.title = `読み: ${p.kana}`;
    li.addEventListener("click", () => {
      if (synth && !playing) playFrom(i);
    });
    listEl.appendChild(li);
  });
}

speedSlider.addEventListener("input", () => {
  speed = parseFloat(speedSlider.value);
  speedVal.textContent = `${speed.toFixed(2)}x`;
  // Currently playing paragraph: adjust via playbackRate (pitch preserved).
  // Upcoming paragraphs are re-synthesized at the new native speedScale,
  // because synthesize() keys its cache on the current slider value.
  if (current >= 0 && !audio.paused) {
    audio.playbackRate = speed / currentWavSpeed;
  }
});

$("initBtn").addEventListener("click", init);
$("playBtn").addEventListener("click", () => {
  audio.src = SILENT_WAV;
  audio.play().catch(() => {});
  playFrom(0);
});
$("playFromBtn").addEventListener("click", () => {
  audio.src = SILENT_WAV;
  audio.play().catch(() => {});
  playFrom(Math.max(0, current));
});
$("stopBtn").addEventListener("click", stopPlayback);

renderMetrics();
loadData().catch((e) => setStatus(`データ読み込みエラー: ${e.message}`));
