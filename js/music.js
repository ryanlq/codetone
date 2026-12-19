// codetone core: MIDI -> IR -> arrangement -> Walzer ScoreV2 / MIDI / WAV.
// Zero dependencies, browser + Node compatible (no DOM at module level).
// IR: { bpm, timeSignature:[num,den], ppq, bars, sourceName,
//       tracks:[{id,name,locked,notes:[{startTick,durTicks,pitch,velocity}]}] }
// Melody track is locked: arrangement never mutates it.

export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const STYLES = {
  pop: { label: "流行抒情" },
  electronic: { label: "电子" },
  guofeng: { label: "古风" },
};

// ---------- MIDI parsing ----------
export function parseMidi(arrayBuffer, sourceName = "uploaded.mid") {
  const buf = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);
  let pos = 0;
  const ascii = (p, n) => String.fromCharCode(...buf.subarray(p, p + n));
  if (buf.length === 0) throw new Error("这个文件是空的，换一个 .mid 文件试试");
  if (buf.length < 14 || ascii(0, 4) !== "MThd")
    throw new Error("这不像是 MIDI 文件。codetone 需要 .mid / .midi 文件（从 DAW 或打谱软件导出），音频文件（mp3/wav）暂时不支持");
  const hlen = dv.getUint32(4);
  const ntrk = dv.getUint16(10);
  const division = dv.getUint16(12);
  if (division & 0x8000) throw new Error("暂不支持 SMPTE 时间格式的 MIDI，请导出为 PPQ 格式");
  const ppq = division || 480;
  pos = 8 + hlen;
  let bpm = null, timeSignature = [4, 4], tempoCount = 0;
  const groups = []; // per track+channel
  for (let t = 0; t < ntrk && pos + 8 <= buf.length; t++) {
    if (ascii(pos, 4) !== "MTrk") throw new Error("MIDI 轨道数据损坏");
    const tlen = dv.getUint32(pos + 4);
    pos += 8;
    const tend = Math.min(pos + tlen, buf.length);
    let tick = 0, status = 0, name = "";
    const open = new Map(); // "ch:pitch" -> queue of {startTick,velocity}
    const byChannel = new Map();
    const vlq = () => { let v = 0; for (;;) { const b = buf[pos++]; v = (v << 7) | (b & 0x7f); if (!(b & 0x80)) return v; } };
    while (pos < tend) {
      tick += vlq();
      let b = buf[pos];
      if (b & 0x80) { status = b; pos++; }
      if (status === 0xff) {
        const type = buf[pos++]; const len = vlq(); const data = buf.subarray(pos, pos + len); pos += len;
        if (type === 0x51 && len === 3) {
          tempoCount++;
          if (bpm === null) bpm = Math.round(60_000_000 / ((data[0] << 16) | (data[1] << 8) | data[2]));
        }
        if (type === 0x58 && len >= 2) timeSignature = [data[0], 2 ** data[1]];
        if (type === 0x03) name = new TextDecoder().decode(data);
      } else if (status === 0xf0 || status === 0xf7) {
        pos += vlq();
      } else {
        const hi = status & 0xf0, ch = status & 0x0f;
        const d1 = buf[pos++];
        const d2 = (hi === 0xc0 || hi === 0xd0) ? 0 : buf[pos++];
        if (hi === 0x90 && d2 > 0) {
          const k = ch + ":" + d1;
          if (!open.has(k)) open.set(k, []);
          open.get(k).push({ startTick: tick, velocity: d2 });
        } else if (hi === 0x80 || (hi === 0x90 && d2 === 0)) {
          const q = open.get(ch + ":" + d1);
          if (q && q.length) {
            const o = q.shift();
            if (tick > o.startTick) {
              if (!byChannel.has(ch)) byChannel.set(ch, []);
              byChannel.get(ch).push({ startTick: o.startTick, durTicks: tick - o.startTick, pitch: d1, velocity: o.velocity });
            }
          }
        }
      }
    }
    pos = tend;
    for (const [ch, notes] of byChannel) {
      notes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
      groups.push({ trackIndex: t, channel: ch, name: name || `轨道 ${t + 1}`, notes });
    }
  }
  if (!groups.length) throw new Error("MIDI 里没有找到音符");
  // Melody = group with most notes, preferring non-drum channels.
  const melodic = groups.filter(g => g.channel !== 9);
  const pool = melodic.length ? melodic : groups;
  const chosen = pool.reduce((a, b) => (b.notes.length > a.notes.length ? b : a));
  const ticksPerBar = ppq * timeSignature[0] * 4 / timeSignature[1];
  const maxEnd = Math.max(...chosen.notes.map(n => n.startTick + n.durTicks));
  return {
    bpm: bpm ?? 120, bpmFromFile: bpm !== null, tempoCount, timeSignature, ppq,
    bars: Math.max(1, Math.ceil(maxEnd / ticksPerBar)), sourceName,
    trackInfo: { totalGroups: groups.length, chosenName: chosen.name, chosenChannel: chosen.channel, chosenNotes: chosen.notes.length },
    tracks: [{ id: "melody", name: "旋律", locked: true, notes: chosen.notes.map(n => ({ ...n })) }],
  };
}

// Built-in example: the spike's synthetic 12-bar A-minor melody (96bpm).
const EXAMPLE = [[1440,240,64,70],[1680,240,67,88],[1920,480,69,104],[2400,240,72,92],[2640,240,71,74],[2880,960,69,80],[3840,720,65,98],[4560,240,69,86],[4800,480,67,68],[5280,480,64,60],[5760,320,67,110],[6080,320,64,84],[6400,320,72,96],[6720,960,74,78],[7680,120,71,118],[7800,120,74,90],[7920,120,71,76],[8040,120,67,64],[8160,360,69,102],[8520,120,67,58],[8640,960,64,72],[9600,160,69,108],[9760,160,72,88],[9920,160,76,124],[10080,480,74,92],[10560,240,72,70],[10800,240,71,62],[11040,480,69,84],[11520,1440,65,66],[12960,480,64,42],[13440,480,67,96],[13920,480,71,100],[14400,240,74,88],[14640,240,71,74],[14880,1200,69,90],[16080,240,72,94],[16320,480,71,80],[16800,480,69,76],[17520,240,65,100],[18000,240,69,86],[18240,720,67,72],[18960,240,64,64],[19200,240,76,70],[19440,240,74,78],[19680,240,72,86],[19920,240,71,94],[20160,240,69,102],[20400,240,67,110],[20640,480,64,116],[21120,1920,69,88]];
// Guofeng example: 8-bar D-major pentatonic melody, 72bpm.
const EXAMPLE_GUOFENG = [[0,960,74,92],[960,480,78,84],[1440,480,76,78],[1920,720,74,88],[2640,240,71,70],[2880,960,69,80],[3840,480,71,76],[4320,480,74,86],[4800,960,76,90],[5760,1440,78,96],[7200,480,76,74],[7680,480,74,84],[8160,480,71,72],[8640,480,69,78],[9120,480,71,82],[9600,1920,69,88],[11520,480,66,74],[12000,480,69,80],[12480,960,71,86],[13440,1920,74,94]];
export function exampleIR(kind = "pop") {
  if (kind === "guofeng") {
    return {
      bpm: 72, bpmFromFile: true, tempoCount: 1, timeSignature: [4, 4], ppq: 480, bars: 8,
      sourceName: "古风示例旋律（D 宫五声）",
      trackInfo: { totalGroups: 1, chosenName: "示例", chosenChannel: 0, chosenNotes: EXAMPLE_GUOFENG.length },
      tracks: [{ id: "melody", name: "旋律", locked: true,
        notes: EXAMPLE_GUOFENG.map(([s, d, p, v]) => ({ startTick: s, durTicks: d, pitch: p, velocity: v })) }],
    };
  }
  return {
    bpm: 96, bpmFromFile: true, tempoCount: 1, timeSignature: [4, 4], ppq: 480, bars: 12,
    sourceName: "示例旋律（A 小调）",
    trackInfo: { totalGroups: 1, chosenName: "示例", chosenChannel: 0, chosenNotes: EXAMPLE.length },
    tracks: [{ id: "melody", name: "旋律", locked: true,
      notes: EXAMPLE.map(([s, d, p, v]) => ({ startTick: s, durTicks: d, pitch: p, velocity: v })) }],
  };
}

// ---------- Key detection (Krumhansl-Schmuckler) ----------
const MAJ_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
export function detectKey(notes) {
  const hist = new Array(12).fill(0);
  for (const n of notes) hist[n.pitch % 12] += n.durTicks * (0.5 + n.velocity / 127);
  let best = null;
  for (const [mode, profile] of [["major", MAJ_PROFILE], ["minor", MIN_PROFILE]]) {
    for (let tonic = 0; tonic < 12; tonic++) {
      let score = 0;
      for (let pc = 0; pc < 12; pc++) score += hist[pc] * profile[(pc - tonic + 12) % 12];
      if (!best || score > best.score) best = { tonic, mode, score };
    }
  }
  return best;
}
export const keyLabel = (k) => `${NOTE_NAMES[k.tonic]} ${k.mode === "major" ? "大调" : "小调"}`;

// ---------- Arrangement engine ----------
const MAJ_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MIN_SCALE = [0, 2, 3, 5, 7, 8, 10]; // natural minor
const MAJ_QUALITY = ["maj", "min", "min", "maj", "maj", "min", "dim"];
const MIN_QUALITY = ["min", "dim", "maj", "min", "min", "maj", "maj"];
// Common-progression transition priors (degree -> degree), higher = more likely.
const TRANSITIONS = {
  0: { 0: 1, 1: 2, 2: 1, 3: 3, 4: 3, 5: 3, 6: 0 },
  1: { 0: 1, 3: 2, 4: 3, 6: 2 },
  2: { 3: 2, 5: 3, 1: 1 },
  3: { 0: 3, 1: 2, 4: 3, 5: 1 },
  4: { 0: 4, 5: 3, 3: 1, 1: 1 },
  5: { 0: 2, 1: 3, 3: 3, 4: 2 },
  6: { 0: 3, 2: 2 },
};

function chordCandidates(key, style) {
  if (style === "guofeng") {
    // Pentatonic roots, open voicings (root+fifth+ninth), no thirds.
    const pent = key.mode === "major" ? [0, 2, 4, 7, 9] : [0, 3, 5, 7, 10];
    return pent.map((deg, i) => {
      // Ninth only if it stays inside the pentatonic scale, else octave.
      const ninthPc = (key.tonic + deg + 14) % 12;
      const ivs = pent.includes((ninthPc - key.tonic + 12) % 12) ? [0, 7, 14] : [0, 7, 12];
      return {
        degree: i, rootPc: (key.tonic + deg) % 12,
        pcs: ivs.map(iv => (key.tonic + deg + iv) % 12),
        intervals: ivs, tonic: i === 0,
      };
    });
  }
  const scale = key.mode === "major" ? MAJ_SCALE : MIN_SCALE;
  const quality = key.mode === "major" ? MAJ_QUALITY : MIN_QUALITY;
  return scale.map((deg, i) => {
    const third = quality[i] === "maj" ? 4 : 3;
    const fifth = quality[i] === "dim" ? 6 : 7;
    // Harmonic-minor dominant: raise the third of degree 4 in minor.
    const ivs = (key.mode === "minor" && i === 4) ? [0, 4, 7] : [0, third, fifth];
    return {
      degree: i, rootPc: (key.tonic + deg) % 12,
      pcs: ivs.map(iv => (key.tonic + deg + iv) % 12),
      intervals: ivs, tonic: i === 0, dominant: i === 4,
    };
  });
}

// Deterministic PRNG so a seed always reproduces the same arrangement variant.
export function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function chooseChords(ir, key, style, seed = 1) {
  const rng = mulberry32(seed * 7919 + 13);
  // Small per-bar/candidate jitter: variants explore nearby progressions
  // without ever picking a chord that fights the melody.
  const jitter = [];
  for (let b = 0; b < ir.bars; b++) jitter.push(chordCandidates(key, style).map(() => (rng() - 0.5) * 1.1));
  const melody = ir.tracks[0].notes;
  const ticksPerBar = ir.ppq * ir.timeSignature[0] * 4 / ir.timeSignature[1];
  const cands = chordCandidates(key, style);
  // Per-bar melody pitch-class weights (clipped to the bar).
  const barWeights = [];
  for (let b = 0; b < ir.bars; b++) {
    const w = new Array(12).fill(0);
    const bs = b * ticksPerBar, be = bs + ticksPerBar;
    for (const n of melody) {
      const s = Math.max(n.startTick, bs), e = Math.min(n.startTick + n.durTicks, be);
      if (e > s) w[n.pitch % 12] += (e - s) / ir.ppq;
    }
    barWeights.push(w);
  }
  const fit = (b, c) => {
    const w = barWeights[b];
    let s = 0;
    for (let pc = 0; pc < 12; pc++) {
      if (!w[pc]) continue;
      if (pc === c.rootPc) s += w[pc] * 1.6;
      else if (c.pcs.includes(pc)) s += w[pc] * 1.2;
      else s -= w[pc] * 0.9;
    }
    if (b === 0 && c.tonic) s += 2.5;
    if (b === ir.bars - 1 && c.tonic) s += 2.0;
    if (b === ir.bars - 2 && c.dominant) s += 1.0;
    return s + (jitter[b]?.[c.degree] ?? 0);
  };
  // Dynamic programming over bars.
  let dp = cands.map(c => ({ score: fit(0, c), path: [c] }));
  for (let b = 1; b < ir.bars; b++) {
    dp = cands.map(c => {
      let best = null;
      for (const prev of dp) {
        const last = prev.path[prev.path.length - 1];
        const trans = style === "guofeng"
          ? (last.degree === c.degree ? 0.4 : 0.8)
          : (TRANSITIONS[last.degree]?.[c.degree] ?? 0) * 0.35;
        const score = prev.score + fit(b, c) + trans;
        if (!best || score > best.score) best = { score, path: [...prev.path, c] };
      }
      return best;
    });
  }
  return dp.reduce((a, b) => (b.score > a.score ? b : a)).path;
}

const nearPitch = (pc, target) => {
  let p = target + ((pc - target) % 12 + 12) % 12;
  if (p - target > 6) p -= 12;
  return p;
};

export function arrange(ir, { style = "pop", key = null, density = 0.55, seed = 1 } = {}) {
  const melody = ir.tracks[0];
  const usedKey = key ?? detectKey(melody.notes);
  const chordsPerBar = chooseChords(ir, usedKey, style, seed);
  const ppq = ir.ppq;
  const quartersPerBar = ir.timeSignature[0] * 4 / ir.timeSignature[1];
  const barTicks = ppq * quartersPerBar;
  const chords = [], bass = [], drums = [];
  const d = Math.max(0, Math.min(1, density));
  // Density layers are nested sets: every event at a lower density also
  // exists at a higher one, so event count grows monotonically with the slider.
  const mid = d >= 0.34, high = d >= 0.68, full = d >= 0.88;
  const vel = (v) => Math.max(1, Math.min(127, Math.round(v * (0.78 + 0.4 * d))));
  const add = (arr, bar, beat, durBeats, pitch, velocity) => {
    if (beat >= quartersPerBar) return;
    arr.push({
      startTick: Math.round(bar * barTicks + beat * ppq),
      durTicks: Math.max(30, Math.round(Math.min(durBeats, quartersPerBar - beat) * ppq)),
      pitch, velocity: vel(velocity),
    });
  };
  const firstMelodyBeat = melody.notes.length ? melody.notes[0].startTick / ppq : 0;
  const introSkipBeat = firstMelodyBeat >= 2 ? Math.floor(firstMelodyBeat) : 0;

  for (let b = 0; b < ir.bars; b++) {
    const c = chordsPerBar[b];
    const rng = mulberry32(seed * 104729 + b * 1299709 + style.length * 31);
    const root = nearPitch(c.rootPc, 57);
    // Seeded voicing variant: drop the top note an octave, or lift the root.
    const voicing = c.intervals.map(iv => root + iv);
    const vRoll = rng();
    if (vRoll < 0.3) voicing[voicing.length - 1] -= 12;
    else if (vRoll > 0.75) voicing[0] += 12;
    const bassRoot = nearPitch(c.rootPc, 43);
    const fifth = bassRoot + 7 > 55 ? bassRoot - 5 : bassRoot + 7;
    // Seeded bass colour note: fifth, octave, or approach from below.
    const colour = [fifth, bassRoot + 12, bassRoot - 1][Math.floor(rng() * 3)];
    const skip = b === 0 ? introSkipBeat : 0;
    const at = (beat) => beat >= skip;

    if (style === "pop") {
      for (const p of voicing) if (at(0)) add(chords, b, 0, mid ? 1.95 : quartersPerBar - 0.05, p, 50);
      if (mid) for (const p of voicing) if (at(2)) add(chords, b, 2, 1.95, p, 48);
      if (high) for (const beat of [1, 3]) if (at(beat))
        for (const p of voicing.slice(1)) add(chords, b, beat, 0.45, p + 12, 40);
      if (full && at(3.5)) add(chords, b, 3.5, 0.45, voicing[voicing.length - 1] + 12, 44);
      if (at(0)) add(bass, b, 0, 0.45, bassRoot, 92);
      if (at(2)) add(bass, b, 2, 0.45, colour, 84);
      if (mid) {
        if (at(1.5)) add(bass, b, 1.5, 0.4, bassRoot, 72);
        if (at(3.5)) add(bass, b, 3.5, 0.4, bassRoot, 70);
      }
      if (high) for (const beat of [0.5, 2.5]) if (at(beat)) add(bass, b, beat, 0.35, bassRoot + 12, 62);
      if (b > 0 || skip === 0) {
        if (at(0)) add(drums, b, 0, 0.25, 36, 108);
        if (at(1)) add(drums, b, 1, 0.25, 38, 98);
        if (mid) {
          if (at(2)) add(drums, b, 2, 0.25, 36, 106);
          if (at(3)) add(drums, b, 3, 0.25, 38, 96);
          for (let beat = 0; beat < quartersPerBar; beat++)
            if (at(beat)) add(drums, b, beat, 0.12, 42, 60);
        }
        if (high) for (let e = 1; e < quartersPerBar * 2; e += 2)
          if (at(e / 2)) add(drums, b, e / 2, 0.12, 42, 42);
        if (full) {
          if (at(3.5)) add(drums, b, 3.5, 0.2, 46, 58);
          if (rng() < 0.6 && at(3.75)) add(drums, b, 3.75, 0.12, 38, 70); // seeded fill
        }
      }
    } else if (style === "electronic") {
      const arpBase = [...voicing, voicing[1] + 12, voicing[2] + 12, voicing[1] + 12];
      const arp = rng() < 0.5 ? arpBase : [...arpBase].reverse(); // seeded arp direction
      const arpStep = mid ? 0.5 : 1;
      for (let beat = 0; beat < quartersPerBar; beat += arpStep)
        if (at(beat)) add(chords, b, beat, 0.42, arp[Math.round(beat / arpStep) % arp.length], beat % 1 ? 58 : 72);
      if (high) for (let beat = 0.25; beat < quartersPerBar; beat += 0.5)
        if (at(beat)) add(chords, b, beat, 0.2, arp[Math.floor(beat * 2) % arp.length] + 12, 44);
      for (let beat = 0; beat < quartersPerBar; beat++)
        if (at(beat)) add(bass, b, beat, 0.4, bassRoot, 96);
      if (mid) for (let beat = 0.5; beat < quartersPerBar; beat += 1)
        if (at(beat)) add(bass, b, beat, 0.4, colour === fifth ? bassRoot + 12 : colour, 78);
      if (high) for (let beat = 0.25; beat < quartersPerBar; beat += 1)
        if (at(beat)) add(bass, b, beat, 0.18, bassRoot, 58);
      for (let beat = 0; beat < quartersPerBar; beat++)
        if (at(beat)) add(drums, b, beat, 0.25, 36, 112);
      for (const beat of [1, 3]) if (at(beat)) add(drums, b, beat, 0.25, 38, 100);
      if (mid) for (let beat = 0.5; beat < quartersPerBar; beat += 1)
        if (at(beat)) add(drums, b, beat, 0.2, 46, 66);
      if (high) for (let beat = 0; beat < quartersPerBar; beat += 0.5)
        if (at(beat)) add(drums, b, beat, 0.1, 42, beat % 1 ? 40 : 52);
      if (full && rng() < 0.6 && at(3.75)) add(drums, b, 3.75, 0.12, 38, 76);
    } else { // guofeng: sparse open chords, root/fifth bass, light percussion
      if (skip < quartersPerBar)
        for (const p of voicing) add(chords, b, Math.max(0, skip), quartersPerBar - skip - 0.05, p, 44);
      if (high && at(2)) for (const p of voicing.slice(1)) add(chords, b, 2, 1.9, p, 38);
      if (full) for (const beat of [1, 3]) if (at(beat))
        add(chords, b, beat, 0.9, voicing[Math.floor(rng() * voicing.length)] + 12, 40);
      if (at(0)) add(bass, b, 0, 1.8, bassRoot, 78);
      if (mid && at(2) && quartersPerBar > 2) add(bass, b, 2, 1.8, colour === bassRoot - 1 ? fifth : colour, 66);
      if (high && at(3) && quartersPerBar > 3) add(bass, b, 3, 0.9, bassRoot + 12, 54);
      if (b > 0) {
        add(drums, b, 0, 0.3, 36, 72);
        if (mid && quartersPerBar > 2) add(drums, b, 2, 0.15, 42, 52);
        if (high && b % 2 === 1 && quartersPerBar > 3) add(drums, b, 3.5, 0.12, 42, 44);
        if (full && rng() < 0.5 && quartersPerBar > 3) add(drums, b, 3, 0.12, 42, 40);
      }
    }
  }
  const out = {
    ...ir,
    tracks: [
      { ...melody, notes: melody.notes.map(n => ({ ...n })) },
      { id: "chords", name: "和弦", locked: false, notes: chords },
      { id: "bass", name: "贝斯", locked: false, notes: bass },
      { id: "drums", name: "鼓", locked: false, notes: drums },
    ],
  };
  return { ir: out, key: usedKey, chordsPerBar: chordsPerBar.map(c => NOTE_NAMES[c.rootPc]) };
}

// ---------- IR -> Walzer ScoreV2 (direct construction, route b) ----------
const VOICES = {
  pop: {
    melody: { wave: "sine", gain: 0.55, params: { fmi: 1.2, fmh: 2, attack: 0.004, decay: 0.6, sustain: 0.12, release: 0.45, cutoff: 9000, room: 0.25 } },
    chords: { wave: "supersaw", gain: 0.15, params: { attack: 0.45, decay: 0.7, sustain: 0.65, release: 1.8, cutoff: 1800, unison: 3, detune: 0.14, spread: 0.5, room: 0.35 } },
    bass: { wave: "sawtooth", gain: 0.38, params: { attack: 0.008, decay: 0.22, sustain: 0.25, release: 0.09, cutoff: 950 } },
  },
  electronic: {
    melody: { wave: "square", gain: 0.32, params: { attack: 0.003, decay: 0.35, sustain: 0.3, release: 0.25, cutoff: 5200, room: 0.2 } },
    chords: { wave: "sawtooth", gain: 0.2, params: { attack: 0.005, decay: 0.28, sustain: 0.2, release: 0.3, cutoff: 3400, room: 0.3 } },
    bass: { wave: "sawtooth", gain: 0.42, params: { attack: 0.004, decay: 0.18, sustain: 0.35, release: 0.06, cutoff: 700 } },
  },
  guofeng: {
    melody: { wave: "sine", gain: 0.55, params: { fmi: 0.8, fmh: 3, attack: 0.002, decay: 0.9, sustain: 0.05, release: 0.8, cutoff: 8000, room: 0.45 } },
    chords: { wave: "triangle", gain: 0.3, params: { attack: 0.6, decay: 1.2, sustain: 0.5, release: 2.2, cutoff: 2200, room: 0.5 } },
    bass: { wave: "sine", gain: 0.5, params: { attack: 0.01, decay: 0.8, sustain: 0.3, release: 0.6, cutoff: 600, room: 0.3 } },
  },
};
const DRUM_WAVE = {
  36: ["kick", { attack: 0.001, decay: 0.35, sustain: 0, release: 0.02 }],
  38: ["snare", { attack: 0.001, decay: 0.16, sustain: 0, release: 0.02 }],
  42: ["hat", { attack: 0.001, decay: 0.045, sustain: 0, release: 0.005 }],
  46: ["hat", { attack: 0.001, decay: 0.3, sustain: 0, release: 0.08 }],
};

export function irToScore(ir, { style = "pop", title = "codetone", trackLevels = {} } = {}) {
  const secPerTick = 60 / ir.bpm / ir.ppq;
  const quartersPerBar = ir.timeSignature[0] * 4 / ir.timeSignature[1];
  const voices = VOICES[style] ?? VOICES.pop;
  const events = [];
  ir.tracks.forEach((track, ti) => {
    const level = trackLevels[track.id] ?? 1;
    for (const n of track.notes) {
      let wave, params, gain;
      if (track.id === "drums") {
        [wave, params] = DRUM_WAVE[n.pitch] ?? DRUM_WAVE[42];
        gain = 0.8;
      } else {
        const v = voices[track.id] ?? voices.melody;
        wave = v.wave; params = v.params; gain = v.gain;
      }
      events.push({
        t: +(n.startTick * secPerTick).toFixed(6),
        d: +(n.durTicks * secPerTick).toFixed(6),
        track: ti, src: { wave }, note: n.pitch,
        p: { ...params, gain: +(gain * level).toFixed(4), velocity: +(n.velocity / 127).toFixed(4) },
      });
    }
  });
  events.sort((a, b) => a.t - b.t || a.track - b.track);
  return {
    version: 2, title,
    cps: ir.bpm / 60 / quartersPerBar, cycles: ir.bars,
    seconds: ir.bars * quartersPerBar * 60 / ir.bpm,
    loop: false, tail: 2.5, beatsPerCycle: quartersPerBar,
    tracks: ir.tracks.map(t => ({ name: t.id })), orbits: [{}], events,
  };
}

// ---------- MIDI export ----------
function vlqBytes(v) {
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) { bytes.unshift((v & 0x7f) | 0x80); v >>= 7; }
  return bytes;
}
export function irToMidi(ir) {
  const chunks = [];
  const push32 = (arr, v) => arr.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const push16 = (arr, v) => arr.push((v >>> 8) & 255, v & 255);
  const header = [..."MThd"].map(c => c.charCodeAt(0));
  push32(header, 6); push16(header, 1); push16(header, ir.tracks.length + 1); push16(header, ir.ppq);
  chunks.push(header);
  // Conductor track: tempo + time signature.
  const mpq = Math.round(60_000_000 / ir.bpm);
  const denPow = Math.round(Math.log2(ir.timeSignature[1]));
  const cond = [0, 0xff, 0x51, 3, (mpq >> 16) & 255, (mpq >> 8) & 255, mpq & 255,
    0, 0xff, 0x58, 4, ir.timeSignature[0], denPow, 24, 8, 0, 0xff, 0x2f, 0];
  const condChunk = [..."MTrk"].map(c => c.charCodeAt(0));
  push32(condChunk, cond.length); condChunk.push(...cond);
  chunks.push(condChunk);
  const programs = { melody: 0, chords: 48, bass: 33, drums: 0 };
  ir.tracks.forEach((track, ti) => {
    const ch = track.id === "drums" ? 9 : ti;
    const evs = [];
    for (const n of track.notes) {
      evs.push({ tick: n.startTick, bytes: [0x90 | ch, n.pitch, Math.max(1, Math.min(127, n.velocity))] });
      evs.push({ tick: n.startTick + n.durTicks, bytes: [0x80 | ch, n.pitch, 0] });
    }
    evs.sort((a, b) => a.tick - b.tick || a.bytes[0] - b.bytes[0]);
    const data = [0, 0xc0 | ch, programs[track.id] ?? 0];
    let last = 0;
    for (const e of evs) { data.push(...vlqBytes(e.tick - last), ...e.bytes); last = e.tick; }
    data.push(0, 0xff, 0x2f, 0);
    const chunk = [..."MTrk"].map(c => c.charCodeAt(0));
    push32(chunk, data.length); chunk.push(...data);
    chunks.push(chunk);
  });
  return new Blob(chunks.map(c => new Uint8Array(c)), { type: "audio/midi" });
}

// ---------- WAV render via Walzer engine WASM (same ABI as spike) ----------
export async function renderWav(score, wasmUrl, onProgress = () => {}) {
  const bytes = await (await fetch(wasmUrl)).arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports;
  const sr = 48000;
  const json = new TextEncoder().encode(JSON.stringify(score));
  const ptr = ex.music_alloc(json.length);
  new Uint8Array(ex.memory.buffer, ptr, json.length).set(json);
  const handle = ex.music_new();
  const rc = ex.music_load(handle, ptr, json.length, sr);
  if (rc !== 0) {
    const ep = ex.music_error_ptr(handle), el = ex.music_error_len(handle);
    throw new Error("引擎加载失败：" + new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ep, el)));
  }
  const totalFrames = Math.ceil((score.seconds + (score.tail ?? 0)) * sr);
  const pcm = new Int16Array(totalFrames * 2);
  let done = 0, peak = 0;
  while (done < totalFrames) {
    // Chunk must stay <= 4096 frames: larger requests render silence (verified).
    const chunk = Math.min(4096, totalFrames - done);
    const out = ex.music_render(handle, chunk);
    const buf = new Float32Array(ex.memory.buffer, out, chunk * 2);
    for (let i = 0; i < chunk * 2; i++) {
      const v = Math.max(-1, Math.min(1, buf[i]));
      peak = Math.max(peak, Math.abs(v));
      pcm[done * 2 + i] = Math.round(v * 32767);
    }
    done += chunk;
    if (done % (4096 * 64) < 4096) { onProgress(done / totalFrames); await new Promise(r => setTimeout(r, 0)); }
    if (ex.music_ended(handle)) break;
  }
  const dataLen = done * 4;
  const head = new DataView(new ArrayBuffer(44));
  const wstr = (off, s) => { for (let i = 0; i < s.length; i++) head.setUint8(off + i, s.charCodeAt(i)); };
  wstr(0, "RIFF"); head.setUint32(4, 36 + dataLen, true); wstr(8, "WAVEfmt ");
  head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 2, true);
  head.setUint32(24, sr, true); head.setUint32(28, sr * 4, true);
  head.setUint16(32, 4, true); head.setUint16(34, 16, true);
  wstr(36, "data"); head.setUint32(40, dataLen, true);
  return { blob: new Blob([head.buffer, pcm.buffer.slice(0, dataLen)], { type: "audio/wav" }),
           seconds: done / sr, peak };
}

// ---------- WAV render for compiled Walzer programs (sampled examples) ----------
// The engine ABI takes one JSON score, so sampled assets must travel inline
// as PCM arrays. Fetch each source file once, decode it with Web Audio,
// trim it to the longest gate that uses it (+ ring-out), and inline it.
// `audioBase` is Walzer's AUDIO_URL: bundled sources are relative paths
// under it. Throws with the failing URL when a sample cannot be fetched.
export async function renderCompiledWav(compiled, wasmUrl, audioBase, onProgress = () => {}) {
  const { score, sources } = compiled;
  const byUrl = new Map();
  for (const [id, src] of Object.entries(sources)) {
    const url = src.bundled ? audioBase + src.url.split("/").pop() : src.url;
    if (!byUrl.has(url)) byUrl.set(url, []);
    byUrl.get(url).push([id, src]);
  }
  const decodeCtx = new OfflineAudioContext(2, 1, 48000);
  const decode = async (buf) => {
    const audio = await decodeCtx.decodeAudioData(buf.slice(0));
    return { sampleRate: audio.sampleRate,
             data: audio.getChannelData(0),
             right: audio.numberOfChannels > 1 ? audio.getChannelData(1) : undefined };
  };
  // Longest gate per asset, so 6 s piano zones do not all ship in full.
  const need = {};
  for (const e of score.events) {
    if (!("sample" in e.src)) continue;
    const ring = e.src.loop ? e.src.loop[1] + 0.5 : e.d + 1.0;
    need[e.src.sample] = Math.max(need[e.src.sample] ?? 0, ring);
  }
  const assets = {};
  let doneFiles = 0;
  for (const [url, entries] of byUrl) {
    onProgress(doneFiles / Math.max(1, byUrl.size) * 0.5);
    let res;
    try { res = await fetch(url); } catch { throw new Error(`采样下载失败：${url}`); }
    if (!res.ok) throw new Error(`采样下载失败（${res.status}）：${url}`);
    const buf = await res.arrayBuffer();
    let zones = null;
    if (entries[0][1].format === "webaudiofont") {
      // Zones are base64 audio in file:'…' fields, in zone order.
      const text = new TextDecoder().decode(buf);
      zones = [...text.matchAll(/file:'([A-Za-z0-9+/=]+)'/g)].map(m => m[1]);
    }
    for (const [id, src] of entries) {
      let pcm;
      if (zones) {
        const b64 = zones[src.zone ?? 0];
        if (!b64) throw new Error(`采样区缺失：${id}`);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        pcm = await decode(bytes.buffer);
      } else {
        pcm = await decode(buf);
      }
      const maxFrames = Math.min(pcm.data.length,
        Math.ceil((need[id] ?? pcm.data.length / pcm.sampleRate) * pcm.sampleRate));
      const round = (ch) => Array.from(ch.subarray(0, maxFrames), v => Math.round(Math.max(-0.999, Math.min(0.999, v)) * 1e4) / 1e4);
      assets[id] = {
        sampleRate: pcm.sampleRate, frames: maxFrames,
        channels: pcm.right ? 2 : 1, license: src.license,
        data: round(pcm.data),
        ...(pcm.right ? { right: round(pcm.right) } : {}),
      };
    }
    doneFiles++;
  }
  // Clamp sustain loops to the decoded length (MP3 padding shifts it a
  // hair; the engine rejects a loop that ends past the asset).
  const events = score.events.map(e => {
    if (!("sample" in e.src) || !e.src.loop) return e;
    const a = assets[e.src.sample];
    if (!a) return e;
    const len = a.frames / a.sampleRate;
    const [lo, hi] = e.src.loop;
    if (lo >= 0 && hi > lo && hi <= len) return e;
    const end = Math.min(hi, len), start = Math.max(0, Math.min(lo, end - 0.01));
    if (end - start < 0.005) { const { loop, ...src } = e.src; return { ...e, src }; }
    return { ...e, src: { ...e.src, loop: [start, end] } };
  });
  const inline = { ...score, events, assets };
  return renderWav(inline, wasmUrl, p => onProgress(0.5 + p * 0.5));
}
