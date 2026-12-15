# 听谱 Hearscore

一个纯前端的音乐扒谱原型：上传音频后，在浏览器中运行 Spotify Basic Pitch，逐段显示音符，支持钢琴卷帘、简谱和五线谱，可播放原音或 MIDI 并导出 MIDI。另提供独立的「架子鼓」实验页面，以及使用麦克风实时识别单声部旋律的「哼唱出谱」页面。

## 本地启动

需要 Node.js 22.12+（推荐 Node.js 22 LTS）或 20.19+。

```bash
cd /Users/littlefean/Desktop/Projects/hear-score
npm install
npm run dev
```

打开终端显示的本地地址，默认是 http://127.0.0.1:5173。也可以双击项目里的 `启动听谱.command`。

```bash
npm test       # 音符拼接、WAV 和 MIDI 回归测试
npm run build # TypeScript 检查与生产构建
npm run preview # 预览构建产物
```

依赖安装后的 postinstall 脚本会把模型与 WASM 文件复制到 public；构建时随网站一起打包。模型不会从第三方 CDN 动态下载，不需要 API key、后端或付费服务。网页本身仍需要通过 HTTP 服务打开，不能直接双击 dist/index.html。

## 使用

1. 上传或拖入 MP3 / WAV；M4A、OGG、FLAC 的支持取决于浏览器解码器。当前限制为 50 MB、5 分钟。
2. 音频会解码、混为单声道、重采样至 22050 Hz，然后自动开始转录。首次使用加载本地模型；计算时间取决于设备。
3. 每处理约 6 秒音频会更新一次结果。可停止计算并保留已完成部分，或换文件取消旧任务。
4. 钢琴卷帘保留同时发声的音符。点击时间轴可跳转，空格播放或暂停，支持 0.5×、0.75×、1× 速度。生成音符后，可在播放器里切换「原音」和「MIDI」；MIDI 模式只播放当前过滤保留的音符。
5. 调整音符强度过滤和最短时长，无需重新运行模型。颜色代表模型响应强度，不是经过校准的置信概率。
6. MIDI 导出保留当前过滤后的多声部与秒级时序，JSON 保存参数和原始时间。停止或计算中导出的文件标为部分转录。
7. 也可直接选择或拖入 `.mid` / `.midi` 文件，打开后即可播放，无需识别。MIDI 使用浏览器内置合成音色，播放音高、力度和时序，不还原文件指定的乐器音色或控制器效果。文件同样限 5 分钟、50 MB。

### 简谱与五线谱

点击文件名右侧的「音频轨 + 钢琴卷帘」下拉菜单，选择「简谱」或「五线谱」。切换视图会保留播放位置、音源、速度与播放状态。点击谱上的音符定位，用播放按钮或空格键暂停、继续。谱面获得焦点后，左右方向键可前后跳 1 秒，Home 和 End 可定位到首尾。关闭「跟随播放」可以在听歌时自由翻阅。

- 音频默认显示估计的主旋律。根据音符强度、时长、音区及相邻音程选择音符，合并部分弱尾音。切到「全部音符」可查看和弦与伴奏。音域跨度较大时会分成高低两个声部。导入 MIDI 默认显示全部音符。
- 简谱使用首调唱名，以 1 标记大调主音，关系小调主音对应 6。五线谱按音域选择谱号，显示调号、临时升降号、休止符和延音线。两种视图都会按音符密度和窗口宽度换行。
- 音频根据起音间隔估算固定速度，以第一个保留的音符对齐小节，默认 4/4 拍。在「调整谱面」中输入手动 BPM 可以校正速度。MIDI 使用文件里的速度变化和支持的起始拍号。两种输入都可以更改调号、拍号（4/4、3/4、2/4、6/8）和精度（八分或十六分音符）。
- 谱面是辅助校对的草稿。混音、弱起、自由速度和三连音等可能导致主旋律、调号或时值估计不准。显示声部与节奏量化不会改写试听和导出的音符，MIDI 试听仍播放当前过滤保留的所有音符。

## 架子鼓实验页面

点击顶部「架子鼓」，或直接打开 `/#/drums`。使用 hash 路由，因此静态托管无需额外的路径重写规则。切换页面会释放当前音频与任务，结果不会跨页面保存。

1. 上传或拖入音频（5 分钟、50 MB 上限与旋律页面一致），或点击「体验鼓与和弦示例」。示例包含 120 BPM 的合成鼓组及持续和弦，通过相同的解码、分离和检测流程。
2. 在 Worker 中进行谐波／打击乐分离（HPSS），生成可实际播放的打击乐音频。可以停止计算、换文件，或调整旋律抑制后重新提取。
3. 在「原音 / 提取鼓声」间切换试听，保留播放位置；支持半速、0.75 倍速和空格播放 / 暂停。
4. 原音波形、提取鼓声波形、对数频率频谱、五线谱落点及三个鼓件行共享时间轴与播放竖线。点击图面跳转，左右键微调 1 秒，Home / End 跳到首尾；支持缩放、全曲视图及播放时跟随滚动。
5. 落点过滤即时生效。BPM 与首拍位置用于手动 4/4 参考网格，不执行节拍估计。页面中的五线谱是未量化落点图，符头表示敲击起点。
6. 导出提取音频为单声道 22050 Hz WAV，或导出当前过滤后的鼓谱 MIDI。MIDI 使用 GM 打击乐通道 10（零起始 channel 9），底鼓 36、军鼓 38、镲类暂映射闭镲 42，保留秒级时间。
7. 点击「鼓谱 PDF」查看打印预览并直接下载 A4 纵向乐谱。支持编辑标题、4/4 / 3/4 / 2/4 / 6/8 拍号和八分／十六分音符精度；使用当前过滤后的鼓点、BPM 和首拍位置。谱面包含打击乐谱号、鼓件图例、双声部、符杠、休止符、小节号、终止线与页码，并按音符密度换行分页。首拍前的落点保留在第 1 小节之前。

PDF 将落点吸附至最近的节奏网格，同鼓件同格合并并在预览提示。量化仅影响 PDF，不改变播放、时间轴或 MIDI。当前不处理三连音、变速和中途变拍，鼓件分类仍需人工校对。音符和谱线以矢量路径写入 PDF；中文标题与说明使用本机字体绘制，避免缺字。排版依赖随站点打包，仅在打开 PDF 预览时加载，无外部字体或服务请求。

当前分离方法抑制持续的谐波成分，**不是专门训练的架子鼓分轨模型，无法保证只剩架子鼓**。可能保留人声辅音、钢琴起音、其他打击乐，并削弱鼓尾音。底鼓、军鼓、镲类通过频带起音启发式估计，可能错分或漏检；暂不细分通鼓、开闭镲、吊镲，也未用真实歌曲标注集评测准确率。需要更干净的歌曲鼓轨时，后续可接入专门的分轨模型。

算法采用独立实现的居中 STFT、双向中值滤波软掩码与归一化重叠相加，参考 [AudioLabs 的 Harmonic–Percussive Separation](https://www.audiolabs-erlangen.de/resources/MIR/FMP/C8/C8S1_HPS.html)。分批计算带上下文的频谱，避免为整首歌保存所有复数频谱；音频分析无需外部服务或模型下载。

## 哼唱出谱

点击顶部「哼唱出谱」，或直接打开 `/#/humming`。界面复用旋律扒谱的钢琴卷帘窗，支持主题、缩放与滚动设置。

1. 点击「开始录音」并允许麦克风权限，直接哼唱。需要 HTTPS 或 localhost，以及支持 AudioWorklet 的现代浏览器。
2. 音量、当前音高、频率和音符实时更新，时间轴自动跟随录音。录音期间关闭原音播放和琴键试听，避免声音再次进入麦克风；不进行麦克风监听。
3. 「收音门限」控制录音时的噪声门限；「最短音符」实时过滤短碎音，也可在停止后调整。声音较轻时可降低收音门限。BPM 仅用于 MIDI 导出，不会量化或改变音符的实际时间。
4. 点击「停止录音」后，可切换原始录音 / MIDI 回听、变速播放，导出当前过滤后的 MIDI，或保存 WAV 录音。最长录制 5 分钟，到时自动停止。
5. 重新录音会替换当前结果。离开页面会释放麦克风，结果不会跨页面保存；等待权限时可以取消，迟到的授权也会立即释放设备。

哼唱使用本地 YIN 音高检测与稳定音符合并，约每 32 ms 分析一帧，不等待完整录音或加载 Basic Pitch。它适合约 C2–C6 范围的清晰单声部哼唱，不识别和弦，也不自动识别歌词、节拍或拍号。连续同音之间没有明显停顿时会合并，滑音、颤音、伴奏和环境噪声可能影响结果。录音不会发送到服务器。已用合成信号验证音高、断句、实时录音与保存流程，真实人声准确率仍需人工校对。

## 能力边界

- 真实模型推理，不是根据文件名生成谱子。内置示例也会生成 WAV 后经过同一条解码 / 识别流程。
- Basic Pitch 更适合单一乐器、清晰独奏，支持复音，但不执行人声 / 乐器分轨。完整歌曲中的鼓声、混响、伴奏与人声可能造成错音、漏音或八度错误。
- 分块交界使用 0.5 秒上下文并合并连续音，仍可能误合并贴近边界的重复同音。
- 第一版没有音符拖拽编辑、MusicXML 或工程持久化。PDF 导出目前仅在架子鼓页面提供。刷新页面会清空当前音频和结果。
- 支持现代桌面浏览器，推荐 Chrome / Edge；移动设备性能与内存可能限制长音频。WASM 失败时尝试 CPU 后端。
- 音频不发送到服务器。浏览器只请求站点静态资源、模型与 WASM 文件，无分析埋点、第三方字体或外部 API 请求。

## 实现结构

- React + TypeScript + Vite：界面与构建。
- Web Audio API：解码、混音、重采样、波形。
- `@spotify/basic-pitch` + TensorFlow.js / WASM：Worker 内复音识别。
- `@tonejs/midi`：MIDI 文件。
- `src/transcribe.worker.ts`：6 秒分块、上下文、推理及后台结果回传。每个块有 TensorFlow scope，限制 Basic Pitch 1.x 的中间张量占用。
- `src/lib/notes.ts`：分块拼接、过滤与导出。
- `src/lib/framing.ts`：与上游一致的补零分帧，修复 TFJS 3.x WASM Fill 的 dtype 兼容问题。
- `src/lib/audio.ts`：音频处理与合成测试旋律。
- `src/lib/melody-score.ts` 和 `src/lib/score-layout.ts` 处理调号与速度估计、量化、声部和换行。
- `src/components/PianoRoll.tsx`、`NotationView.tsx`、`NumberedLine.tsx` 和 `StaffLine.tsx` 提供钢琴卷帘、简谱和五线谱的显示及播放跟随。
- `src/DrumPage.tsx`、`src/components/DrumTimeline.tsx`：独立扒鼓页面与共享时间轴的鼓谱、波形、频谱。
- `src/lib/drums.ts`、`src/drums.worker.ts`：浏览器内 HPSS、起音分类和合成鼓组示例。
- `src/lib/drum-score.ts`、`src/lib/drum-score-pdf.ts`、`src/components/DrumPdfDialog.tsx`：鼓点量化、VexFlow 乐谱排版、打印预览及 jsPDF / svg2pdf 矢量 PDF 导出。
- `src/HummingPage.tsx`：哼唱出谱工作台、实时反馈、原音 / MIDI 回放和导出。
- `src/humming-capture.worklet.js`、`src/lib/humming-recorder.ts`：PCM 采集、麦克风生命周期、录音时长限制和 WAV 保存。
- `src/lib/humming.ts`：单声部 YIN 音高检测、噪声门限和连续音符合并。

生产构建产物位于 `dist/`，可以部署到任何静态站点服务；模型及 WASM 文件须保持原路径。当前 Vite 配置以站点根路径部署。

## 已验证的真实歌曲

已用用户提供的《Promise》（4 分 40 秒 MP3）跑完整流程：修复 WASM 兼容问题后，在本机浏览器约半分钟内完成，默认过滤保留 3177 个候选音符；过滤强度 50% 时为 1148 个。数量不是准确率指标，仍需要人工校对。详见 `VALIDATION.md`。

## 开源协议

Copyright 2026 LiRenTech。

本项目原创代码采用 [Apache License 2.0](LICENSE)，版权声明见 [NOTICE](NOTICE)。允许在遵守协议条款的前提下使用、修改、分发和商业使用。

第三方代码、模型和资源仍遵循各自的许可证，不因本项目采用 Apache-2.0 而改变。

### 上游资料与许可

- [Spotify Basic Pitch TypeScript](https://github.com/spotify/basic-pitch-ts)，Apache-2.0，模型来自其 npm 包。
- [TensorFlow.js](https://github.com/tensorflow/tfjs)，Apache-2.0；其中 Layers 还包含 MIT 授权内容。
- [Tone.js MIDI](https://github.com/Tonejs/Midi)，MIT。
- [React](https://github.com/facebook/react)，MIT。
- [Lucide](https://github.com/lucide-icons/lucide)，ISC，包含源自 Feather 的 MIT 授权内容。
- [VexFlow](https://github.com/vexflow/vexflow)、[jsPDF](https://github.com/parallax/jsPDF)、[svg2pdf.js](https://github.com/yWorks/svg2pdf.js)，MIT，用于本地乐谱排版和 PDF 导出。
- VexFlow 内置的 Bravura 音乐字形采用 SIL OFL 1.1，许可见 [Bravura-OFL.txt](public/licenses/Bravura-OFL.txt)。

补充的模型、推理依赖许可见 [第三方声明](public/THIRD_PARTY_NOTICES.txt)。安装依赖和构建时会复制项目许可、模型及 WASM 声明；Vite 还会为主线程打包的依赖生成 `DEPENDENCY_LICENSES.txt`。发布时请保留这些文件及模型、WASM 目录内的许可文件。

升级推理依赖或模型后，应同步核对并更新第三方声明；其对应版本和来源记录在声明文件内。

## SEO 与站点地址

正式地址为 https://hear-score.lirentech.net/ 。首页 HTML 提供中文标题、描述、canonical、Open Graph / Twitter 分享信息和 WebApplication JSON-LD；首屏静态说明在 React 加载后由交互界面替换，界面侧栏保留功能说明与使用步骤。

`public/robots.txt` 允许抓取，并声明 `public/sitemap.xml` 中的首页地址。更换域名时需同步修改这两个文件及 `index.html` 中的 canonical、og:url 和结构化数据 URL。发布后可以向搜索引擎站长平台提交 `https://hear-score.lirentech.net/sitemap.xml`；收录和排名由搜索引擎决定。
