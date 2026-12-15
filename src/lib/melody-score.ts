import type { MidiTrack, Note } from "../types";
import { METERS, type Meter } from "./meter";

export const KEYS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const SCALE = [0, 2, 4, 5, 7, 9, 11];
const LETTERS = "cdefgab";
export type ScoreMode = "numbered" | "staff";
export interface ScoreSettings {
  part: "melody" | "all";
  key: string;
  meter: Meter;
  subdivision: 8 | 16;
  autoTempo: boolean;
}
export function initialSettings(midi?: MidiTrack): ScoreSettings {
  return {
    part: midi ? "all" : "melody",
    key: midi?.key && KEYS.includes(midi.key) ? midi.key : "auto",
    meter: METERS.find(m => m === midi?.meter) ?? "4/4",
    subdivision: 16,
    autoTempo: true,
  };
}

export interface ScoreEvent {
  tick: number;
  ticks: number;
  pitches: number[];
  from: number[];
  to: number[];
}
export interface Measure {
  index: number;
  tick: number;
  voices: ScoreEvent[][];
}
export interface MelodyScore {
  key: string;
  estimatedKey: string;
  meter: Meter;
  barTicks: number;
  times: number[];
  measures: Measure[];
  clefs: ("treble" | "bass")[];
}

// Jianpu uses movable do. The relative minor starts on 6 in the same signature.
export function numberedPitch(pitch: number, key: string) {
  const relative = pitch - 60 - KEYS.indexOf(key);
  const semitone = (relative % 12 + 12) % 12;
  const degree = SCALE.findLastIndex(value => value <= semitone);
  const altered = semitone !== SCALE[degree];
  const flat = altered && (key.includes("b") || key === "F");
  return {
    digit: degree + (flat ? 2 : 1),
    accidental: altered ? flat ? "♭" : "♯" : "",
    octave: Math.floor(relative / 12),
  };
}

export function staffPitch(pitch: number, key: string) {
  const { digit } = numberedPitch(pitch, key);
  const letter = (LETTERS.indexOf(key[0].toLowerCase()) + digit - 1) % 7;
  const octave = Math.floor(pitch / 12) - 1;
  const diff = pitch % 12 - SCALE[letter];
  if (Math.abs(diff) <= 1) return LETTERS[letter] + ["b", "", "#"][diff + 1] + "/" + octave;
  // Prefer natural enharmonics over double accidentals in chromatic passages.
  const names = ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"];
  return names[pitch % 12] + "/" + octave;
}

export function estimateKey(notes: Note[]) {
  const histogram = Array<number>(12).fill(0);
  for (const n of notes) histogram[n.pitch % 12] += Math.min(n.duration, 2) * n.confidence;
  // Favor diatonic pitches, then the tonic triad.
  const weights = [1.22, -1, 1, -1, 1.08, 1, -1, 1.12, -1, 1.06, -1, 1];
  const values = KEYS.map((_, tonic) => histogram.reduce((total, weight, pitch) =>
    total + weight * weights[(pitch + 12 - tonic) % 12], 0));
  return KEYS[values.indexOf(Math.max(...values))];
}

// Score the periodicity of attacks, merging simultaneous notes before voting.
// The second harmonic also gives weight to off-beat eighth notes.
export function estimateTempo(notes: Note[]) {
  const attacks: number[] = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    if (attacks.length && n.start - attacks.at(-1)! < 0.055) continue;
    attacks.push(n.start);
    if (attacks.length >= 320 || n.start - attacks[0] > 45) break;
  }
  if (attacks.length < 4) return 110;
  let best = 0, bpm = 110;
  for (let candidate = 60; candidate <= 180; candidate += 0.5) {
    let x = 0, y = 0, xx = 0, yy = 0;
    for (const t of attacks) {
      const angle = (t - attacks[0]) * Math.PI * candidate / 30;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      x += cos; y += sin;
      xx += cos * cos - sin * sin; yy += 2 * cos * sin;
    }
    const prior = 1 - 0.28 * Math.abs(Math.log2(candidate / 110));
    const score = (Math.hypot(x, y) + 0.55 * Math.hypot(xx, yy)) * prior;
    if (score > best) { best = score; bpm = candidate; }
  }
  return bpm;
}

// Sixteenths are the common unit for both renderers. The transport always uses
// seconds, including through MIDI tempo changes and the unmetered audio lead-in.
function grid(notes: Note[], duration: number, bpm: number, barTicks: number, midi?: MidiTrack) {
  const changes = midi?.tempos.filter(t => t.time >= 0 && t.time < duration &&
    t.bpm >= 1 && t.bpm <= 600) ?? [];
  const offset = midi ? 0 : (notes[0]?.start ?? 0) % (barTicks * 15 / bpm);
  const times: number[] = [];
  let time = offset, step = 15 / (midi ? 120 : bpm), index = 0;
  while (time <= duration + 0.000001) {
    times.push(time);
    let fraction = 1;
    while (index < changes.length && changes[index].time <= time + fraction * step) {
      const change = changes[index++];
      fraction -= (change.time - time) / step;
      time = change.time;
      step = 15 / change.bpm;
    }
    time += fraction * step;
  }
  // Include enough space for the last note and a complete final measure.
  for (let i = 0; i < 18; i++) { times.push(time); time += step; }
  return times;
}

export function tickAt(times: number[], time: number) {
  let lo = 0, hi = times.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    // HTMLMediaElement can truncate a seek target to whole microseconds.
    if (times[mid] <= time + 0.000001) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

interface Span extends Note { tick: number; end: number }
function quantize(notes: Note[], times: number[], settings: ScoreSettings, audio: boolean) {
  const unit = 16 / settings.subdivision;
  const snap = (time: number) => {
    const tick = Math.floor(tickAt(times, time) / unit) * unit;
    return time - times[tick] > times[tick + unit] - time ? tick + unit : tick;
  };
  const chords = new Map<number, Map<number, Span>>();
  for (const n of notes) {
    const tick = snap(n.start), end = Math.max(tick + unit, snap(n.start + n.duration));
    const chord = chords.get(tick) ?? new Map<number, Span>();
    const old = chord.get(n.pitch);
    if (!old || end > old.end) chord.set(n.pitch, { ...n, tick, end });
    chords.set(tick, chord);
  }
  const spans: Span[] = [];
  for (const chord of chords.values()) {
    const candidates = [...chord.values()];
    if (settings.part === "all") {
      spans.push(...candidates);
      continue;
    }
    // Prefer prominent sustained upper notes but discourage large jumps to
    // isolated harmonics and bass attacks beneath a still-sounding melody.
    const prev = spans.at(-1);
    const nearby = prev && prev.end + 4 >= candidates[0].tick;
    const weight = (n: Span) => n.confidence * 3 + Math.min(1, n.duration * 2) +
      Math.max(-1, Math.min(1, (n.pitch - 60) / 16)) -
      (nearby ? Math.min(1.5, Math.abs(n.pitch - prev.pitch) * 0.065) : 0);
    const best = candidates.reduce((a, b) => weight(a) >= weight(b) ? a : b);
    if (prev && prev.end > best.tick && best.pitch < prev.pitch - 7 && best.confidence < prev.confidence + 0.15)
      continue;
    if (prev) {
      // A fading note can be split into a strong attack and a short, weaker
      // tail. Keep distinct re-attacks and every original note in "all" mode.
      const gap = best.start - prev.start - prev.duration;
      if (audio && best.pitch === prev.pitch && Math.abs(gap) < 0.02 &&
        best.duration < 0.16 && best.duration * 2 < prev.duration && best.confidence < prev.confidence * 0.8) {
        prev.end = Math.max(prev.end, best.end);
        prev.duration = best.start + best.duration - prev.start;
        continue;
      }
      if (prev.end > best.tick) prev.end = best.tick;
      // Close tiny transcription gaps in an otherwise legato line.
      if (audio && best.tick - prev.end === 1 && gap < 0.14)
        prev.end = best.tick;
    }
    spans.push(best);
  }
  return spans;
}

function voice(spans: Span[], bars: number, barTicks: number, beat: number, numbered: boolean) {
  const starts = new Map<number, Span[]>();
  for (const n of spans) {
    const group = starts.get(n.tick) ?? [];
    group.push(n);
    starts.set(n.tick, group);
  }
  const active = new Map<number, Span>();
  const events: ScoreEvent[][] = [];
  for (let bar = 0; bar < bars; bar++) {
    const result: ScoreEvent[] = [];
    const barEnd = (bar + 1) * barTicks;
    for (let tick = bar * barTicks; tick < barEnd;) {
      for (const [pitch, n] of active) if (n.end <= tick) active.delete(pitch);
      for (const n of starts.get(tick) ?? []) active.set(n.pitch, n);
      let until = tick + 1;
      while (until < barEnd && !starts.has(until)) until++;
      for (const n of active.values()) until = Math.min(until, n.end);
      const pitches = [...active.keys()].sort((a, b) => a - b);
      const withinBeat = (tick % barTicks) % beat;
      const limit = Math.min(until - tick, withinBeat ? beat - withinBeat : barTicks);
      const values = numbered ? [6, 4, 3, 2, 1] : [16, 12, 8, 6, 4, 3, 2, 1];
      const ticks = values.find(len => len <= limit &&
        (len !== 6 || beat === 6 || (pitches.length && (!numbered || limit === 6))))!;
      const from = pitches.filter(p => active.get(p)!.tick < tick);
      const to = pitches.filter(p => active.get(p)!.end > tick + ticks &&
        !starts.get(tick + ticks)?.some(n => n.pitch === p));
      result.push({ tick, ticks, pitches, from, to });
      tick += ticks;
    }
    events.push(result);
  }
  return events;
}

export function buildMelodyScore(input: Note[], duration: number, mode: ScoreMode, settings: ScoreSettings,
  bpm: number, midi?: MidiTrack): MelodyScore {
  const notes = [...input].sort((a, b) => a.start - b.start);
  const [num, den] = settings.meter.split("/").map(Number);
  const barTicks = num * 16 / den;
  const times = grid(notes, duration, bpm, barTicks, midi);
  const spans = quantize(notes, times, settings, !midi);
  const estimatedKey = estimateKey(spans);
  const key = settings.key === "auto" ? estimatedKey : settings.key;
  const lastTick = spans.reduce((last, n) => Math.max(last, n.end), 1);
  // Short tails after the final release should not produce another empty system.
  const bars = Math.max(Math.ceil(lastTick / barTicks), Math.floor(tickAt(times, duration) / barTicks));
  while (times.length <= bars * barTicks) times.push(times.at(-1)! * 2 - times.at(-2)!);
  // Map the engraved attack back to the actual performance for seeking and highlighting.
  const attacks = new Map<number, number>();
  for (const n of spans) attacks.set(n.tick, Math.min(attacks.get(n.tick) ?? Infinity, n.start));
  for (const [tick, start] of attacks) times[tick] = start;
  if (settings.subdivision === 8) {
    for (let tick = 1; tick < times.length - 1; tick += 2) times[tick] = (times[tick - 1] + times[tick + 1]) / 2;
  }
  const low = spans.some(n => n.pitch < 55);
  const high = spans.some(n => n.pitch > 65);
  const clefs: MelodyScore["clefs"] = low && high && settings.part === "all"
    ? ["treble", "bass"] : [low && !high ? "bass" : "treble"];
  const parts = clefs.map((clef) => voice(clefs.length === 1 ? spans :
    spans.filter(n => (n.pitch >= 60) === (clef === "treble")), bars, barTicks, den === 8 ? 6 : 4, mode === "numbered"));
  const measures = Array.from({ length: bars }, (_, index) => ({
    index, tick: index * barTicks, voices: parts.map(part => part[index]),
  }));
  return { key, estimatedKey, meter: settings.meter, times, barTicks, measures, clefs };
}
