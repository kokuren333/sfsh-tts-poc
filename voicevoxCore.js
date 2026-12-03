// voicevoxCore.js — minimal JS wrapper around the VOICEVOX Core WASM build
// (sevenc-nanashi/voicevox_core fork, branch add/wasm-build; core is MIT,
//  (c) Hiroshiba Kazuyuki and contributors).
// Ported from the fork's example/wasm/src/voicevoxCore.ts and extended with
// audio_query / synthesis (for native speedScale) which the example did not use.
import VoicevoxCoreFactory from "./voicevox_core_wasm_api.mjs";

let _vvc = undefined;
const waiters = [];

const _initPromise = VoicevoxCoreFactory().then((vvc) => {
  _vvc = vvc;
  try {
    vvc.ccall("setenv", "number", ["string", "string"], ["RUST_BACKTRACE", "full"]);
  } catch (e) {
    console.warn("setenv failed", e);
  }
  try {
    vvc.FS.mkdir("/data");
  } catch (e) {
    /* already exists */
  }
  window.vvc = vvc;
  for (const r of waiters) r(vvc);
  return vvc;
});

export function coreModule() {
  if (_vvc) return Promise.resolve(_vvc);
  return new Promise((resolve) => waiters.push(resolve));
}
export function initCoreModule() {
  return _initPromise;
}

function throwIfError(vvc, code) {
  if (code !== 0) {
    const message = vvc.ccall(
      "voicevox_error_result_to_message",
      "string",
      ["number"],
      [code],
    );
    throw new Error(`VoicevoxCore error (${code}): ${message}`);
  }
}

function allocPtr(vvc) {
  return vvc._malloc(4);
}
function ptrValue(vvc, ptr) {
  return vvc.getValue(ptr, "i32");
}

export async function getVersion() {
  const vvc = await coreModule();
  return vvc.ccall("voicevox_get_version", "string", [], []);
}

export async function createOnnxruntime() {
  const vvc = await coreModule();
  const out = allocPtr(vvc);
  throwIfError(
    vvc,
    vvc.ccall("voicevox_onnxruntime_init_once_wasm", "number", ["number"], [out]),
  );
  return ptrValue(vvc, out);
}

function fsExists(vvc, path) {
  try {
    vvc.FS.stat(path);
    return true;
  } catch (e) {
    return false;
  }
}

export class OpenJtalkRc {
  // Fetches the OpenJTalk dictionary zip, extracts it into the WASM FS
  // under /data/, and creates the OpenJtalkRc handle. Uses window.JSZip.
  static async newFromZip(zipUrl, onProgress) {
    const vvc = await coreModule();
    const buf = await fetch(zipUrl).then((r) => {
      if (!r.ok) throw new Error(`dict fetch failed: ${r.status}`);
      return r.arrayBuffer();
    });
    const zip = await window.JSZip.loadAsync(buf);
    const names = Object.keys(zip.files);
    let done = 0;
    for (const name of names) {
      const entry = zip.files[name];
      if (name.endsWith("/")) {
        try {
          vvc.FS.mkdir(`/data/${name}`);
        } catch (e) {
          /* exists */
        }
      } else {
        // make sure parent dirs exist
        const parts = name.split("/").slice(0, -1);
        let cur = "/data";
        for (const part of parts) {
          cur += "/" + part;
          if (!fsExists(vvc, cur)) {
            try {
              vvc.FS.mkdir(cur);
            } catch (e) {
              /* exists */
            }
          }
        }
        const data = await entry.async("uint8array");
        vvc.FS.writeFile(`/data/${name}`, data, { flags: "w" });
      }
      done++;
      if (onProgress) onProgress(done, names.length, name);
    }
    const out = allocPtr(vvc);
    throwIfError(
      vvc,
      vvc.ccall(
        "voicevox_open_jtalk_rc_new",
        "number",
        ["string", "number"],
        ["/data/open_jtalk_dic_utf_8-1.11", out],
      ),
    );
    return new OpenJtalkRc(ptrValue(vvc, out));
  }
  constructor(pointer) {
    this._pointer = pointer;
  }
}

export class VoiceModel {
  static async newFromBytes(bytes) {
    const vvc = await coreModule();
    const path = `/data/voice_model.vvm`;
    vvc.FS.writeFile(path, bytes, { flags: "w" });
    const out = allocPtr(vvc);
    throwIfError(
      vvc,
      vvc.ccall(
        "voicevox_voice_model_file_open",
        "number",
        ["string", "number"],
        [path, out],
      ),
    );
    return new VoiceModel(ptrValue(vvc, out));
  }
  constructor(pointer) {
    this._pointer = pointer;
  }
  async metas() {
    const vvc = await coreModule();
    const ptr = vvc.ccall(
      "voicevox_voice_model_file_create_metas_json",
      "number",
      ["number"],
      [this._pointer],
    );
    const json = vvc.UTF8ToString(ptr);
    vvc.ccall("voicevox_json_free", "void", ["number"], [ptr]);
    return JSON.parse(json);
  }
}

export class Synthesizer {
  // accelerationMode: 0=AUTO, 1=CPU, 2=GPU (VoicevoxAccelerationMode)
  static async new(onnxruntime, openJtalkRc, accelerationMode = 1, cpuNumThreads = 0) {
    const vvc = await coreModule();
    const out = allocPtr(vvc);
    throwIfError(
      vvc,
      vvc.ccall(
        "voicevox_synthesizer_new_wasm",
        "number",
        ["number", "number", "number", "number", "number"],
        [onnxruntime, openJtalkRc._pointer, accelerationMode, cpuNumThreads, out],
      ),
    );
    return new Synthesizer(ptrValue(vvc, out));
  }
  constructor(pointer) {
    this._pointer = pointer;
  }

  async loadVoiceModel(model) {
    const vvc = await coreModule();
    throwIfError(
      vvc,
      await vvc.ccall(
        "voicevox_synthesizer_load_voice_model",
        "number",
        ["number", "number"],
        [this._pointer, model._pointer],
      ),
    );
  }

  // Japanese text -> AudioQuery (object). Synchronous in the core.
  async audioQuery(text, styleId) {
    const vvc = await coreModule();
    const out = allocPtr(vvc);
    throwIfError(
      vvc,
      vvc.ccall(
        "voicevox_synthesizer_create_audio_query",
        "number",
        ["number", "string", "number", "number"],
        [this._pointer, text, styleId, out],
      ),
    );
    const jsonPtr = ptrValue(vvc, out);
    const json = vvc.UTF8ToString(jsonPtr);
    vvc.ccall("voicevox_json_free", "void", ["number"], [jsonPtr]);
    return JSON.parse(json);
  }

  // AudioQuery JSON -> WAV bytes, using the _wasm flat-arg variant.
  async synthesis(queryJson, styleId) {
    const vvc = await coreModule();
    const lenPtr = allocPtr(vvc);
    const wavPtrPtr = allocPtr(vvc);
    throwIfError(
      vvc,
      await vvc.ccall(
        "voicevox_synthesizer_synthesis_wasm",
        "number",
        ["number", "string", "number", "boolean", "number", "number"],
        [this._pointer, queryJson, styleId, true, lenPtr, wavPtrPtr],
      ),
    );
    const len = vvc.getValue(lenPtr, "i32");
    const wavPtr = ptrValue(vvc, wavPtrPtr);
    const wav = new Uint8Array(vvc.HEAPU8.buffer, wavPtr, len).slice();
    vvc.ccall("voicevox_wav_free", "void", ["number"], [wavPtr]);
    return wav;
  }

  // One-shot TTS (fallback path; no speedScale control).
  async tts(text, styleId) {
    const vvc = await coreModule();
    const lenPtr = allocPtr(vvc);
    const wavPtrPtr = allocPtr(vvc);
    throwIfError(
      vvc,
      await vvc.ccall(
        "voicevox_synthesizer_tts_wasm",
        "number",
        ["number", "string", "number", "boolean", "number", "number"],
        [this._pointer, text, styleId, true, lenPtr, wavPtrPtr],
      ),
    );
    const len = vvc.getValue(lenPtr, "i32");
    const wavPtr = ptrValue(vvc, wavPtrPtr);
    const wav = new Uint8Array(vvc.HEAPU8.buffer, wavPtr, len).slice();
    vvc.ccall("voicevox_wav_free", "void", ["number"], [wavPtr]);
    return wav;
  }

  async metas() {
    const vvc = await coreModule();
    const ptr = vvc.ccall(
      "voicevox_synthesizer_create_metas_json",
      "number",
      ["number"],
      [this._pointer],
    );
    const json = vvc.UTF8ToString(ptr);
    vvc.ccall("voicevox_json_free", "void", ["number"], [ptr]);
    return JSON.parse(json);
  }
}
