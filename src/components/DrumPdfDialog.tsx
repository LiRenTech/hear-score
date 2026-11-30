import { useEffect, useRef, useState } from "react";
import { Download, LoaderCircle, X } from "lucide-react";
import type { DrumHit } from "../lib/drums";
import { buildDrumScore, METERS, type DrumScore, type DrumScoreOptions, type Meter } from "../lib/drum-score";
import type { ScoreDocument } from "../lib/drum-score-pdf";

interface Props {
  hits: DrumHit[];
  title: string;
  bpm: number;
  offset: number;
  onClose: () => void;
}
export default function DrumPdfDialog({ hits, title, bpm, offset, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState<DrumScoreOptions>({ title, bpm, offset, meter: "4/4", subdivision: 16 });
  const [score, setScore] = useState<DrumScore | null>(null);
  const [document, setDocument] = useState<ScoreDocument | null>(null);
  const [rendering, setRendering] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("正在准备乐谱…");
  const [error, setError] = useState("");
  const change = (next: DrumScoreOptions) => { setRendering(true); setOptions(next); };
  useEffect(() => { dialogRef.current?.showModal(); }, []);
  useEffect(() => {
    let active = true;
    setRendering(true); setError(""); setDocument(null); setScore(null);
    previewRef.current?.replaceChildren();
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const next = buildDrumScore(hits, options);
          const { renderDrumScoreDocument } = await import("../lib/drum-score-pdf");
          if (!active) return;
          const rendered = await renderDrumScoreDocument(next, (text) => { if (active) setStatus(text); });
          if (!active) return;
          previewRef.current?.replaceChildren(...rendered.pages);
          setScore(next); setDocument(rendered);
          setStatus(`${next.measures.length} 小节 · ${rendered.pages.length} 页 · A4 纵向`);
        } catch (e) {
          if (active) setError(e instanceof Error ? e.message : "乐谱生成失败，请重试。");
        } finally { if (active) setRendering(false); }
      })();
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [hits, options]);
  const save = async () => {
    if (!document || rendering || saving) return;
    setSaving(true); setError("");
    try { await document.save(); setStatus(`已导出 ${document.pages.length} 页 PDF`); }
    catch { setError("PDF 导出失败，请重试。"); }
    finally { setSaving(false); }
  };
  return <dialog ref={dialogRef} className="drum-pdf-dialog" aria-labelledby="drum-pdf-title"
    onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
    <header className="drum-pdf-heading">
      <div><h2 id="drum-pdf-title">导出架子鼓谱</h2><p>五线打击乐谱 · A4 打印版</p></div>
      <button aria-label="关闭 PDF 导出" disabled={saving} onClick={onClose}><X size={21} /></button>
    </header>
    <div className="drum-pdf-body">
      <aside className="drum-pdf-options">
        <fieldset disabled={saving}>
          <label>乐谱标题<input autoFocus value={options.title} maxLength={80}
            onChange={(e) => change({ ...options, title: e.target.value })} /></label>
          <label>拍号<select aria-label="拍号" value={options.meter} onChange={(e) => change({ ...options, meter: e.target.value as Meter })}>
            {METERS.map((meter) => <option key={meter} value={meter}>{meter}</option>)}
          </select></label>
          <label>节奏精度<select aria-label="节奏精度" value={options.subdivision} onChange={(e) => change({ ...options, subdivision: Number(e.target.value) as 8 | 16 })}>
            <option value={16}>十六分音符 · 保留细节</option><option value={8}>八分音符 · 简化节奏</option>
          </select></label>
        </fieldset>
        <dl><div><dt>参考速度</dt><dd>{bpm} BPM</dd></div><div><dt>首拍位置</dt><dd>{offset} 秒</dd></div><div><dt>当前落点</dt><dd>{hits.length} 个</dd></div></dl>
        <p>速度与首拍位置沿用页面设置。落点按所选精度量化，同鼓件同格合并；只影响 PDF，播放和 MIDI 保持原时间。</p>
        {score && score.mergedCount > 0 && <p className="drum-pdf-notice">有 {score.mergedCount} 个相近落点合并到同一格，可选择更细精度保留更多细节。</p>}
        {score && score.pickupBars > 0 && <p className="drum-pdf-notice">首拍之前的鼓点已保留在第 1 小节之前，共 {score.pickupBars} 小节。</p>}
        <p>谱面包含底鼓、军鼓和镲类。分类来自当前检测结果，镲类暂不细分；打印前请对照原音校对。</p>
      </aside>
      <section className="drum-pdf-preview" aria-label="PDF 打印预览" aria-busy={rendering}>
        {rendering && <div className="drum-pdf-loading"><LoaderCircle size={22} className="spin" />{status}</div>}
        {error && <p role="alert" className="drum-pdf-error">{error}</p>}
        <div ref={previewRef} className="drum-pdf-pages" />
      </section>
    </div>
    <footer className="drum-pdf-footer">
      <span role="status" aria-live="polite">{error ? "请检查设置后重试" : status}</span>
      <button className="drum-pdf-download" disabled={rendering || saving || !document} onClick={() => void save()}>
        {saving ? <LoaderCircle size={16} className="spin" /> : <Download size={16} />}{saving ? "正在导出…" : "下载 PDF"}
      </button>
    </footer>
  </dialog>;
}
