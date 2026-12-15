import { numberedPitch, type MelodyScore, type ScoreEvent } from "../lib/melody-score";
import type { PlacedMeasure, ScoreLine } from "../lib/score-layout";

// Share columns across the two parts. Reserve a minimum gap even when a
// sixteenth follows a dotted note or carries an accidental.
function columns(bar: PlacedMeasure, barTicks: number) {
  const ticks = [...new Set(bar.voices.flat().map(event => event.tick))].sort((a, b) => a - b);
  const weights = ticks.map((tick, i) => Math.sqrt((ticks[i + 1] ?? bar.tick + barTicks) - tick));
  const spare = (bar.width - 12 - 29 * ticks.length) / weights.reduce((a, b) => a + b);
  let x = bar.x + 6;
  return new Map(ticks.map((tick, i) => {
    const gap = 29 + weights[i] * spare;
    x += gap;
    return [tick, x - gap / 2];
  }));
}

function Digits({ event, x, y, signature, dash, underlines }: {
  event: ScoreEvent; x: number; y: number; signature: string; dash: boolean; underlines: number;
}) {
  if (!event.pitches.length) return <text x={x} y={y} className="numbered-rest">0</text>;
  if (dash) return <text x={x} y={y}>–</text>;
  return event.pitches.map((pitch, j) => {
    const { digit, octave, accidental } = numberedPitch(pitch, signature);
    const cy = y - j * 40;
    return <g key={pitch}>
      <text x={x} y={cy}>{digit}</text>
      {accidental && <text className="numbered-alteration" x={x - 11} y={cy - 6}>{accidental}</text>}
      {Array.from({ length: Math.abs(octave) }, (_, k) =>
        <circle key={k} cx={x} cy={octave > 0 ? cy - 15 - k * 5 : cy + 15 + k * 5 + (j ? 0 : underlines * 4)} r="1.65" />)}
    </g>;
  });
}

export default function NumberedLine({ line, score }: { line: ScoreLine; score: MelodyScore }) {
  const beat = score.meter === "6/8" ? 6 : 4;
  const bottom = line.baselines.at(-1)! + 19;
  return (
    <svg viewBox={`0 0 ${line.width} ${line.height}`} aria-hidden="true" className="numbered-line">
      {score.clefs.length > 1 && <path d={`M3 39V${bottom}`} stroke="currentColor" />}
      {line.bars.map(bar => {
        const right = bar.x + bar.width;
        const centers = columns(bar, score.barTicks);
        return <g key={bar.index}>
          <path d={`M${right} 39V${bottom}`} stroke="currentColor" strokeWidth="1.2" />
          {bar.index === score.measures.length - 1 &&
            <path d={`M${right - 5} 39V${bottom}`} stroke="currentColor" strokeWidth="2.8" />}
          {bar.voices.map((events, v) => events.map((event, i) => {
            const x = centers.get(event.tick)!, y = line.baselines[v];
            const prev = events[i - 1], next = events[i + 1];
            const underlines = event.ticks === 1 ? 2 : event.ticks < 4 ? 1 : 0;
            const dotted = event.ticks === 3 || event.ticks === 6;
            const dash = event.ticks === 4 && event.from.length === event.pitches.length &&
              !!prev && prev.pitches.length === event.pitches.length;
            const end = event.tick + event.ticks;
            const tieY = v ? line.baselines[v - 1] + 49 : 39;
            const tieX = prev ? centers.get(prev.tick)! : bar.x;
            return <g key={event.tick} data-tick={event.tick} data-until={end} data-x={x} className="score-symbol">
              <Digits event={event} x={x} y={y} signature={score.key} dash={dash} underlines={underlines} />
              {dotted && <circle cx={x + 13} cy={y} r="2" />}
              {Array.from({ length: underlines }, (_, k) => {
                const joinLeft = prev && event.tick % beat && prev.ticks < (k ? 2 : 4);
                const joinRight = next && end % beat && next.ticks < (k ? 2 : 4);
                const left = joinLeft ? (centers.get(prev.tick)! + x) / 2 : x - 9;
                const right = joinRight ? (x + centers.get(next.tick)!) / 2 : x + (dotted ? 16 : 9);
                return <path key={k} d={`M${left} ${y + 13 + k * 4}H${right}`} fill="none" stroke="currentColor" strokeWidth="1.6" />;
              })}
              {event.from.length > 0 && !dash &&
                <path d={`M${tieX} ${tieY} Q${(tieX + x) / 2} ${tieY - 12} ${x} ${tieY}`}
                  fill="none" stroke="currentColor" strokeWidth="1.4" />}
              {!next && event.to.length > 0 &&
                <path d={`M${x} ${tieY} Q${(right + x) / 2} ${tieY - 10} ${right} ${tieY - 4}`}
                  fill="none" stroke="currentColor" strokeWidth="1.4" />}
            </g>;
          }))}
        </g>;
      })}
    </svg>
  );
}
