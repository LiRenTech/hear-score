import type { DrumHit, DrumKind } from "./drums";

export const METERS = ["4/4", "3/4", "2/4", "6/8"] as const;
export type Meter = typeof METERS[number];
export interface DrumScoreOptions {
  title: string;
  bpm: number;
  offset: number;
  meter: Meter;
  subdivision: 8 | 16;
}
export const DRUM_NOTATION: Record<DrumKind, { name: string; key: string; voice: 0 | 1 }> = {
  kick: { name: "底鼓", key: "f/4", voice: 1 },
  snare: { name: "军鼓", key: "c/5", voice: 0 },
  hihat: { name: "镲类", key: "g/5/x2", voice: 0 },
};
export interface DrumScoreEvent {
  tick: number;
  ticks: number;
  duration: string;
  dots: number;
  kinds: DrumKind[];
}
export interface DrumScoreMeasure { number: number; voices: [DrumScoreEvent[], DrumScoreEvent[]] }
export interface DrumScore {
  options: DrumScoreOptions;
  measures: DrumScoreMeasure[];
  hitCount: number;
  mergedCount: number;
  pickupBars: number;
}
const VALUES = [
  { ticks: 6, duration: "q", dots: 1 },
  { ticks: 4, duration: "q", dots: 0 },
  { ticks: 3, duration: "8", dots: 1 },
  { ticks: 2, duration: "8", dots: 0 },
  { ticks: 1, duration: "16", dots: 0 },
];

/** A tick is one sixteenth note. Quantization affects the printed copy only. */
export function buildDrumScore(hits: DrumHit[], options: DrumScoreOptions): DrumScore {
  if (!Number.isFinite(options.bpm) || options.bpm < 40 || options.bpm > 240)
    throw new Error("请设置 40–240 之间的导出速度。");
  if (!Number.isFinite(options.offset) || options.offset < 0 || options.offset > 300)
    throw new Error("首拍位置应为 0–300 秒。");
  if (!METERS.includes(options.meter) || ![8, 16].includes(options.subdivision))
    throw new Error("不支持的拍号或节奏精度。");
  if (!hits.length) throw new Error("没有可导出的鼓点，请降低落点过滤后重试。");
  const [numerator, denominator] = options.meter.split("/").map(Number);
  const barTicks = numerator * 16 / denominator;
  const beatTicks = denominator === 8 ? 6 : 4;
  const grid = 16 / options.subdivision;
  const quantized = new Map<number, Set<DrumKind>>();
  let minTick = 0, maxTick = -Infinity, mergedCount = 0;
  for (const hit of hits) {
    if (!Number.isFinite(hit.time) || hit.time < 0 || hit.time > 300 || !Object.hasOwn(DRUM_NOTATION, hit.kind))
      throw new Error("鼓点数据无效，无法生成乐谱。");
    const tick = Math.round((hit.time - options.offset) * options.bpm / 60 * 4 / grid) * grid;
    const chord = quantized.get(tick) ?? new Set<DrumKind>();
    if (chord.has(hit.kind)) mergedCount++;
    chord.add(hit.kind);
    quantized.set(tick, chord);
    minTick = Math.min(minTick, tick); maxTick = Math.max(maxTick, tick);
  }
  // Keep pre-downbeat hits in preceding bars instead of dropping/clamping them.
  const pickupBars = Math.ceil(-minTick / barTicks);
  const firstTick = -pickupBars * barTicks;
  const measureCount = Math.ceil((maxTick + grid - firstTick) / barTicks);
  const measures: DrumScoreMeasure[] = [];
  for (let bar = 0; bar < measureCount; bar++) {
    const barStart = firstTick + bar * barTicks;
    const barEnd = barStart + barTicks;
    const voices = ([0, 1] as const).map((voice) => {
      const onsets: { tick: number; kinds: DrumKind[] }[] = [];
      for (let tick = barStart; tick < barEnd; tick += grid) {
        const kinds = [...(quantized.get(tick) ?? [])].filter((kind) => DRUM_NOTATION[kind].voice === voice)
          .sort((a, b) => DRUM_NOTATION[a].key.localeCompare(DRUM_NOTATION[b].key));
        if (kinds.length) onsets.push({ tick, kinds });
      }
      if (!onsets.length) return [{ tick: barStart, ticks: barTicks, duration: "w", dots: 0, kinds: [] }];
      const events: DrumScoreEvent[] = [];
      for (let tick = barStart; tick < barEnd;) {
        const beatEnd = Math.min(barEnd, barStart + (Math.floor((tick - barStart) / beatTicks) + 1) * beatTicks);
        const onset = onsets.find((n) => n.tick === tick);
        const nextStart = onsets.find((n) => n.tick > tick)?.tick ?? barEnd;
        const until = Math.min(beatEnd, nextStart);
        const value = VALUES.find((v) => v.ticks <= until - tick &&
          ((tick - barStart) % v.ticks === 0 || (v.dots && (tick - barStart) % beatTicks === 0)))!;
        events.push({ tick, ...value, kinds: onset?.kinds ?? [] });
        tick += value.ticks;
      }
      return events;
    }) as [DrumScoreEvent[], DrumScoreEvent[]];
    measures.push({ number: bar + 1 - pickupBars, voices });
  }
  return { options: { ...options }, measures, hitCount: hits.length - mergedCount, mergedCount, pickupBars };
}
