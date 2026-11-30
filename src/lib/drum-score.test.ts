import assert from "node:assert/strict";
import test from "node:test";
import { buildDrumScore, METERS, type DrumScoreOptions } from "./drum-score";
import type { DrumHit, DrumKind } from "./drums";

const options: DrumScoreOptions = { title: "鼓谱测试", bpm: 120, offset: 0.5, meter: "4/4", subdivision: 16 };
const hit = (time: number, kind: DrumKind = "kick"): DrumHit => ({ time, kind, strength: 0.8 });

test("drum notation keeps simultaneous hits in aligned voices and does not mutate the source", () => {
  const hits = [hit(0.49), hit(0.51, "hihat"), hit(1.01, "snare"), hit(1.02, "hihat")];
  const before = structuredClone(hits);
  const score = buildDrumScore(hits, options);
  assert.deepEqual(hits, before);
  assert.equal(score.hitCount, 4);
  assert.equal(score.measures.length, 1);
  assert.equal(score.measures[0].voices[0][0].tick, 0);
  assert.equal(score.measures[0].voices[1][0].tick, 0);
  assert.deepEqual(score.measures[0].voices[0].find((e) => e.tick === 4)?.kinds, ["snare", "hihat"]);
});

test("quantization merges only the same drum at the same grid position", () => {
  const hits = [hit(0.5), hit(0.6), hit(0.6, "snare")];
  const fine = buildDrumScore(hits, options);
  const coarse = buildDrumScore(hits, { ...options, subdivision: 8 });
  assert.equal(fine.hitCount, 3);
  assert.equal(fine.mergedCount, 0);
  assert.equal(coarse.hitCount, 2);
  assert.equal(coarse.mergedCount, 1);
});

test("each voice fills every bar for all meters, including rests and the final bar", () => {
  for (const meter of METERS) for (const subdivision of [8, 16] as const) {
    const score = buildDrumScore([hit(0.51), hit(2.1, "snare"), hit(8.6, "hihat")], { ...options, meter, subdivision });
    const [num, den] = meter.split("/").map(Number);
    for (const measure of score.measures) for (const voice of measure.voices) {
      assert.equal(voice.reduce((sum, e) => sum + e.ticks, 0), num * 16 / den, `${meter} bar ${measure.number}`);
      for (let i = 1; i < voice.length; i++) assert.equal(voice[i].tick, voice[i - 1].tick + voice[i - 1].ticks);
    }
    assert.equal(score.measures.flatMap((m) => m.voices.flat()).reduce((sum, e) => sum + e.kinds.length, 0), 3);
  }
});

test("bar-boundary hits move into the next bar without a trailing empty measure", () => {
  const score = buildDrumScore([hit(0.5), hit(2.49, "snare"), hit(2.5, "hihat")], options);
  assert.equal(score.measures.length, 2);
  assert.deepEqual(score.measures[1].voices[0][0].kinds, ["snare", "hihat"]);
  assert.equal(buildDrumScore([hit(2.375)], options).measures.length, 1);
});

test("pre-downbeat hits survive in preceding bars while onset jitter quantizes to beat one", () => {
  const score = buildDrumScore([hit(0), hit(0.5, "snare")], options);
  assert.equal(score.pickupBars, 1);
  assert.deepEqual(score.measures.map((m) => m.number), [0, 1]);
  assert.equal(score.measures[0].voices[1].find((e) => e.kinds.length)?.tick, -4);
  assert.equal(buildDrumScore([hit(0.485)], options).pickupBars, 0);
});

test("compound meter groups three eighth notes and represents dotted durations", () => {
  const score = buildDrumScore([hit(0.5), hit(1.25)], { ...options, meter: "6/8" });
  assert.deepEqual(score.measures[0].voices[1].map((e) => [e.ticks, e.dots]), [[6, 1], [6, 1]]);
});

test("empty and malformed input fail clearly; full-length dense material keeps all attacks", () => {
  assert.throws(() => buildDrumScore([], options), /没有可导出/);
  assert.throws(() => buildDrumScore([hit(NaN)], options), /无效/);
  assert.throws(() => buildDrumScore([hit(1)], { ...options, bpm: Infinity }), /速度/);
  assert.throws(() => buildDrumScore([hit(1)], { ...options, offset: -1 }), /首拍/);
  const hits = Array.from({ length: 4800 }, (_, i) => hit(i / 16, i % 2 ? "snare" : "hihat"));
  const score = buildDrumScore(hits, { ...options, bpm: 240, offset: 0 });
  assert.equal(score.measures.length, 300);
  assert.equal(score.hitCount, 4800);
  assert.equal(score.measures.flatMap((m) => m.voices.flat()).reduce((n, e) => n + e.kinds.length, 0), 4800);
});
