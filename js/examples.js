// Capability-test examples: each one probes a different corner of the Walzer
// engine (sampled piano / GM orchestra + orchestral percussion / VCSL /
// synth effects chain). They are authored as Walzer programs and compiled
// with compileProgram at load time, so sound-name resolution (zones, roots,
// loops, asset URLs) stays Walzer's job; codetone only plays the result.
// Track names match the app's four tracks so the piano roll, track rail and
// transport keep working unchanged.
import { note, chord, sound, song, stack } from "../vendor/walzer/index.js";

export const CAPABILITY_EXAMPLES = [
  {
    id: "grand-piano",
    label: "采样钢琴",
    title: "能力测试 · 采样钢琴（grand）",
    chords: ["Am7", "Fmaj7", "Cmaj7", "G6", "Am7", "Fmaj7", "E7", "Am7"],
    build: () => song({ title: "codetone 采样钢琴", bpm: 84, bars: 8, loop: false, tail: 3 }, {
      // Velocity layers via accent(): the same phrase swells and recedes.
      melody: note("e5 c5 a4 b4 c5 d5 e5 g5").sound("grand").gain(0.55)
        .accent("0.45 0.6 0.8 1 0.9 0.7 0.55 0.4").room(0.35),
      chords: chord("<Am7 Fmaj7 Cmaj7 G6 Am7 Fmaj7 E7 Am7>").voicing()
        .sound("grand").gain(0.3).room(0.35),
      bass: note("<a1 f1 c2 g1 a1 f1 e1 a1>").sound("grand").gain(0.5).room(0.25),
      drums: sound("~ ~ ~ ~"),
    }),
  },
  {
    id: "orchestra-gm",
    label: "管弦 GM",
    title: "能力测试 · 管弦 GM + 打击乐",
    chords: ["Cmaj7", "Am7", "Fmaj7", "G6", "Cmaj7", "Am7", "Dm7", "G6"],
    build: () => song({ title: "codetone 管弦 GM", bpm: 76, bars: 8, loop: false, tail: 3.5 }, {
      melody: stack(
        note("g4 c5 e5 d5 c5 a4 g4 e4").sound("gm_flute").gain(0.5).room(0.45),
        note("e5 g5 c6 b5 a5 e5 d5 c5").sound("gm_trumpet").gain(0.32).room(0.4)
          .during("4-8"),
      ),
      chords: chord("<Cmaj7 Am7 Fmaj7 G6 Cmaj7 Am7 Dm7 G6>").voicing()
        .sound("gm_string_ensemble_1").gain(0.42).room(0.5),
      bass: note("<c2 a1 f1 g1 c2 a1 d2 g1>").sound("gm_cello").gain(0.55).room(0.4),
      drums: stack(
        sound("timpani ~ ~ ~").gain(0.7).room(0.45),
        sound("~ ~ tubularBells ~").gain(0.4).room(0.55),
        sound("gong ~ ~ cymbalSwell").gain(0.5).room(0.5).during("6-8"),
      ),
    }),
  },
  {
    id: "vcsl",
    label: "VCSL 乐器",
    title: "能力测试 · VCSL 采样",
    chords: ["D", "Bm", "G", "A", "D", "Bm", "G", "A"],
    build: () => song({ title: "codetone VCSL", bpm: 92, bars: 8, loop: false, tail: 3 }, {
      melody: note("d5 f#5 a5 b5 a5 f#5 e5 d5").sound("dantranh").gain(1.5).room(0.4),
      chords: note("[d3,f#3,a3] ~ [b2,d3,f#3] ~").sound("harpsichord").gain(1.3).room(0.4),
      bass: note("<d2 b1 g1 a1 d2 b1 g1 a1>").sound("balafon").gain(1.5).room(0.3),
      drums: stack(
        sound("woodblock ~ woodblock ~").gain(0.9),
        sound("~ shaker_large ~ shaker_large").gain(0.8),
        sound("cajon ~ ~ cajon").gain(0.9).during("4-8"),
      ),
    }),
  },
  {
    id: "fx-chain",
    label: "效果链",
    title: "能力测试 · 合成效果链",
    chords: ["Am", "Am", "F", "G", "Am", "Am", "F", "E"],
    build: () => song({ title: "codetone 效果链", bpm: 112, bars: 8, loop: false, tail: 3 }, {
      // Chorus + dotted delay send + reverb + filter envelope on one lead.
      melody: note("a4 c5 e5 a5 g5 e5 c5 b4").sound("supersaw").gain(0.3)
        .set({ chorus: 0.75, delay: 0.45, delaytime: 0.375, delayfeedback: 0.45,
               room: 0.5, lpenv: 2.5, cutoff: 700, lpattack: 0.005,
               lpdecay: 0.18, lpsustain: 0.1, unison: 5, detune: 0.2, spread: 0.7 }),
      chords: chord("<Am Am F G Am Am F E>").voicing().sound("pad").gain(0.5)
        .set({ phaserrate: 0.4, phaserdepth: 0.7, chorus: 0.5, room: 0.55, tremolo: 2, tremolodepth: 0.35 }),
      // Sidechain: the bass ducks under every kick.
      bass: note("a1 a1 a1 a1").sound("bass").gain(0.6).duck(0.65),
      drums: stack(
        sound("kickSynth ~ kickSynth ~").gain(0.9),
        sound("~ hatSynth ~ hatSynth").gain(0.5),
        sound("~ ~ snareSynth ~").gain(0.6).during("4-8"),
      ),
    }),
  },
];
