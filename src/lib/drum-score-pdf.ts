import {
  Barline, Beam, Dot, Formatter, Fraction, Renderer, Stave,
  StaveNote, Stem, Voice,
} from "vexflow/bravura";
import { jsPDF } from "jspdf";
import "svg2pdf.js";
import { DRUM_NOTATION, type DrumScore, type DrumScoreMeasure } from "./drum-score";

const PAGE_WIDTH = 1120;
const PAGE_HEIGHT = 1584;
const MARGIN = 72;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const SYSTEM_HEIGHT = 180;
const NS = "http://www.w3.org/2000/svg";
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
interface EngravedMeasure {
  measure: DrumScoreMeasure;
  voices: Voice[];
  beams: Beam[];
  formatter: Formatter;
  width: number;
}
export interface ScoreDocument {
  pages: SVGSVGElement[];
  save: () => Promise<void>;
}

function element<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

// Rasterize only document labels using the user's installed CJK fonts. All music
// glyphs, staves and beams remain SVG paths, hence vector paths in the PDF.
function label(svg: SVGSVGElement, text: string, x: number, y: number, width: number,
  size = 20, weight = 400, align: CanvasTextAlign = "left") {
  const canvas = document.createElement("canvas");
  const height = size * 1.8;
  canvas.width = Math.ceil(width * 3);
  canvas.height = Math.ceil(height * 3);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器无法绘制乐谱标题。");
  ctx.scale(3, 3);
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#181818";
  let content = text;
  while (ctx.measureText(content).width > width && content.length > 1)
    content = Array.from(content).slice(0, -2).join("") + "…";
  ctx.fillText(content, align === "center" ? width / 2 : align === "right" ? width : 0, height / 2);
  svg.append(element("image", { x, y, width, height, href: canvas.toDataURL("image/png") }));
}

function engraveMeasure(measure: DrumScoreMeasure, score: DrumScore): EngravedMeasure {
  const [num, den] = score.options.meter.split("/").map(Number);
  const notes = measure.voices.map((events, voice) => events.map((event) => {
    const rest = !event.kinds.length;
    const wholeRest = rest && events.length === 1;
    const note = new StaveNote({
      keys: rest ? [voice === 0 ? "d/5" : "g/4"] : event.kinds.map((kind) => DRUM_NOTATION[kind].key),
      duration: event.duration + (rest ? "r" : ""),
      dots: event.dots,
      clef: "percussion",
      stem_direction: voice === 0 ? Stem.UP : Stem.DOWN,
      ...(wholeRest ? { duration_override: new Fraction(num, den), align_center: true } : {}),
    });
    for (let i = 0; i < event.dots; i++) Dot.buildAndAttach([note], { all: true });
    // Hide the unused voice's whole-bar rest; keep one rest in an empty bar.
    if (wholeRest && (voice === 1 || measure.voices[1].some((e) => e.kinds.length))) note.setStyle({ fillStyle: "transparent", strokeStyle: "transparent" });
    return note;
  }));
  const voices = notes.map((part) => new Voice({ num_beats: num, beat_value: den }).addTickables(part));
  const beams = notes.flatMap((part, voice) => Beam.generateBeams(part, {
    groups: Beam.getDefaultBeamGroups(score.options.meter),
    stem_direction: voice === 0 ? Stem.UP : Stem.DOWN,
  }));
  const formatter = new Formatter();
  formatter.joinVoices(voices);
  const width = Math.max(175, formatter.preCalculateMinTotalWidth(voices) + 48);
  return { measure, voices, beams, formatter, width };
}

function renderSystem(measures: EngravedMeasure[], score: DrumScore) {
  const host = document.createElement("div");
  const renderer = new Renderer(host, Renderer.Backends.SVG);
  renderer.resize(CONTENT_WIDTH, SYSTEM_HEIGHT);
  const svg = host.querySelector("svg")!;
  const context = renderer.getContext();
  context.setFillStyle("#111111").setStrokeStyle("#111111");
  const reservedClef = 72;
  const baseWidth = measures.reduce((sum, m) => sum + m.width, reservedClef);
  if (baseWidth > CONTENT_WIDTH)
    throw new Error("某个小节的音符过于密集，请选择八分音符精度后重试。");
  const finalSystem = measures.at(-1)?.measure === score.measures.at(-1);
  const targetWidth = finalSystem ? Math.max(baseWidth, CONTENT_WIDTH * measures.length / 4) : CONTENT_WIDTH;
  const extra = (targetWidth - baseWidth) / measures.length;
  let x = 0;
  for (const [index, item] of measures.entries()) {
    const width = item.width + extra + (index === 0 ? reservedClef : 0);
    const first = index === 0;
    const stave = new Stave(x, 28, width);
    if (first) stave.addClef("percussion");
    if (item.measure === score.measures[0]) stave.addTimeSignature(score.options.meter);
    if (item.measure === score.measures.at(-1)) stave.setEndBarType(Barline.type.END);
    stave.setContext(context).draw();
    label(svg, String(item.measure.number), x + 4, 18, 70, 16);
    item.voices.forEach((voice) => voice.setStave(stave));
    item.formatter.format(item.voices, stave.getNoteEndX() - stave.getNoteStartX() - 18, { context });
    item.voices.forEach((voice) => voice.draw(context, stave));
    item.beams.forEach((beam) => beam.setContext(context).draw());
    x += width;
  }
  svg.setAttribute("viewBox", `0 0 ${CONTENT_WIDTH} ${SYSTEM_HEIGHT}`);
  return svg;
}

function addLegend(page: SVGSVGElement, y: number) {
  label(page, "鼓件图例", MARGIN, y, CONTENT_WIDTH, 18, 600);
  y += 34;
  const columns = 3;
  const cellWidth = CONTENT_WIDTH / columns;
  Object.values(DRUM_NOTATION).forEach((drum, i) => {
    const x = MARGIN + (i % columns) * cellWidth;
    const row = Math.floor(i / columns);
    const host = document.createElement("div");
    const renderer = new Renderer(host, Renderer.Backends.SVG);
    renderer.resize(cellWidth - 10, 112);
    const context = renderer.getContext();
    const stave = new Stave(0, 5, cellWidth - 16).setContext(context).draw();
    const note = new StaveNote({ keys: [drum.key], duration: "q", clef: "percussion", stem_direction: Stem.UP });
    Formatter.FormatAndDraw(context, stave, [note]);
    const svg = host.querySelector("svg")!;
    svg.setAttribute("x", String(x));
    svg.setAttribute("y", String(y + row * 138));
    page.append(svg);
    label(page, drum.name, x, y + row * 138 + 104, cellWidth - 12, 17, 400, "center");
  });
  return y + 138 + 14;
}

export async function renderDrumScoreDocument(score: DrumScore, onProgress?: (text: string) => void): Promise<ScoreDocument> {
  await document.fonts.ready;
  const engraved: EngravedMeasure[] = [];
  for (const [index, measure] of score.measures.entries()) {
    engraved.push(engraveMeasure(measure, score));
    if (index % 24 === 0) {
      onProgress?.(`正在排版 ${index + 1} / ${score.measures.length} 小节…`);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  const systems: EngravedMeasure[][] = [];
  let row: EngravedMeasure[] = [];
  let rowWidth = 72;
  for (const measure of engraved) {
    if (row.length && (rowWidth + measure.width > CONTENT_WIDTH || row.length === 4)) {
      systems.push(row); row = []; rowWidth = 72;
    }
    row.push(measure); rowWidth += measure.width;
  }
  if (row.length) systems.push(row);
  const pages: SVGSVGElement[] = [];
  let page: SVGSVGElement;
  let y = 0;
  const newPage = () => {
    page = element("svg", { xmlns: NS, viewBox: `0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`, width: PAGE_WIDTH, height: PAGE_HEIGHT,
      role: "img", "aria-label": `乐谱第 ${pages.length + 1} 页` });
    page.append(element("rect", { width: PAGE_WIDTH, height: PAGE_HEIGHT, fill: "#ffffff" }));
    const first = pages.length === 0;
    pages.push(page);
    label(page, score.options.title || "未命名乐谱", MARGIN, first ? 50 : 34, CONTENT_WIDTH, first ? 34 : 22, 600, "center");
    if (first) {
      label(page, `架子鼓谱    ${score.options.meter}    BPM ${score.options.bpm}    1/${score.options.subdivision} 量化`,
        MARGIN, 116, CONTENT_WIDTH, 19, 400, "center");
      y = addLegend(page, 174);
      label(page, "根据检测落点整理 · 鼓件分类为估计值，镲类暂不细分", MARGIN, y - 4, CONTENT_WIDTH, 16);
      y += 32;
    } else y = 100;
  };
  newPage();
  for (const [index, system] of systems.entries()) {
    if (y + SYSTEM_HEIGHT > PAGE_HEIGHT - 78) newPage();
    const svg = renderSystem(system, score);
    svg.setAttribute("x", String(MARGIN));
    svg.setAttribute("y", String(y));
    page!.append(svg);
    y += SYSTEM_HEIGHT;
    if (index % 4 === 0) {
      onProgress?.(`正在生成谱面 ${index + 1} / ${systems.length} 行…`);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  pages.forEach((svg, index) => {
    svg.append(element("line", { x1: MARGIN, x2: PAGE_WIDTH - MARGIN, y1: PAGE_HEIGHT - 64, y2: PAGE_HEIGHT - 64,
      stroke: "#cccccc", "stroke-width": 1 }));
    label(svg, "HEARSCORE · 架子鼓谱", MARGIN, PAGE_HEIGHT - 53, 400, 15);
    label(svg, `${index + 1} / ${pages.length}`, PAGE_WIDTH - MARGIN - 200, PAGE_HEIGHT - 53, 200, 15, 400, "right");
  });
  return {
    pages,
    async save() {
      const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4", compress: true });
      pdf.setProperties({ title: score.options.title, subject: "Drum score", creator: "Hearscore" });
      for (const [index, svg] of pages.entries()) {
        if (index) pdf.addPage();
        onProgress?.(`正在导出 PDF ${index + 1} / ${pages.length} 页…`);
        await pdf.svg(svg, { x: 0, y: 0, width: pdf.internal.pageSize.getWidth(), height: pdf.internal.pageSize.getHeight() });
      }
      const name = (score.options.title || "未命名乐谱").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 100);
      await pdf.save(`${name}-架子鼓谱.pdf`, { returnPromise: true });
    },
  };
}
