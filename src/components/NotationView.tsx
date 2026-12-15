import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LocateFixed } from "lucide-react";
import type { Note, Track } from "../types";
import { METERS } from "../lib/meter";
import {
  buildMelodyScore, estimateTempo, KEYS, tickAt,
  type MelodyScore, type ScoreMode, type ScoreSettings,
} from "../lib/melody-score";
import { layoutScore, type ScoreLine } from "../lib/score-layout";
import NumberedLine from "./NumberedLine";
import StaffLine from "./StaffLine";
import Select from "./Select";
import "../notation.css";

interface Props {
  mode: ScoreMode;
  notes: Note[];
  track: Track | null;
  processed: number;
  busy: boolean;
  bpm: number;
  settings: ScoreSettings;
  onChange: (settings: ScoreSettings) => void;
  zoom: number;
  time: number;
  playing: boolean;
  getPlaybackTime: () => number | undefined;
  onSeek: (time: number) => void;
}

const keyName = (key: string) => key.replace("b", "♭").replace("#", "♯");

const Line = memo(function Line({ line, score, mode }: { line: ScoreLine; score: MelodyScore; mode: ScoreMode }) {
  return <>
    {line.bars.map(bar => (
      <span className="measure-label" key={bar.index} data-measure={bar.index}
        style={{ left: `${100 * bar.x / line.width}%` }}>
        {bar.index + 1}
      </span>
    ))}
    {mode === "numbered" ? <NumberedLine line={line} score={score} /> : <StaffLine line={line} score={score} />}
    <div className="notation-cursor" />
  </>;
});

// The engraved spacing is non-linear. Interpolate between the actual notehead
// positions, using both staves when a left-hand attack falls between right-hand notes.
function symbolsIn(row: HTMLElement) {
  return [...row.querySelectorAll<SVGElement>("[data-tick]")].map(element => ({
    element, tick: Number(element.dataset.tick), until: Number(element.dataset.until), x: Number(element.dataset.x),
  })).sort((a, b) => a.tick - b.tick);
}

function Sheet({ score, mode, zoom, playing, getPlaybackTime, time, onSeek, follow, duration }: {
  score: MelodyScore; follow: boolean; duration: number;
} & Pick<Props, "mode" | "zoom" | "playing" | "getPlaybackTime" | "time" | "onSeek">) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [scroll, setScroll] = useState(0);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, []);
  const width = Math.max(1, size.width - 48) / zoom;
  const lines = useMemo(() => layoutScore(score, mode, width), [score, mode, width]);
  const height = (line: ScoreLine) => line.height * width / line.width * zoom;
  const last = lines.at(-1)!;
  const totalHeight = last.top * zoom + height(last);
  const lastLine = useRef<ScoreLine | null>(null);
  // Do not restart the animation on every coarse media timeupdate.
  const pausedTime = playing ? null : time;
  useLayoutEffect(() => { lastLine.current = null; }, [follow, playing]);
  useLayoutEffect(() => {
    const el = viewport.current!;
    let frame = 0, lastTick = -1;
    let current: HTMLElement | null = null;
    let symbols: ReturnType<typeof symbolsIn> = [];
    const update = () => {
      const now = getPlaybackTime() ?? pausedTime ?? 0;
      const tick = Math.min(tickAt(score.times, now), score.measures.length * score.barTicks - 1);
      const bar = Math.floor(tick / score.barTicks);
      const line = lines.find(l => l.bars.at(-1)!.index >= bar)!;
      const first = line.bars[0].index;
      if (lastLine.current !== line && follow) {
        const top = line.top * zoom;
        const bottom = top + line.height * width / line.width * zoom;
        if (top < el.scrollTop || bottom > el.scrollTop + el.clientHeight - 24)
          el.scrollTop = Math.max(0, top - el.clientHeight * 0.18);
      }
      lastLine.current = line;
      const active = now + 0.000001 >= score.times[0] && now < Math.min(duration, score.times[score.measures.length * score.barTicks]);
      const cursorTick = active ? tick : -2;
      if (cursorTick !== lastTick) {
        lastTick = cursorTick;
        const row = el.querySelector<HTMLElement>(`[data-line="${first}"]`);
        if (row !== current) {
          current?.classList.remove("is-current");
          for (const s of symbols) s.element.classList.remove("is-sounding");
          current = row;
          current?.classList.add("is-current");
          symbols = row ? symbolsIn(row) : [];
        }
        for (const s of symbols) s.element.classList.toggle("is-sounding",
          active && s.tick <= tick && tick < s.until);
        el.querySelector(".measure-label.is-active")?.classList.remove("is-active");
        current?.querySelector(`[data-measure="${bar}"]`)?.classList.add("is-active");
      }
      if (current && symbols.length) {
        const left = symbols.findLast(s => s.tick <= tick)!;
        const right = symbols.find(s => s.tick > tick);
        const end = score.times[right?.tick ?? (line.bars.at(-1)!.index + 1) * score.barTicks];
        const start = score.times[left.tick];
        const fraction = Math.max(0, Math.min(1, (now - start) / (end - start)));
        const endBar = line.bars.at(-1)!;
        const x = left.x + ((right?.x ?? endBar.x + endBar.width) - left.x) * fraction;
        current.style.setProperty("--cursor-x", `${x * 100 / line.width}%`);
      }
      if (playing) frame = requestAnimationFrame(update);
    };
    // A newly mounted SVG may be redrawn by React before the first paint.
    frame = requestAnimationFrame(update);
    return () => {
      cancelAnimationFrame(frame);
      current?.classList.remove("is-current");
      for (const s of symbols) s.element.classList.remove("is-sounding");
    };
  }, [lines, width, zoom, score, pausedTime, playing, getPlaybackTime, follow, scroll, duration]);

  return <div className="notation-viewport" ref={viewport} tabIndex={0} role="region"
    aria-label={`${mode === "staff" ? "五线谱" : "简谱"}，共 ${score.measures.length} 小节，点击音符定位，空格播放或暂停`}
    aria-keyshortcuts="Space ArrowLeft ArrowRight Home End"
    onScroll={event => setScroll(event.currentTarget.scrollTop)}
    onKeyDown={e => {
      const current = getPlaybackTime() ?? time;
      const positions: Record<string, number> = { Home: 0, End: duration, ArrowRight: current + 1, ArrowLeft: current - 1 };
      if (e.key in positions) {
        e.preventDefault();
        onSeek(Math.min(duration, Math.max(0, positions[e.key])));
      }
    }}>
    <div className="notation-paper" style={{ height: totalHeight }}>
      {size.width > 0 && lines.map(line => {
        const top = line.top * zoom;
        // Only mount nearby systems. Rendering every VexFlow glyph in a long
        // recording blocks the audio scheduler when a filter or zoom changes.
        if (top > scroll + size.height + 400 || top + height(line) < scroll - 400) return null;
        const index = line.bars[0].index;
        return <div key={index} className="notation-line" data-line={index}
          style={{ top, height: height(line) }}
          onClick={e => {
            viewport.current?.focus({ preventScroll: true });
            const target = (e.target as Element).closest<SVGElement>("[data-tick]");
            if (target) {
              onSeek(Math.min(duration, score.times[Number(target.dataset.tick)]));
              return;
            }
            const bounds = e.currentTarget.getBoundingClientRect();
            const x = (e.clientX - bounds.left) / bounds.width * line.width;
            const nearest = symbolsIn(e.currentTarget).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
            if (nearest) onSeek(Math.min(duration, score.times[nearest.tick]));
          }}>
          <Line line={line} score={score} mode={mode} />
        </div>;
      })}
    </div>
  </div>;
}

export default function NotationView({ mode, notes, track, processed, busy, bpm, settings, onChange, ...player }: Props) {
  const [follow, setFollow] = useState(true);
  const midi = track?.kind === "midi" ? track : undefined;
  const duration = midi?.duration ?? processed;
  const estimated = useMemo(() => midi ? midi.tempos[0]?.bpm ?? 120 : estimateTempo(notes), [notes, midi]);
  const tempo = settings.autoTempo ? estimated : bpm;
  const score = useMemo(() => notes.length ? buildMelodyScore(notes, duration, mode, settings, tempo, midi) : null,
    [notes, duration, mode, settings, tempo, midi]);
  if (!score || !track) return <div className="notation-message">
    {busy ? "正在识别音符，完成第一段后将在这里显示乐谱。" :
      track ? "暂无可显示的音符" : "导入音频或 MIDI，也可以点击「试试示例」查看乐谱。"}
  </div>;
  return <div className="notation">
    <div className="notation-controls">
      <Select label="显示声部" value={settings.part} onChange={part => onChange({ ...settings, part })}
        options={[{ value: "melody", label: "主旋律" }, { value: "all", label: "全部音符" }]} />
      <Select label="调号" value={settings.key} onChange={key => onChange({ ...settings, key })}
        options={[{ value: "auto", label: `自动 · 1 = ${keyName(score.estimatedKey)}` },
          ...KEYS.map(k => ({ value: k, label: `1 = ${keyName(k)}` }))]} />
      <Select label="拍号" value={settings.meter} onChange={meter => onChange({ ...settings, meter })}
        options={METERS.map(m => ({ value: m, label: m }))} />
      <Select label="节奏精度" value={String(settings.subdivision)} onChange={v => onChange({ ...settings, subdivision: v === "8" ? 8 : 16 })}
        options={[{ value: "8", label: "八分音符" }, { value: "16", label: "十六分音符" }]} />
      {midi ? <span className="notation-tempo">{midi.tempos.length > 1 ? "MIDI 变速" : `${Math.round(tempo)} BPM`}</span> :
        <Select label="谱面速度" value={settings.autoTempo ? "auto" : "manual"}
          onChange={value => onChange({ ...settings, autoTempo: value === "auto" })}
          options={[{ value: "auto", label: `估算 · ${estimated} BPM` }, { value: "manual", label: `手动 · ${bpm} BPM` }]} />}
      <button className="notation-follow" aria-pressed={follow} onClick={() => setFollow(!follow)}>
        <LocateFixed size={14} /> 跟随播放
      </button>
    </div>
    <Sheet score={score} mode={mode} follow={follow} duration={track.duration} {...player} />
    <div className="notation-footer">
      <span>共 {score.measures.length} 小节{duration < track.duration ? " · 部分转录" : ""}</span>
      <span>点击音符定位 · 空格播放 / 暂停</span>
    </div>
  </div>;
}
