import { parseMidi, exampleIR, arrange, irToScore, irToMidi, renderWav,
         renderCompiledWav, detectKey, keyLabel } from "./music.js";
import { CAPABILITY_EXAMPLES } from "./examples.js";
import { Player, validateScore, compileProgram, loadSamplePacks, AUDIO_URL }
  from "../vendor/walzer/index.js";

// The Walzer engine wasm is stored base64-encoded (music-engine.wasm.b64)
// so the whole site can be pushed as text files. Intercept its fetch and
// decode on the fly; everything else passes through untouched.
const _fetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  if (url && url.includes("music-engine.wasm") && !url.endsWith(".b64")) {
    const text = await (await _fetch(url + ".b64", init)).text();
    const bin = atob(text.replace(/\s+/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, { headers: { "Content-Type": "application/wasm" } });
  }
  return _fetch(input, init);
};

const $ = (id) => document.getElementById(id);
const COLORS = { melody: "#e8b34b", chords: "#5ec8d8", bass: "#9b7ede", drums: "#e06c5c" };
const TRACK_NAMES = { melody: "旋律", chords: "和弦", bass: "贝斯", drums: "鼓" };
const state = {
  baseIR: null, arranged: null, score: null, chordsPerBar: [],
  mode: "arrange", example: null, playable: null, loadingSamples: false,
  style: "pop", keyChoice: "auto", density: 0.55, seed: 1, seedHistory: [],
  player: null, playerReady: null, playerQueue: Promise.resolve(),
  playBusy: false, playing: false, abMelodyOnly: false,
  levels: { melody: 1, chords: 1, bass: 1, drums: 1 },
  muted: { melody: false, chords: false, bass: false, drums: false },
};

// ---------- toast ----------
let toastTimer = null;
function toast(msg, { error = false, sticky = false } = {}) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.toggle("error", error);
  el.classList.add("show");
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}
function hideToast() { $("toast").classList.remove("show"); }

// Key selector options
for (const mode of ["major", "minor"])
  for (let tonic = 0; tonic < 12; tonic++) {
    const o = document.createElement("option");
    o.value = `${tonic}:${mode}`;
    o.textContent = keyLabel({ tonic, mode });
    $("key").appendChild(o);
  }

async function refresh() {
  if (state.mode === "example") { drawRoll(state.player?.position() ?? 0); return; }
  if (!state.baseIR) return;
  const key = state.keyChoice === "auto" ? null
    : { tonic: +state.keyChoice.split(":")[0], mode: state.keyChoice.split(":")[1] };
  const { ir, key: usedKey, chordsPerBar } = arrange(state.baseIR, {
    style: state.style, key, density: state.density, seed: state.seed,
  });
  state.arranged = ir;
  state.chordsPerBar = chordsPerBar;
  state.score = irToScore(ir, { style: state.style, title: "codetone" });
  state.playable = state.score;
  const errors = validateScore(state.score);
  const b = state.baseIR;
  $("fileName").textContent = b.sourceName;
  $("fileName").title = b.trackInfo.totalGroups > 1
    ? `多轨文件共 ${b.trackInfo.totalGroups} 组，取「${b.trackInfo.chosenName}」为旋律` : b.sourceName;
  $("meta").innerHTML =
    `<b>${keyLabel(usedKey)}</b> · ${b.bpm} BPM · ${b.timeSignature[0]}/${b.timeSignature[1]} · ${b.bars} 小节`;
  $("variant").textContent = `#${state.seed}`;
  $("prevVariant").disabled = state.seedHistory.length === 0;
  if (errors.length) toast("Score 校验：" + errors.join("; "), { error: true });
  drawRoll(state.player?.position() ?? 0);
  updateTime(state.player?.position() ?? 0);
  if (state.player) {
    const player = state.player;
    const score = state.playable;
    await queuePlayer(async () => {
      if (state.playing) await player.update(score); // seamless while playing
      else await player.load(score);
      applyLevels();
    });
  }
}
const refreshSafe = () => refresh().catch(e => toast("出错：" + e.message, { error: true }));

function setArrangeControlsEnabled(on) {
  document.querySelectorAll(".style").forEach(b => b.disabled = !on);
  for (const id of ["density", "dice", "prevVariant", "key"]) $(id).disabled = !on;
}
function loadIR(ir) {
  state.mode = "arrange";
  state.example = null;
  $("capability").value = "";
  setArrangeControlsEnabled(true);
  state.baseIR = ir;
  state.seed = 1;
  state.seedHistory = [];
  hideToast();
  refreshSafe();
}

// ---------- Piano roll (read-only, chord strip on top) ----------
function drawRoll(playheadSec) {
  const canvas = $("roll");
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (!W || !H) return;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = W * dpr; canvas.height = H * dpr;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#101216";
  ctx.fillRect(0, 0, W, H);
  if (!state.arranged) return;
  const ir = state.arranged;
  const totalTicks = ir.bars * ir.ppq * ir.timeSignature[0] * 4 / ir.timeSignature[1];
  const ticksPerBar = totalTicks / ir.bars;
  const x = (tick) => tick / totalTicks * W;
  const chordH = 28, drumH = 30;
  const rollTop = chordH, rollH = H - chordH - drumH;
  // chord strip
  ctx.font = "600 13px -apple-system, 'PingFang SC', sans-serif";
  ctx.textBaseline = "middle";
  for (let b = 0; b < ir.bars; b++) {
    ctx.fillStyle = b % 2 ? "#171a20" : "#1b1f27";
    ctx.fillRect(x(b * ticksPerBar), 0, x(ticksPerBar), chordH);
    ctx.fillStyle = COLORS.chords;
    ctx.fillText(state.chordsPerBar[b] ?? "", x(b * ticksPerBar) + 7, chordH / 2 + 1);
  }
  ctx.strokeStyle = "#282d38";
  ctx.beginPath(); ctx.moveTo(0, chordH); ctx.lineTo(W, chordH); ctx.stroke();
  // pitch range
  let lo = 127, hi = 0;
  for (const t of ir.tracks) for (const n of t.notes) {
    if (t.id === "drums") continue;
    lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch);
  }
  lo = Math.max(0, lo - 2); hi = Math.min(127, hi + 2);
  const y = (pitch) => rollTop + rollH - (pitch - lo + 1) / (hi - lo + 1) * rollH;
  const noteH = Math.max(3, rollH / (hi - lo + 1) - 1);
  // bar + octave lines
  ctx.strokeStyle = "#22262f"; ctx.lineWidth = 1;
  for (let b = 0; b <= ir.bars; b++) {
    ctx.beginPath(); ctx.moveTo(x(b * ticksPerBar), 0); ctx.lineTo(x(b * ticksPerBar), H); ctx.stroke();
  }
  ctx.strokeStyle = "#1a1e26";
  for (let p = lo; p <= hi; p++) if (p % 12 === 0) {
    ctx.beginPath(); ctx.moveTo(0, y(p) + noteH); ctx.lineTo(W, y(p) + noteH); ctx.stroke();
  }
  // drum lane separator
  ctx.strokeStyle = "#282d38";
  ctx.beginPath(); ctx.moveTo(0, H - drumH); ctx.lineTo(W, H - drumH); ctx.stroke();
  for (const track of ir.tracks) {
    ctx.fillStyle = COLORS[track.id];
    ctx.globalAlpha = state.muted[track.id] || (state.abMelodyOnly && track.id !== "melody") ? 0.16 : 0.92;
    for (const n of track.notes) {
      if (track.id === "drums") {
        const dy = H - drumH + (n.pitch === 36 ? 19 : n.pitch === 38 ? 11 : 3);
        ctx.fillRect(x(n.startTick), dy, Math.max(2, x(n.durTicks)), 6);
      } else {
        ctx.beginPath();
        ctx.roundRect(x(n.startTick), y(n.pitch), Math.max(2, x(n.durTicks) - 1), noteH, 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = 1;
  if (playheadSec > 0 && state.score) {
    const px = playheadSec / state.score.seconds * W;
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke();
  }
}
window.addEventListener("resize", () => drawRoll(state.player?.position() ?? 0));

// ---------- Track controls (built once) ----------
function buildTrackControls() {
  const box = $("tracks");
  box.innerHTML = "";
  for (const id of Object.keys(TRACK_NAMES)) {
    const row = document.createElement("div");
    row.className = "track";
    row.innerHTML = `<div class="head">
        <span class="dot" style="background:${COLORS[id]}"></span>
        <span class="name">${TRACK_NAMES[id]}</span>
        ${id === "melody" ? '<span class="lock">锁定</span>' : ""}
      </div>`;
    const mute = document.createElement("button");
    mute.textContent = "静音";
    mute.title = `静音${TRACK_NAMES[id]}轨`;
    mute.onclick = () => {
      state.muted[id] = !state.muted[id];
      mute.classList.toggle("muted", state.muted[id]);
      mute.textContent = state.muted[id] ? "已静音" : "静音";
      applyLevels();
      drawRoll(state.player?.position() ?? 0);
    };
    const vol = document.createElement("input");
    vol.type = "range"; vol.min = 0; vol.max = 1.5; vol.step = 0.01; vol.value = state.levels[id];
    vol.title = `${TRACK_NAMES[id]}轨音量`;
    vol.oninput = () => { state.levels[id] = +vol.value; applyLevels(); };
    row.querySelector(".head").appendChild(mute);
    row.appendChild(vol);
    box.appendChild(row);
  }
}
buildTrackControls();

function effectiveLevel(id) {
  if (state.muted[id]) return 0;
  if (state.abMelodyOnly && id !== "melody") return 0;
  return state.levels[id];
}
function applyLevels() {
  if (!state.player) return;
  for (const id of Object.keys(state.levels)) state.player.setTrackLevel(id, effectiveLevel(id));
}

// ---------- Playback ----------
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
function updateTime(pos) {
  const total = state.score?.seconds ?? 0;
  $("time").textContent = `${fmt(pos)} / ${fmt(total)}`;
  $("progress").style.width = total ? `${Math.min(100, pos / total * 100)}%` : "0";
}
function queuePlayer(op) {
  const run = state.playerQueue.then(op, op);
  state.playerQueue = run.catch(() => {});
  return run;
}
function ensurePlayer() {
  if (!state.player) {
    const player = new Player({
      base: new URL("../vendor/walzer/", import.meta.url),
      onProgress: ({ done, total, bytes }) => {
        if (state.loadingSamples && total > 0)
          toast(`加载采样中… ${done}/${total}（${(bytes / 1048576).toFixed(1)} MB）`, { sticky: true });
      },
    });
    state.player = player;
    // iOS Safari only unlocks Web Audio from the tap itself. Resume before
    // the engine/worklet/wasm load, not after those awaits finish.
    player.context.resume().catch(() => {});
    const ready = queuePlayer(async () => {
      await player.load(state.playable);
      applyLevels();
      return player;
    });
    state.playerReady = ready;
    ready.catch(() => {
      if (state.playerReady === ready) {
        player.dispose?.();
        state.player = null;
        state.playerReady = null;
      }
    });
  }
  return state.playerReady;
}
let raf = null;
function tickLoop() {
  if (!state.playing) return;
  const pos = state.player.position();
  updateTime(pos);
  drawRoll(pos);
  if (state.player.ended()) { stopPlayback(); return; }
  raf = requestAnimationFrame(tickLoop);
}
function stopPlayback() {
  state.playing = false;
  $("play").textContent = "▶ 播放";
  if (raf) cancelAnimationFrame(raf);
}
async function togglePlay() {
  if (state.playBusy) return;
  state.playBusy = true;
  const btn = $("play");
  const firstLoad = !state.player;
  if (firstLoad) {
    btn.disabled = true;
    btn.textContent = "加载引擎…";
    toast("首次播放需要加载本地音频引擎，稍等一下。", { sticky: true });
  }
  state.loadingSamples = state.mode === "example";
  try {
    const p = await ensurePlayer();
    let queued;
    do { queued = state.playerQueue; await queued; }
    while (queued !== state.playerQueue);
    state.loadingSamples = false;
    if (p.missing?.length)
      toast(`有 ${p.missing.length} 个采样没加载成功（网络不可达？），对应音符不会出声。`, { error: true });
    if (state.playing) { await p.pause(); stopPlayback(); return; }
    if (p.context.state !== "running") await p.context.resume();
    if (p.context.state !== "running") {
      toast("浏览器还没放行声音，再点一次播放。");
      return;
    }
    if (p.ended() || p.position() >= state.score.seconds - 0.05) await p.play(0);
    else if (p.position() > 0) await p.resume();
    else await p.play(0);
    state.playing = true;
    btn.textContent = "⏸ 暂停";
    hideToast();
    tickLoop();
  } catch (e) {
    toast("播放出错：" + e.message, { error: true });
    if (!state.playing) btn.textContent = "▶ 播放";
  } finally {
    state.loadingSamples = false;
    btn.disabled = false;
    if (!state.playing && btn.textContent === "加载引擎…") btn.textContent = "▶ 播放";
    state.playBusy = false;
  }
}
$("play").onclick = togglePlay;
$("stop").onclick = async () => {
  if (!state.player || state.playBusy) return;
  await state.player.pause();
  await state.player.seek(0);
  stopPlayback();
  updateTime(0);
  drawRoll(0);
};
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !/INPUT|SELECT|TEXTAREA|BUTTON/.test(document.activeElement?.tagName ?? "")) {
    e.preventDefault();
    togglePlay();
  }
});

// Hold-to-solo melody (A/B)
const abBtn = $("ab");
const setAB = (on) => {
  if (state.abMelodyOnly === on) return;
  state.abMelodyOnly = on;
  abBtn.classList.toggle("holding", on);
  applyLevels();
  drawRoll(state.player?.position() ?? 0);
};
abBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); abBtn.setPointerCapture(e.pointerId); setAB(true); });
for (const ev of ["pointerup", "pointercancel", "lostpointercapture"])
  abBtn.addEventListener(ev, () => setAB(false));

// ---------- Arrangement controls ----------
document.querySelectorAll(".style").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".style").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.style = btn.dataset.style;
    refreshSafe();
  };
});
$("key").onchange = () => { state.keyChoice = $("key").value; refreshSafe(); };
let densityTimer = null;
$("density").addEventListener("input", (e) => {
  state.density = +e.target.value / 100;
  clearTimeout(densityTimer);
  densityTimer = setTimeout(refreshSafe, 140);
});
$("dice").onclick = () => {
  state.seedHistory.push(state.seed);
  let next = state.seed;
  while (next === state.seed) next = 1 + Math.floor(Math.random() * 9999);
  state.seed = next;
  refreshSafe();
};
$("prevVariant").onclick = () => {
  if (!state.seedHistory.length) return;
  state.seed = state.seedHistory.pop();
  refreshSafe();
};


// ---------- Capability-test examples (sampled instruments / FX) ----------
// Examples compile through Walzer's own compiler so sample resolution
// (zones, roots, loops, URLs) is exact; the piano roll gets an IR-shaped
// view derived from the compiled score events.
function scoreToIR(score, title) {
  const ppq = 480, bpm = Math.round(score.cps * 60 * (score.beatsPerCycle ?? 4));
  const secPerTick = 60 / bpm / ppq;
  const ids = ["melody", "chords", "bass", "drums"];
  const tracks = ids.map(id => ({ id, name: TRACK_NAMES[id], locked: id === "melody", notes: [] }));
  for (const e of score.events) {
    const ti = Math.min(e.track, 3);
    tracks[ti].notes.push({
      startTick: Math.round(e.t / secPerTick),
      durTicks: Math.max(30, Math.round(e.d / secPerTick)),
      pitch: e.note != null ? Math.round(e.note) : (ti === 3 ? 36 : 60),
      velocity: Math.round((e.p?.velocity ?? 1) * 110),
    });
  }
  return { bpm, timeSignature: [4, 4], ppq, bars: score.cycles,
           sourceName: title, tracks,
           trackInfo: { totalGroups: 1, chosenName: title } };
}
async function loadExample(ex) {
  toast(`载入「${ex.label}」…`, { sticky: true });
  try {
    await loadSamplePacks(["fluid", "vcsl"]);
    const compiled = compileProgram(ex.build());
    if (compiled.warnings.length) throw new Error(compiled.warnings.join("; "));
    const errors = validateScore(compiled.score);
    if (errors.length) throw new Error(errors.join("; "));
    state.mode = "example";
    state.example = { ...ex, compiled };
    state.score = compiled.score;
    state.playable = compiled;
    state.arranged = scoreToIR(compiled.score, ex.title);
    state.chordsPerBar = ex.chords;
    setArrangeControlsEnabled(false);
    $("fileName").textContent = ex.title;
    $("fileName").title = ex.title;
    $("meta").innerHTML =
      `<b>${ex.label}</b> · ${state.arranged.bpm} BPM · 4/4 · ${compiled.score.cycles} 小节`;
    $("variant").textContent = "";
    drawRoll(0);
    updateTime(0);
    if (state.player) {
      const player = state.player;
      state.loadingSamples = true;
      try {
        await queuePlayer(async () => {
          if (state.playing) await player.update(compiled);
          else await player.load(compiled);
          applyLevels();
        });
        if (player.missing?.length)
          toast(`有 ${player.missing.length} 个采样没加载成功（网络不可达？），对应音符不会出声。`, { error: true });
        else hideToast();
      } finally { state.loadingSamples = false; }
    } else {
      hideToast();
    }
  } catch (e) {
    $("capability").value = "";
    toast("示例载入失败：" + e.message, { error: true });
  }
}
for (const ex of CAPABILITY_EXAMPLES) {
  const o = document.createElement("option");
  o.value = ex.id;
  o.textContent = ex.label;
  $("capability").appendChild(o);
}
$("capability").onchange = (e) => {
  const ex = CAPABILITY_EXAMPLES.find(x => x.id === e.target.value);
  if (ex) loadExample(ex);
};

// ---------- Input ----------
$("open").onclick = () => $("file").click();
$("example").onclick = () => loadIR(exampleIR("pop"));
$("exampleGuofeng").onclick = () => {
  state.style = "guofeng";
  document.querySelectorAll(".style").forEach(b =>
    b.classList.toggle("active", b.dataset.style === "guofeng"));
  loadIR(exampleIR("guofeng"));
};
async function handleFile(file) {
  try {
    if (file.size === 0) throw new Error("这个文件是空的，换一个 .mid 文件试试");
    if (file.size > 20 * 1024 * 1024) throw new Error("文件太大了（超过 20MB），旋律 MIDI 一般只有几十 KB");
    const buf = await file.arrayBuffer();
    loadIR(parseMidi(buf, file.name));
    toast(`已载入 ${file.name}`);
  } catch (e) { toast("没能打开这个文件：" + e.message, { error: true }); }
}
$("file").onchange = (e) => { if (e.target.files[0]) handleFile(e.target.files[0]); e.target.value = ""; };
// Full-window drag & drop
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  if (++dragDepth === 1) $("dragOverlay").classList.add("over");
});
window.addEventListener("dragleave", () => {
  if (--dragDepth <= 0) { dragDepth = 0; $("dragOverlay").classList.remove("over"); }
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  $("dragOverlay").classList.remove("over");
  if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
});

// ---------- Export ----------
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$("exportMidi").onclick = () => {
  if (!state.arranged) return;
  download(irToMidi(state.arranged), "codetone-arranged.mid");
  toast("编曲 MIDI 已导出（四轨）");
};
$("exportWav").onclick = async () => {
  if (!state.arranged) return;
  const btn = $("exportWav");
  btn.disabled = true;
  try {
    const wasmUrl = new URL("../vendor/walzer/engine/music-engine.wasm", import.meta.url);
    const onP = (p) => toast(`渲染 WAV 中… ${Math.round(p * 100)}%`, { sticky: true });
    let result;
    if (state.mode === "example") {
      // Sampled example: fetch + decode its samples, inline them, render.
      // Track levels are baked by scaling event gains in a score copy.
      const compiled = state.example.compiled;
      const ids = ["melody", "chords", "bass", "drums"];
      const events = compiled.score.events.map(e => {
        const level = effectiveLevel(ids[Math.min(e.track, 3)]);
        return level === 1 ? e
          : { ...e, p: { ...e.p, gain: +(((e.p?.gain ?? 0.8) * level).toFixed(4)) } };
      });
      result = await renderCompiledWav(
        { ...compiled, score: { ...compiled.score, events } }, wasmUrl, AUDIO_URL, onP);
    } else {
      const levels = {};
      for (const id of Object.keys(state.levels)) levels[id] = effectiveLevel(id);
      const score = irToScore(state.arranged, { style: state.style, title: "codetone", trackLevels: levels });
      result = await renderWav(score, wasmUrl, onP);
    }
    const { blob, seconds, peak } = result;
    download(blob, "codetone.wav");
    toast(`WAV 已导出：${seconds.toFixed(1)} 秒，峰值 ${peak.toFixed(2)}`);
  } catch (e) { toast("WAV 渲染失败：" + e.message, { error: true }); }
  btn.disabled = false;
};

// Start with the example so the app is immediately playable.
loadIR(exampleIR());
