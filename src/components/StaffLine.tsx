import { useLayoutEffect, useRef, useState } from "react";
import {
  Accidental, Barline, Beam, Dot, Formatter, Renderer, Stave, StaveConnector, StaveNote, StaveTie, Voice,
} from "vexflow/bravura";
import { staffPitch, type MelodyScore, type ScoreEvent } from "../lib/melody-score";
import type { ScoreLine } from "../lib/score-layout";

const durations: Record<number, string> = { 1: "16", 2: "8", 3: "8", 4: "q", 6: "q", 8: "h", 12: "h", 16: "w" };

function engrave(host: HTMLDivElement, line: ScoreLine, score: MelodyScore) {
  const renderer = new Renderer(host, Renderer.Backends.SVG);
  renderer.resize(line.width, line.height);
  const svg = host.querySelector("svg")!;
  // VexFlow sets fixed inline pixel sizes. The enclosing system controls scale.
  svg.style.width = svg.style.height = "100%";
  svg.setAttribute("viewBox", `0 0 ${line.width} ${line.height}`);
  const ctx = renderer.getContext().setFillStyle("currentColor").setStrokeStyle("currentColor");
  const [num, den] = score.meter.split("/").map(Number);
  const previous: { note: StaveNote; event: ScoreEvent }[] = [];
  for (const [i, bar] of line.bars.entries()) {
    const formatter = new Formatter();
    const staves = score.clefs.map((clef, j) => {
      const stave = new Stave(bar.x, line.baselines[j] - 40, bar.width);
      if (!i) stave.addClef(clef).addKeySignature(score.key);
      if (!bar.index) stave.addTimeSignature(score.meter);
      if (bar.index === score.measures.length - 1) stave.setEndBarType(Barline.type.END);
      return stave;
    });
    const start = Math.max(...staves.map(stave => stave.getNoteStartX()));
    for (const stave of staves) stave.setNoteStartX(start).setContext(ctx).draw();
    if (staves.length > 1) {
      const connector = (type: "brace" | "singleLeft" | "singleRight") =>
        new StaveConnector(staves[0], staves[1]).setType(type).setContext(ctx).draw();
      if (!i) { connector("brace"); connector("singleLeft"); }
      connector("singleRight");
    }
    const beams: Beam[] = [];
    const parts = bar.voices.map((events, j) => {
      const clef = score.clefs[j];
      const notes = events.map(event => {
        const rest = !event.pitches.length;
        const dots = [3, 6, 12].includes(event.ticks) ? 1 : 0;
        const note = new StaveNote({
          keys: rest ? [clef === "treble" ? "b/4" : "d/3"] : event.pitches.map(p => staffPitch(p, score.key)),
          duration: durations[event.ticks] + (rest ? "r" : ""),
          clef, dots, auto_stem: true,
        });
        if (dots) Dot.buildAndAttach([note], { all: true });
        return note;
      });
      const voice = new Voice({ num_beats: num, beat_value: den }).addTickables(notes).setStave(staves[j]);
      Accidental.applyAccidentals([voice], score.key);
      beams.push(...Beam.generateBeams(notes, { groups: Beam.getDefaultBeamGroups(score.meter) }));
      formatter.joinVoices([voice]);
      return { notes, voice };
    });
    formatter.format(parts.map(p => p.voice), staves[0].getNoteEndX() - start - 18, { context: ctx });
    parts.forEach(({ voice, notes }, j) => {
      voice.draw(ctx, staves[j]);
      notes.forEach((note, k) => {
        const event = bar.voices[j][k];
        const element = note.getSVGElement()!;
        element.classList.add("score-symbol");
        element.dataset.tick = String(event.tick);
        element.dataset.until = String(event.tick + event.ticks);
        element.dataset.x = String(note.getAbsoluteX() + 6);
        const before = previous[j];
        if (event.from.length) new StaveTie({
          first_note: before?.note, last_note: note,
          first_indices: event.from.map(p => before?.event.pitches.indexOf(p) ?? 0),
          last_indices: event.from.map(p => event.pitches.indexOf(p)),
        }).setContext(ctx).draw();
        if (event.to.length && k === notes.length - 1 && i === line.bars.length - 1) {
          new StaveTie({ first_note: note, first_indices: event.to.map(p => event.pitches.indexOf(p)),
            last_indices: event.to.map(() => 0) }).setContext(ctx).draw();
        }
        previous[j] = { note, event };
      });
    });
    beams.forEach(beam => beam.setContext(ctx).draw());
  }
}

export default function StaffLine({ line, score }: { line: ScoreLine; score: MelodyScore }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    const el = host.current!;
    try {
      engrave(el, line, score);
      setFailed(false);
    } catch (error) {
      console.error("五线谱排版失败", error);
      el.replaceChildren();
      setFailed(true);
    }
    return () => el.replaceChildren();
  }, [line, score]);
  return <>
    <div className="staff-line" ref={host} aria-hidden="true" />
    {failed && <div role="alert" className="notation-message">这行谱面排版失败，请试试主旋律或八分音符。</div>}
  </>;
}
