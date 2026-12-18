import { parseMidi, exampleIR, arrange, irToScore, irToMidi, renderWav,
         detectKey, keyLabel, NOTE_NAMES } from "./music.js";
import { Player, validateScore } from "../vendor/walzer/index.js";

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
const state = {
  baseIR: null, arranged: null, score: null, style: "pop", keyChoice: "auto",
  player: null, playerReady: null, playerQueue: Promise.resolve(),
  playBusy: false, playing: false, abMelodyOnly: false,
  levels: { melody: 1, chords: 1, bass: 1, drums: 1 },
  muted: { melody: false, chords: false, bass: false, drums: false },
};

// Key selector options
for (const mode of ["major", "minor"])
  for (let tonic = 0; tonic < 12; tonic++) {
    const o = document.createElement("option");
    o.value = `${tonic}:${mode}`;
    o.textContent = keyLabel({ tonic, mode });
    $("key").appendChild(o);
  }

function setStatus(msg) { $("status").textContent = msg; }

async function refresh() {
  if (!state.baseIR) return;
  const key = state.keyChoice === "auto" ? null
    : { tonic: +state.keyChoice.split(":")[0], mode: state.keyChoice.split(":")[1] };
  const { ir, key: usedKey, chordsPerBar } = arrange(state.baseIR, { style: state.style, key });
  state.arranged = ir;
  state.score = irToScore(ir, { style: state.style, title: "codetone" });
  const errors = validateScore(state.score);
  const b = state.baseIR;
  $("info").innerHTML =
    `<b>${b.sourceName}</b> · ${b.bpm} BPM${b.bpmFromFile ? "" : "（文件无 tempo，默认）"}` +
    `${b.tempoCount > 1 ? `（文件含 ${b.tempoCount} 个 tempo，取第一个）` : ""} · ` +
    `${b.timeSignature[0]}/${b.timeSignature[1]} · ${b.bars} 小节 · 旋律 ${b.tracks[0].notes.length} 音` +
    (b.trackInfo.totalGroups > 1
      ? ` · 多轨文件共 ${b.trackInfo.totalGroups} 组，取「${b.trackInfo.chosenName}」为旋律` : "") +
    `<br>调性 <b>${keyLabel(usedKey)}</b>${state.keyChoice === "auto" ? "（自动检测）" : ""}` +
    (errors.length ? `<br>⚠ Score 校验：${errors.join("; ")}` : "");
  $("chords").innerHTML =
    `<span class="chords-label">和弦进行</span>` +
    chordsPerBar.map(c => `<span class="chord">${c}</span>`).join("");
  drawRoll(0);
  buildTrackControls();
  updateTime(0);
  if (state.player) {
    const player = state.player;
    const score = state.score;
    await queuePlayer(async () => {
      if (state.playing) await player.update(score);
      else await player.load(score);
      applyLevels();
    });
  }
}

function loadIR(ir) {
  state.baseIR = ir;
  setStatus("");
  refresh().catch(e => setStatus("出错：" + e.message));
}

// ---------- Piano roll (read-only) ----------
function drawRoll(playheadSec) {
  const canvas = $("roll");
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!state.arranged) return;
  const ir = state.arranged;
  const totalTicks = ir.bars * ir.ppq * ir.timeSignature[0] * 4 / ir.timeSignature[1];
  let lo = 127, hi = 0;
  for (const t of ir.tracks) for (const n of t.notes) {
    if (t.id === "drums") continue;
    lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch);
  }
  lo = Math.max(0, lo - 2); hi = Math.min(127, hi + 2);
  const drumH = 26, rollH = H - drumH;
  const x = (tick) => tick / totalTicks * W;
  const y = (pitch) => rollH - (pitch - lo + 1) / (hi - lo + 1) * rollH;
  const noteH = Math.max(3, rollH / (hi - lo + 1) - 1);
  // bar lines
  ctx.strokeStyle = "#262a33"; ctx.lineWidth = 1;
  const ticksPerBar = totalTicks / ir.bars;
  for (let b = 0; b <= ir.bars; b++) {
    ctx.beginPath(); ctx.moveTo(x(b * ticksPerBar), 0); ctx.lineTo(x(b * ticksPerBar), H); ctx.stroke();
  }
  // octave lines (C)
  ctx.strokeStyle = "#1c1f26";
  for (let p = lo; p <= hi; p++) if (p % 12 === 0) {
    ctx.beginPath(); ctx.moveTo(0, y(p) + noteH); ctx.lineTo(W, y(p) + noteH); ctx.stroke();
  }
  for (const track of ir.tracks) {
    ctx.fillStyle = COLORS[track.id];
    ctx.globalAlpha = state.muted[track.id] || (state.abMelodyOnly && track.id !== "melody") ? 0.18 : 0.9;
    for (const n of track.notes) {
      if (track.id === "drums") {
        const dy = H - drumH + (n.pitch === 36 ? 16 : n.pitch === 38 ? 9 : 2);
        ctx.fillRect(x(n.startTick), dy, Math.max(2, x(n.durTicks)), 5);
      } else {
        ctx.fillRect(x(n.startTick), y(n.pitch), Math.max(2, x(n.durTicks) - 1), noteH);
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

// ---------- Track controls ----------
function buildTrackControls() {
  const box = $("tracks");
  box.innerHTML = "";
  for (const track of state.arranged.tracks) {
    const row = document.createElement("div");
    row.className = "track";
    row.innerHTML = `<span class="dot" style="--c:${COLORS[track.id]};background:${COLORS[track.id]}"></span>
      <span class="name">${track.name}</span>`;
    const mute = document.createElement("button");
    mute.textContent = state.muted[track.id] ? "已静音" : "静音";
    mute.className = state.muted[track.id] ? "muted" : "";
    mute.onclick = () => { state.muted[track.id] = !state.muted[track.id]; buildTrackControls(); applyLevels(); drawRoll(state.player?.position() ?? 0); };
    const vol = document.createElement("input");
    vol.type = "range"; vol.min = 0; vol.max = 1.5; vol.step = 0.01; vol.value = state.levels[track.id];
    vol.oninput = () => { state.levels[track.id] = +vol.value; applyLevels(); };
    row.append(mute, vol);
    box.appendChild(row);
  }
}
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
    const player = new Player({ base: new URL("../vendor/walzer/", import.meta.url) });
    state.player = player;
    // iOS Safari only unlocks Web Audio from the tap itself. Resume before
    // the engine/worklet/wasm load, not after those awaits finish.
    player.context.resume().catch(() => {});
    const ready = queuePlayer(async () => {
      await player.load(state.score);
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
$("play").onclick = async () => {
  if (state.playBusy) return;
  state.playBusy = true;
  const btn = $("play");
  const firstLoad = !state.player;
  if (firstLoad) {
    btn.disabled = true;
    btn.textContent = "正在加载音频引擎…";
    setStatus("首次播放需要加载本地音频引擎，稍等一下。");
  }
  try {
    const p = await ensurePlayer();
    let queued;
    do { queued = state.playerQueue; await queued; }
    while (queued !== state.playerQueue);
    if (state.playing) { await p.pause(); stopPlayback(); return; }
    if (p.context.state !== "running") await p.context.resume();
    if (p.context.state !== "running") {
      setStatus("浏览器还没放行声音，再点一次播放。");
      return;
    }
    if (p.ended() || p.position() >= state.score.seconds - 0.05) await p.play(0);
    else if (p.position() > 0) await p.resume();
    else await p.play(0);
    state.playing = true;
    btn.textContent = "⏸ 暂停";
    setStatus("");
    tickLoop();
  } catch (e) {
    setStatus("播放出错：" + e.message);
    if (!state.playing) btn.textContent = "▶ 播放";
  } finally {
    btn.disabled = false;
    if (!state.playing && btn.textContent === "正在加载音频引擎…") btn.textContent = "▶ 播放";
    state.playBusy = false;
  }
};
$("stop").onclick = async () => {
  if (!state.player || state.playBusy) return;
  await state.player.pause();
  await state.player.seek(0);
  stopPlayback();
  updateTime(0);
  drawRoll(0);
};
$("ab").onclick = () => {
  state.abMelodyOnly = !state.abMelodyOnly;
  $("ab").textContent = state.abMelodyOnly ? "A/B：只听旋律" : "A/B：全部轨";
  $("ab").classList.toggle("active", state.abMelodyOnly);
  applyLevels();
  drawRoll(state.player?.position() ?? 0);
};

// ---------- Input ----------
$("example").onclick = () => loadIR(exampleIR("pop"));
$("exampleGuofeng").onclick = () => {
  state.style = "guofeng";
  document.querySelectorAll(".style").forEach(b =>
    b.classList.toggle("active", b.dataset.style === "guofeng"));
  loadIR(exampleIR("guofeng"));
};
document.querySelectorAll(".style").forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll(".style").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    state.style = btn.dataset.style;
    refresh().catch(e => setStatus("出错：" + e.message));
  };
});
$("key").onchange = () => { state.keyChoice = $("key").value; refresh().catch(e => setStatus("出错：" + e.message)); };
async function handleFile(file) {
  try {
    if (file.size === 0) throw new Error("这个文件是空的，换一个 .mid 文件试试");
    if (file.size > 20 * 1024 * 1024) throw new Error("文件太大了（超过 20MB），旋律 MIDI 一般只有几十 KB，请确认选对了文件");
    const buf = await file.arrayBuffer();
    loadIR(parseMidi(buf, file.name));
  } catch (e) { setStatus("没能打开这个文件：" + e.message); }
}
$("file").onchange = (e) => { if (e.target.files[0]) handleFile(e.target.files[0]); };
const drop = $("drop");
drop.onclick = () => $("file").click();
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => {
  e.preventDefault(); drop.classList.remove("over");
  if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
};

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
  setStatus("编曲 MIDI 已导出（四轨完整版）");
};
$("exportWav").onclick = async () => {
  if (!state.arranged) return;
  const btn = $("exportWav");
  btn.disabled = true;
  try {
    const levels = {};
    for (const id of Object.keys(state.levels)) levels[id] = effectiveLevel(id);
    const score = irToScore(state.arranged, { style: state.style, title: "codetone", trackLevels: levels });
    const { blob, seconds, peak } = await renderWav(
      score, new URL("../vendor/walzer/engine/music-engine.wasm", import.meta.url),
      (p) => setStatus(`渲染 WAV 中… ${Math.round(p * 100)}%`));
    download(blob, "codetone.wav");
    setStatus(`WAV 已导出：${seconds.toFixed(1)} 秒，峰值 ${peak.toFixed(2)}`);
  } catch (e) { setStatus("WAV 渲染失败：" + e.message); }
  btn.disabled = false;
};

// Start with the example so the page is immediately playable.
loadIR(exampleIR());
