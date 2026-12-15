import type { Measure, MelodyScore, ScoreMode } from "./melody-score";

export interface PlacedMeasure extends Measure { x: number; width: number }
export interface ScoreLine {
  bars: PlacedMeasure[];
  top: number;
  width: number;
  height: number;
  baselines: number[];
}

// Lay out whole measures, reserving space for clefs and accidentals on each
// system. A dense measure can scale down on its own without shrinking the rest.
export function layoutScore(score: MelodyScore, mode: ScoreMode, available: number) {
  const staff = mode === "staff";
  const lines: ScoreLine[] = [];
  let bars: PlacedMeasure[] = [];
  let top = 0;
  const margin = staff && score.clefs.length === 2 ? 18 : 3;
  const prefix = staff ? 64 + (score.key === "C" ? 0 : 55) : 0;
  function finish() {
    if (!bars.length) return;
    const used = bars.reduce((n, b) => n + b.width, margin + 5);
    const width = Math.max(used, available);
    const final = bars.at(-1)!.index === score.measures.length - 1;
    const extra = Math.min(final ? 120 : Infinity, (width - used) / bars.length);
    let x = margin, high = 0, low = 127;
    const stacks = score.clefs.map(() => 1);
    for (const bar of bars) {
      bar.x = x;
      bar.width += extra;
      x += bar.width;
      for (const [v, voice] of bar.voices.entries()) for (const event of voice) {
        stacks[v] = Math.max(stacks[v], event.pitches.length);
        for (const pitch of event.pitches) { high = Math.max(high, pitch); low = Math.min(low, pitch); }
      }
    }
    const upper = score.clefs[0] === "treble" ? 77 : 57;
    const lower = score.clefs.at(-1) === "treble" ? 64 : 43;
    let y = 0;
    const baselines = stacks.map((stack, i) => {
      if (staff) return 66 + Math.max(0, high - upper - 6) * 3 + i * 103;
      y += (i ? 82 : 69) + (stack - 1) * 40;
      return y;
    });
    const height = baselines.at(-1)! + (staff ? 93 + Math.max(0, lower - low - 6) * 3 : 48);
    lines.push({ bars, top, width, height, baselines });
    top += height * available / width;
    bars = [];
  }
  let used = margin + 5;
  for (const measure of score.measures) {
    const ticks = new Set(measure.voices.flat().map(event => event.tick)).size;
    const width = staff ? Math.max(166, 36 + ticks * 33) : Math.max(155, 26 + ticks * 34);
    if (bars.length && (used + width > available || bars.length === 4)) {
      finish();
      used = margin + 5;
    }
    const total = width + (bars.length ? 0 : prefix);
    bars.push({ ...measure, x: 0, width: total });
    used += total;
  }
  finish();
  return lines;
}
