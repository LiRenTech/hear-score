import assert from "node:assert/strict";
import test from "node:test";
import type { MidiTrack, Note } from "../types";
import { METERS } from "./meter";
import {
  buildMelodyScore, estimateKey, estimateTempo, initialSettings, KEYS,
  numberedPitch, staffPitch, tickAt,
} from "./melody-score";
import { layoutScore } from "./score-layout";

const note = (pitch: number, start: number, duration = 0.5, confidence = 0.9): Note =>
  ({ pitch, start, duration, confidence });
const midi: MidiTrack = { kind: "midi", name: "score.mid", duration: 6, notes: [],
  tempos: [{ time: 0, bpm: 120 }, { time: 2, bpm: 60 }], meter: "3/4", key: "G" };

test("movable degrees, octave dots and staff spellings preserve chromatic pitch", () => {
  assert.deepEqual(numberedPitch(72, "C"), { digit: 1, octave: 1, accidental: "" });
  assert.deepEqual(numberedPitch(60, "D"), { digit: 6, octave: -1, accidental: "♯" });
  assert.equal(staffPitch(70, "F"), "bb/4");
  assert.equal(staffPitch(66, "G"), "f#/4");
  assert.equal(staffPitch(65, "F#"), "e#/4");
  for (const key of KEYS) for (let pitch = 0; pitch < 128; pitch++) {
    const { digit, accidental, octave } = numberedPitch(pitch, key);
    const alteration = accidental === "♯" ? 1 : accidental === "♭" ? -1 : 0;
    assert.equal(60 + KEYS.indexOf(key) + octave * 12 + [0, 2, 4, 5, 7, 9, 11][digit - 1] + alteration, pitch);
    const [name, register] = staffPitch(pitch, key).split("/");
    const natural = [0, 2, 4, 5, 7, 9, 11]["cdefgab".indexOf(name[0])];
    assert.equal((Number(register) + 1) * 12 + natural + (name[1] === "#" ? 1 : name[1] === "b" ? -1 : 0), pitch);
  }
});

test("tempo and key estimation handle an introduction, onset jitter and chords", () => {
  const pitches = [67, 69, 71, 72, 74, 76, 78, 79];
  const notes = pitches.map((pitch, i) => note(pitch, 0.35 + i * 0.55 + (i % 2) * 0.01));
  assert.equal(estimateKey(notes), "G");
  assert.ok(Math.abs(estimateTempo(notes.flatMap(n => [n, note(n.pitch - 12, n.start + 0.016)])) - 109) <= 1);
  assert.equal(estimateTempo(notes.slice(0, 2)), 110);
});

test("melody favors a strong coherent voice, retains re-attacks and leaves original timing untouched", () => {
  const notes = [note(48, 0.31, 1), note(72, 0.32), note(96, 0.32, 0.08, 0.3),
    note(45, 0.55, 0.22, 0.4), note(72, 0.82), note(74, 1.31)];
  const copy = structuredClone(notes);
  const score = buildMelodyScore(notes, 2, "numbered", initialSettings(), 120);
  const attacks = score.measures[0].voices[0].filter(e => e.pitches.length && !e.from.length);
  assert.deepEqual(attacks.map(e => e.pitches), [[72], [72], [74]]);
  assert.deepEqual(attacks.map(e => score.times[e.tick]), [0.32, 0.82, 1.31]);
  assert.deepEqual(notes, copy);
});

test("MIDI tempo changes map playback seconds to beat positions in both directions", () => {
  const settings = initialSettings(midi);
  assert.equal(settings.meter, "3/4");
  assert.equal(settings.key, "G");
  assert.equal(settings.part, "all");
  const score = buildMelodyScore([note(60, 0), note(62, 2), note(64, 5, 1)], 6, "staff", settings, 110, midi);
  assert.equal(score.times[16], 2);
  assert.equal(score.times[28], 5);
  assert.equal(tickAt(score.times, 4.99), 27);
  assert.equal(tickAt(score.times, 5), 28);
  assert.equal(tickAt(score.times, -1), 0);
});

test("simultaneous chords, held notes, rests and cross-bar ties survive both renderers", () => {
  const notes = [note(43, 0, 3), note(67, 0, 2.5), note(71, 0, 0.5), note(72, 0.5, 0.5)];
  for (const mode of ["staff", "numbered"] as const) {
    const score = buildMelodyScore(notes, 4, mode, { ...initialSettings(), part: "all" }, 120);
    assert.deepEqual(score.clefs, ["treble", "bass"]);
    const [first, second] = score.measures;
    assert.deepEqual(first.voices[0][0].pitches, [67, 71]);
    assert.deepEqual(first.voices[0][1].pitches, [67, 72]);
    assert.deepEqual(first.voices[0][1].from, [67]);
    assert.deepEqual(first.voices[1].at(-1)?.to, [43]);
    assert.deepEqual(second.voices[1][0].from, [43]);
    assert.deepEqual(second.voices[1].at(-1)?.pitches, []);
    if (mode === "numbered") assert.deepEqual(first.voices[1].map(e => e.ticks), [4, 4, 4, 4]);
  }
  assert.deepEqual(buildMelodyScore([note(42, 0)], 1, "staff", initialSettings(), 120).clefs, ["bass"]);
});

test("every voice fills each measure for all meters and subdivisions, including silent bars", () => {
  const notes = [note(68, 0, 0.23), note(72, 0.24, 1.8), note(40, 0.29, 1.83), note(67, 7.8, 1.1)];
  for (const mode of ["staff", "numbered"] as const) for (const meter of METERS) for (const subdivision of [8, 16] as const) {
    const score = buildMelodyScore(notes, 9, mode, { ...initialSettings(), part: "all", meter, subdivision }, 120);
    for (const bar of score.measures) for (const voice of bar.voices) {
      let tick = bar.tick;
      for (const event of voice) {
        assert.equal(event.tick, tick);
        assert.equal(event.ticks % (16 / subdivision), 0);
        tick += event.ticks;
      }
      assert.equal(tick, bar.tick + score.barTicks);
    }
    assert.ok(score.times.every((time, i) => !i || time > score.times[i - 1]));
  }
});

test("dense five-minute scores wrap without losing bars at desktop and phone widths", () => {
  const notes = Array.from({ length: 2400 }, (_, i) => note(45 + i % 39, i / 8, 0.125));
  const score = buildMelodyScore(notes, 300, "staff", { ...initialSettings(), part: "all" }, 120);
  assert.equal(score.measures.length, 150);
  for (const width of [312, 1000, 1920]) {
    const lines = layoutScore(score, "staff", width);
    assert.deepEqual(lines.flatMap(line => line.bars.map(b => b.index)), score.measures.map(b => b.index));
    for (const [i, line] of lines.entries()) {
      assert.ok(line.bars.length <= 4);
      assert.ok(line.bars.every(b => b.x >= 0 && b.x + b.width <= line.width + 0.001));
      if (i) assert.ok(line.top >= lines[i - 1].top + lines[i - 1].height * width / lines[i - 1].width - 0.001);
    }
  }
});

test("a contiguous weak decay is merged only in the audio melody, and rounded seeks highlight the right note", () => {
  const notes = [note(60, 0.35, 0.4), note(60, 0.75, 0.13, 0.5), note(62, 0.905578231)];
  const melody = buildMelodyScore(notes, 1.5, "numbered", initialSettings(), 109);
  const all = buildMelodyScore(notes, 1.5, "numbered", { ...initialSettings(), part: "all" }, 109);
  const attacks = (score: typeof melody) => score.measures[0].voices[0].filter(e => e.pitches.length && !e.from.length);
  assert.deepEqual(attacks(melody).map(e => e.pitches), [[60], [62]]);
  assert.equal(attacks(all).length, 3);
  assert.equal(tickAt(melody.times, 0.905578), attacks(melody)[1].tick);
});
